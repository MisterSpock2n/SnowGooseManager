-- Snow Goose App 2.1.0: Recurring preventive maintenance
-- Schedules that automatically open MAFs ahead of their due date, one per location.

-- 1. Schedules
create table if not exists public.maintenance_schedules (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  instructions text,
  priority smallint not null default 4 check (priority between 1 and 5),
  assigned_to uuid not null references public.maintenance_assignees(id),
  every_count int not null check (every_count between 1 and 365),
  every_unit text not null check (every_unit in ('day','week','month','year')),
  -- 'schedule': fixed calendar (next date = last due date + interval)
  -- 'completion': next date = when the last one was closed + interval
  repeat_from text not null default 'completion' check (repeat_from in ('schedule','completion')),
  next_due date,
  lead_days int not null default 14 check (lead_days between 0 and 90),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_by_name text,
  last_generated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only completion-based schedules can be waiting (no date) for the current one to close
  check (next_due is not null or repeat_from = 'completion')
);

create table if not exists public.maintenance_schedule_locations (
  schedule_id uuid not null references public.maintenance_schedules(id) on delete cascade,
  location_id int not null references public.maintenance_locations(id),
  primary key (schedule_id, location_id)
);

-- 2. Link MAFs to the schedule that made them
alter table public.maintenance_actions
  add column if not exists schedule_id uuid references public.maintenance_schedules(id) on delete set null,
  add column if not exists due_date date;

create index if not exists maintenance_actions_schedule_idx
  on public.maintenance_actions (schedule_id, location_id) where schedule_id is not null;

-- 3. Stamp who made / changed a schedule
create or replace function public.maintenance_schedules_before_write()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := public.user_display_name(new.created_by);
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
  end if;
  return new;
end;
$$;

drop trigger if exists maintenance_schedules_before_write on public.maintenance_schedules;
create trigger maintenance_schedules_before_write
  before insert or update on public.maintenance_schedules
  for each row execute function public.maintenance_schedules_before_write();

-- 4. MAF write trigger: same rules as 1.5.1, plus schedule-made MAFs are
--    labelled "Preventive schedule" and keep their schedule link
create or replace function public.maintenance_actions_before_write()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  assignee_kind text;
  was_closed boolean;
  is_closed boolean;
begin
  new.updated_at := now();

  if tg_op = 'INSERT' then
    new.initiated_by := coalesce(auth.uid(), new.initiated_by);
    new.initiated_by_name := public.user_display_name(new.initiated_by);
    -- MAFs made by a preventive schedule say so
    if new.schedule_id is not null then
      new.initiated_by_name := 'Preventive schedule';
    end if;
    new.status := 'open';
    new.completed_by := null; new.completed_at := null; new.completed_by_name := null;
    new.verified_by := null; new.verified_at := null; new.verified_by_name := null;
    return new;
  end if;

  -- UPDATE: identity fields can never change
  new.maf_number := old.maf_number;
  new.initiated_by := old.initiated_by;
  new.initiated_by_name := old.initiated_by_name;
  -- The schedule link can be cleared (schedule deleted) but not moved
  if new.schedule_id is not null then
    new.schedule_id := old.schedule_id;
  end if;

  was_closed := old.status in ('completed','cancelled');
  is_closed := new.status in ('completed','cancelled');

  -- A verified-by sign-off can only be given by a manager, as themselves
  if new.verified_by is distinct from old.verified_by and new.verified_by is not null then
    if new.verified_by <> auth.uid() or not public.can_close_maf() then
      raise exception 'Only Nick, Rhiannon, or Jon can sign off verification, and only as themselves';
    end if;
    new.verified_at := now();
    new.verified_by_name := public.user_display_name(new.verified_by);
  elsif new.verified_by is null then
    new.verified_at := null;
    new.verified_by_name := null;
  end if;

  if is_closed and not was_closed then
    if not public.can_close_maf() then
      raise exception 'Only Nick, Rhiannon, or Jon can close a MAF';
    end if;
    if new.status = 'completed' then
      select kind into assignee_kind from public.maintenance_assignees where id = new.assigned_to;
      if assignee_kind <> 'staff' and new.verified_by is null then
        raise exception 'Outside-vendor work must be verified by Nick, Rhiannon, or Jon before closing';
      end if;
    end if;
    new.completed_by := auth.uid();
    new.completed_at := coalesce(new.completed_at, now());
    new.completed_by_name := public.user_display_name(auth.uid());
  elsif was_closed and not is_closed then
    if not public.can_close_maf() then
      raise exception 'Only Nick, Rhiannon, or Jon can reopen a MAF';
    end if;
    new.completed_by := null; new.completed_at := null; new.completed_by_name := null;
    new.verified_by := null; new.verified_at := null; new.verified_by_name := null;
  elsif was_closed and is_closed then
    -- Editing a closed MAF (e.g. adding notes later) is limited to managers
    if not public.can_close_maf() then
      raise exception 'Only Nick, Rhiannon, or Jon can edit a closed MAF';
    end if;
    new.completed_by := old.completed_by;
    new.completed_by_name := old.completed_by_name;
  else
    -- still open: completion stamps stay empty
    new.completed_by := null; new.completed_at := null; new.completed_by_name := null;
  end if;

  return new;
end;
$$;

-- 5. Date math for "every N days/weeks/months/years"
create or replace function public.preventive_next_date(d date, n int, unit text)
returns date
language sql immutable set search_path = public as $$
  select (d + case unit
    when 'day' then make_interval(days => n)
    when 'week' then make_interval(weeks => n)
    when 'month' then make_interval(months => n)
    else make_interval(years => n)
  end)::date;
$$;

-- 6. Open MAFs for every schedule that is inside its lead window.
--    p_schedule: run one schedule right now, even if it isn't due yet.
--    A location is skipped if the last MAF from this schedule there is still open.
--    If every location is skipped the due date stays put and it tries again the next day.
create or replace function public.generate_preventive_mafs(p_schedule uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  s record;
  loc record;
  made int := 0;
  skipped int := 0;
  nums text[] := '{}';
  new_num text;
  nxt date;
  made_here int;
begin
  if auth.uid() is not null and not public.can_close_maf() then
    raise exception 'Only Nick, Rhiannon, or Jon can run preventive maintenance';
  end if;

  for s in
    select * from public.maintenance_schedules
    where active and next_due is not null
      and (case when p_schedule is null then next_due - lead_days <= today else id = p_schedule end)
    order by next_due
    for update
  loop
    made_here := 0;
    for loc in
      select sl.location_id from public.maintenance_schedule_locations sl
      join public.maintenance_locations l on l.id = sl.location_id
      where sl.schedule_id = s.id
      order by l.sort_order
    loop
      if exists (
        select 1 from public.maintenance_actions
        where schedule_id = s.id and location_id = loc.location_id
          and status not in ('completed','cancelled')
      ) then
        skipped := skipped + 1;
        continue;
      end if;

      insert into public.maintenance_actions
        (location_id, description, priority, assigned_to, initiated_by, schedule_id, due_date)
      values
        (loc.location_id,
         s.title || coalesce(E'\n\n' || nullif(trim(s.instructions), ''), ''),
         s.priority, s.assigned_to, coalesce(auth.uid(), s.created_by), s.id, s.next_due)
      returning maf_number into new_num;

      made := made + 1;
      made_here := made_here + 1;
      nums := nums || new_num;
    end loop;

    -- Every location still had an open MAF from the last round: try again tomorrow
    if made_here = 0 then
      continue;
    end if;

    if s.repeat_from = 'completion' then
      nxt := null;  -- set again when this round is closed out
    else
      nxt := public.preventive_next_date(s.next_due, s.every_count, s.every_unit);
      while nxt - s.lead_days <= today loop
        nxt := public.preventive_next_date(nxt, s.every_count, s.every_unit);
      end loop;
    end if;

    update public.maintenance_schedules
      set next_due = nxt, last_generated_at = now()
      where id = s.id;
  end loop;

  return jsonb_build_object('created', made, 'skipped', skipped, 'maf_numbers', to_jsonb(nums));
end;
$$;

-- 7. Completion-based schedules: when the last open MAF of a round is closed,
--    set the next due date from today
create or replace function public.maintenance_actions_schedule_followup()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s public.maintenance_schedules;
  today date := (now() at time zone 'America/New_York')::date;
begin
  if new.schedule_id is null
     or new.status not in ('completed','cancelled')
     or old.status in ('completed','cancelled') then
    return new;
  end if;

  select * into s from public.maintenance_schedules where id = new.schedule_id for update;
  if not found or s.repeat_from <> 'completion' or s.next_due is not null then
    return new;
  end if;

  if not exists (
    select 1 from public.maintenance_actions
    where schedule_id = new.schedule_id and id <> new.id
      and status not in ('completed','cancelled')
  ) then
    update public.maintenance_schedules
      set next_due = public.preventive_next_date(today, s.every_count, s.every_unit)
      where id = s.id;
  end if;
  return new;
end;
$$;

drop trigger if exists maintenance_actions_schedule_followup on public.maintenance_actions;
create trigger maintenance_actions_schedule_followup
  after update on public.maintenance_actions
  for each row execute function public.maintenance_actions_schedule_followup();

-- 8. Security: signed-in users can see schedules; only Nick, Rhiannon, or Jon can change them
alter table public.maintenance_schedules enable row level security;
alter table public.maintenance_schedule_locations enable row level security;

drop policy if exists "maintenance_schedules_select_authenticated" on public.maintenance_schedules;
create policy "maintenance_schedules_select_authenticated" on public.maintenance_schedules
  for select to authenticated using (true);
drop policy if exists "maintenance_schedules_write_closers" on public.maintenance_schedules;
create policy "maintenance_schedules_write_closers" on public.maintenance_schedules
  for all to authenticated using (public.can_close_maf()) with check (public.can_close_maf());

drop policy if exists "maintenance_schedule_locations_select_authenticated" on public.maintenance_schedule_locations;
create policy "maintenance_schedule_locations_select_authenticated" on public.maintenance_schedule_locations
  for select to authenticated using (true);
drop policy if exists "maintenance_schedule_locations_write_closers" on public.maintenance_schedule_locations;
create policy "maintenance_schedule_locations_write_closers" on public.maintenance_schedule_locations
  for all to authenticated using (public.can_close_maf()) with check (public.can_close_maf());

revoke all on public.maintenance_schedules, public.maintenance_schedule_locations from anon;
grant select, insert, update, delete on public.maintenance_schedules, public.maintenance_schedule_locations to authenticated;

revoke execute on function public.maintenance_schedules_before_write() from public, anon, authenticated;
revoke execute on function public.maintenance_actions_before_write() from public, anon, authenticated;
revoke execute on function public.maintenance_actions_schedule_followup() from public, anon, authenticated;
revoke execute on function public.generate_preventive_mafs(uuid) from public, anon;
grant execute on function public.generate_preventive_mafs(uuid) to authenticated;

-- 9. Daily run at 5 AM Eastern (10:00 UTC; 6 AM during daylight time)
create extension if not exists pg_cron;
select cron.unschedule('preventive-maintenance-daily')
where exists (select 1 from cron.job where jobname = 'preventive-maintenance-daily');
select cron.schedule('preventive-maintenance-daily', '0 10 * * *', 'select public.generate_preventive_mafs()');
