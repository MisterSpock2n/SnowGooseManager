import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import MaintenanceNav from '@/components/maintenance/MaintenanceNav'
import PriorityBadge from '@/components/maintenance/PriorityBadge'
import RunScheduleButton from './RunScheduleButton'
import { daysUntil, formatDay, frequencyLabel, locationSummary, one, opensOn, type Schedule } from '@/lib/maintenance'

type Row = Schedule & {
  maintenance_assignees: { name: string } | { name: string }[] | null
  maintenance_schedule_locations: { maintenance_locations: { name: string; sort_order: number } | { name: string; sort_order: number }[] | null }[]
}

function dueText(s: Schedule) {
  if (!s.active) return { text: 'Paused', tone: 'var(--muted)' }
  if (!s.next_due) return { text: 'Waiting for the current MAFs to be closed', tone: 'var(--muted)' }
  const d = daysUntil(s.next_due)
  if (d < 0) return { text: `Due ${formatDay(s.next_due)} (${-d} day${d === -1 ? '' : 's'} ago)`, tone: 'var(--bad)' }
  if (d === 0) return { text: 'Due today', tone: 'var(--warn)' }
  return { text: `Due ${formatDay(s.next_due)} · in ${d} day${d === 1 ? '' : 's'}`, tone: d <= 14 ? 'var(--warn)' : 'var(--text)' }
}


export default async function PreventivePage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const params = await searchParams
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data, error }, { data: role }] = await Promise.all([
    supabase
      .from('maintenance_schedules')
      .select(`id, title, instructions, priority, assigned_to, every_count, every_unit, repeat_from, next_due, lead_days, active,
               created_by_name, last_generated_at,
               maintenance_assignees(name),
               maintenance_schedule_locations(maintenance_locations(name, sort_order))`)
      .order('active', { ascending: false })
      .order('next_due', { ascending: true, nullsFirst: false }),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])
  const schedules = (data as Row[] | null) ?? []
  const canEdit = Boolean(role?.can_close_maf)
  const dueSoon = schedules.filter((s) => s.active && s.next_due && daysUntil(s.next_due) <= 14).length

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto' }}>
      <h1 style={{ fontSize: '2rem', marginBottom: 8 }}>Preventive maintenance</h1>
      <p style={{ marginTop: 0, marginBottom: 20, color: 'var(--muted)' }}>
        Recurring tasks. Each morning at 5 AM the app opens MAFs for anything coming due, one per location.
      </p>
      <MaintenanceNav active="preventive" />

      {params.deleted ? (
        <div style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok-line)', color: 'var(--ok)', padding: '12px 16px', borderRadius: 10, marginBottom: 16 }}>
          The schedule was deleted. MAFs it already opened were kept.
        </div>
      ) : null}
      {error ? (
        <div style={{ background: 'var(--bad-bg)', border: '1px solid var(--bad-line)', color: 'var(--bad)', padding: '12px 16px', borderRadius: 10, marginBottom: 16 }}>
          Could not load schedules: {error.message}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16, alignItems: 'stretch' }}>
        <div style={{ background: 'var(--panel)', borderRadius: 10, padding: '10px 14px', minWidth: 140 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Active schedules</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{schedules.filter((s) => s.active).length}</div>
        </div>
        <div style={{ background: 'var(--panel)', borderRadius: 10, padding: '10px 14px', minWidth: 140 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Due in the next 14 days</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{dueSoon}</div>
        </div>
        {canEdit ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
            <RunScheduleButton label="Check for due tasks now" />
            <Link href="/maintenance/preventive/new" style={{ padding: '10px 16px', borderRadius: 8, background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, textDecoration: 'none' }}>
              + New schedule
            </Link>
          </div>
        ) : null}
      </div>

      {schedules.length === 0 && !error ? (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 32, textAlign: 'center', color: 'var(--muted)' }}>
          No preventive schedules yet.{canEdit ? <> <Link href="/maintenance/preventive/new">Set up the first one</Link>.</> : null}
        </div>
      ) : null}

      <div style={{ display: 'grid', gap: 10 }}>
        {schedules.map((s) => {
          const names = s.maintenance_schedule_locations
            .map((x) => one(x.maintenance_locations))
            .filter((l): l is { name: string; sort_order: number } => Boolean(l))
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((l) => l.name)
          const due = dueText(s)
          return (
            <Link
              key={s.id}
              href={`/maintenance/preventive/${s.id}`}
              style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 16, alignItems: 'center', background: 'var(--panel)', borderRadius: 12, padding: '14px 16px', textDecoration: 'none', color: 'inherit', opacity: s.active ? 1 : 0.65 }}
            >
              <PriorityBadge priority={s.priority} />
              <div style={{ minWidth: 0 }}>
                <strong>{s.title}</strong>
                <div style={{ marginTop: 4, fontSize: 14 }}>
                  {frequencyLabel(s.every_count, s.every_unit)} · {locationSummary(names)}
                </div>
                <div style={{ marginTop: 4, fontSize: 13, color: 'var(--muted)' }}>
                  Assigned to {one(s.maintenance_assignees)?.name ?? '—'}
                  {s.active && s.next_due ? ` · MAFs open ${formatDay(opensOn(s.next_due, s.lead_days))}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 13, fontWeight: 600, color: due.tone, maxWidth: 220 }}>{due.text}</div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
