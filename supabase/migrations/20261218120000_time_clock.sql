-- 2.4.0 Time clock
-- Staff clock in and out from the Time page. A shift stays open in the database, so it
-- shows on every device until someone clocks out. Clocking out writes a normal hourly
-- time entry (rounded to the nearest quarter hour), so payroll and invoices need no changes.

create table if not exists public.time_clock_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id),
  property_id uuid not null references public.properties(id),
  work_type text not null check (work_type in ('cleaning','maintenance','it','general')),
  rate_applied numeric(8,2) not null check (rate_applied >= 0),
  notes text,
  clocked_in_at timestamptz not null default now(),
  clocked_out_at timestamptz,
  time_entry_id uuid references public.time_entries(id) on delete set null,
  clocked_in_by text,
  clocked_out_by text,
  created_at timestamptz not null default now(),
  check (clocked_out_at is null or clocked_out_at >= clocked_in_at)
);

-- One open shift per person.
create unique index if not exists time_clock_shifts_one_open_per_user
  on public.time_clock_shifts (user_id) where clocked_out_at is null;
create index if not exists time_clock_shifts_clocked_in_at_idx
  on public.time_clock_shifts (clocked_in_at desc);

-- Same access as time_entries: any signed-in staff member, nobody signed out.
alter table public.time_clock_shifts enable row level security;
create policy "time_clock_shifts_select_authenticated" on public.time_clock_shifts
  for select to authenticated using (true);
create policy "time_clock_shifts_insert_authenticated" on public.time_clock_shifts
  for insert to authenticated with check (true);
create policy "time_clock_shifts_update_authenticated" on public.time_clock_shifts
  for update to authenticated using (true) with check (true);
create policy "time_clock_shifts_delete_authenticated" on public.time_clock_shifts
  for delete to authenticated using (clocked_out_at is null);

-- Clock out: close the shift and write the hourly time entry in one step.
-- Runs as the caller (security invoker), so the table rules above still apply.
create or replace function public.clock_out_shift(p_shift_id uuid, p_notes text default null)
returns public.time_entries
language plpgsql
security invoker
set search_path = public
as $$
declare
  s public.time_clock_shifts;
  v_out timestamptz := now();
  v_hours numeric(6,2);
  v_entry public.time_entries;
  v_note text;
begin
  select * into s from public.time_clock_shifts where id = p_shift_id for update;
  if not found then
    raise exception 'That shift was not found.';
  end if;
  if s.clocked_out_at is not null then
    raise exception 'That shift is already clocked out.';
  end if;

  -- Nearest quarter hour, at least 0.25 h.
  v_hours := greatest(0.25, round(extract(epoch from (v_out - s.clocked_in_at)) / 900.0) * 0.25);

  v_note := 'Clock ' || to_char(s.clocked_in_at at time zone 'America/New_York', 'FMHH12:MI AM')
    || ' – ' || to_char(v_out at time zone 'America/New_York', 'FMHH12:MI AM');
  if coalesce(nullif(trim(coalesce(p_notes, s.notes)), ''), '') <> '' then
    v_note := v_note || '. ' || trim(coalesce(p_notes, s.notes));
  end if;

  insert into public.time_entries (
    property_id, user_id, entry_date, entry_type, work_type, hours_worked, rate_applied,
    overnight_base_pay, room_revenue, overnight_commission_rate, calculated_pay, notes
  ) values (
    s.property_id, s.user_id, (s.clocked_in_at at time zone 'America/New_York')::date, 'hourly', s.work_type,
    v_hours, s.rate_applied, null, null, null, round(v_hours * s.rate_applied, 2), v_note
  ) returning * into v_entry;

  update public.time_clock_shifts
     set clocked_out_at = v_out,
         time_entry_id = v_entry.id,
         clocked_out_by = coalesce(auth.jwt() ->> 'email', clocked_out_by)
   where id = s.id;

  return v_entry;
end;
$$;

revoke execute on function public.clock_out_shift(uuid, text) from public, anon;
grant execute on function public.clock_out_shift(uuid, text) to authenticated;
