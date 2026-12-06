-- Snow Goose App 2.2.0: Checklists
-- Printable checklists (housekeeping, opening/closing, seasonal, etc.).
-- Everyone signed in can read; Nick, Rhiannon and Jon can create, edit and delete.

create table if not exists public.checklists (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 120),
  category text check (category is null or length(btrim(category)) between 1 and 60),
  description text check (description is null or length(description) <= 2000),
  -- Ordered list of lines: [{ "id": "...", "kind": "item" | "heading", "text": "..." }]
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 300),
  created_by uuid,
  created_by_name text,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists checklists_category_title_idx on public.checklists (category, title);

create or replace function public.checklists_before_write()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by_name := public.user_display_name(auth.uid());
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := public.user_display_name(new.created_by);
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists checklists_before_write on public.checklists;
create trigger checklists_before_write
  before insert or update on public.checklists
  for each row execute function public.checklists_before_write();

alter table public.checklists enable row level security;

drop policy if exists "checklists_select_authenticated" on public.checklists;
create policy "checklists_select_authenticated" on public.checklists
  for select to authenticated using (true);
drop policy if exists "checklists_insert_managers" on public.checklists;
create policy "checklists_insert_managers" on public.checklists
  for insert to authenticated with check (public.can_close_maf());
drop policy if exists "checklists_update_managers" on public.checklists;
create policy "checklists_update_managers" on public.checklists
  for update to authenticated using (public.can_close_maf()) with check (public.can_close_maf());
drop policy if exists "checklists_delete_managers" on public.checklists;
create policy "checklists_delete_managers" on public.checklists
  for delete to authenticated using (public.can_close_maf());

revoke all on public.checklists from anon;
grant select, insert, update, delete on public.checklists to authenticated;
revoke execute on function public.checklists_before_write() from public, anon, authenticated;
