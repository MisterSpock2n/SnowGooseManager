-- Snow Goose App 2.1.1: once-a-day email to Nick and Rhiannon listing new MAFs assigned to them.
-- Only sent when there is at least one new MAF for that person.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Who gets the daily new-MAF email
alter table public.staff_roles add column if not exists maf_digest boolean not null default false;
update public.staff_roles set maf_digest = true where lower(email) in ('nickrajotte@gmail.com', 'rs@snowgooseinn.com');

-- Link the staff assignees to their sign-in email so MAFs can be matched to a person
update public.maintenance_assignees a
set email = s.email
from public.staff_roles s
where a.kind = 'staff' and a.email is null and lower(a.name) = lower(s.display_name);

-- One row per digest email that went out (per person)
create table if not exists public.maf_digest_log (
  id uuid primary key default gen_random_uuid(),
  recipient text not null,
  maf_ids uuid[] not null,
  email_id text,
  trigger text not null check (trigger in ('schedule','manual')),
  sent_at timestamptz not null default now()
);
create index if not exists maf_digest_log_recipient_sent_idx on public.maf_digest_log (lower(recipient), sent_at desc);
alter table public.maf_digest_log enable row level security;
create policy "maf_digest_log_select_authenticated" on public.maf_digest_log
  for select to authenticated using (true);
revoke all on public.maf_digest_log from anon;
revoke insert, update, delete on public.maf_digest_log from authenticated;

-- Shared secret the daily job sends to the Edge Function
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'maf_digest_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'maf_digest_cron_secret', 'Auth for the daily notify-maf-digest job');
  end if;
end $$;

create or replace function public.maf_digest_cron_secret()
returns text
language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'maf_digest_cron_secret' limit 1;
$$;
revoke execute on function public.maf_digest_cron_secret() from public, anon, authenticated;
grant execute on function public.maf_digest_cron_secret() to service_role;

-- Every day at 12:00 UTC (7 AM Eastern in winter, 8 AM in summer), after the 5 AM preventive run
select cron.unschedule('maf-digest-daily')
where exists (select 1 from cron.job where jobname = 'maf-digest-daily');

select cron.schedule(
  'maf-digest-daily',
  '0 12 * * *',
  $job$
  select net.http_post(
    url := 'https://anrjlcqemdquiexmteam.supabase.co/functions/v1/notify-maf-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'maf_digest_cron_secret')
    ),
    body := '{"trigger":"schedule"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $job$
);
