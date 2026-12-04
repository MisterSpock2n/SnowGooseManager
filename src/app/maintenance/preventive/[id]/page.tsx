import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import MaintenanceNav from '@/components/maintenance/MaintenanceNav'
import PriorityBadge from '@/components/maintenance/PriorityBadge'
import ScheduleForm from '../ScheduleForm'
import RunScheduleButton from '../RunScheduleButton'
import ScheduleManage from './ScheduleManage'
import {
  STATUS_LABELS,
  formatDay,
  formatDateTime,
  frequencyLabel,
  one,
  opensOn,
  type Assignee,
  type Location,
  type MafStatus,
  type Schedule,
} from '@/lib/maintenance'

type MafRow = {
  id: string
  maf_number: string
  status: MafStatus
  due_date: string | null
  completed_at: string | null
  completed_by_name: string | null
  maintenance_locations: { name: string } | { name: string }[] | null
}

export default async function ScheduleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ saved?: string }>
}) {
  const { id } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data: schedule }, { data: locRows }, { data: assignees }, { data: locations }, { data: mafs }, { data: role }] = await Promise.all([
    supabase
      .from('maintenance_schedules')
      .select('id, title, instructions, priority, assigned_to, every_count, every_unit, repeat_from, next_due, lead_days, active, created_by_name, last_generated_at, maintenance_assignees(name)')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('maintenance_schedule_locations').select('location_id').eq('schedule_id', id),
    supabase.from('maintenance_assignees').select('id, name, kind, role_label, phone').eq('active', true).order('sort_order'),
    supabase.from('maintenance_locations').select('id, name, kind').eq('active', true).order('sort_order'),
    supabase
      .from('maintenance_actions')
      .select('id, maf_number, status, due_date, completed_at, completed_by_name, maintenance_locations(name)')
      .eq('schedule_id', id)
      .order('created_at', { ascending: false })
      .limit(60),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])

  if (!schedule) notFound()
  const s = schedule as Schedule & { maintenance_assignees: { name: string } | { name: string }[] | null }
  const locationIds = ((locRows as { location_id: number }[] | null) ?? []).map((r) => r.location_id)
  const history = (mafs as MafRow[] | null) ?? []
  const canEdit = Boolean(role?.can_close_maf)
  const openCount = history.filter((m) => m.status !== 'completed' && m.status !== 'cancelled').length

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <Link href="/maintenance/preventive" style={{ fontSize: 14 }}>← Back to preventive maintenance</Link>
      <h1 style={{ fontSize: '2rem', margin: '8px 0' }}>{s.title}</h1>
      <MaintenanceNav active="preventive" />

      {sp.saved ? (
        <div style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok-line)', color: 'var(--ok)', padding: '12px 16px', borderRadius: 10, marginBottom: 16 }}>
          Schedule saved.
        </div>
      ) : null}

      <div style={{ background: 'var(--panel)', borderRadius: 12, padding: '16px 20px', marginBottom: 16, display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <PriorityBadge priority={s.priority} />
          <strong>{frequencyLabel(s.every_count, s.every_unit)}</strong>
          <span style={{ color: 'var(--muted)' }}>· Assigned to {one(s.maintenance_assignees)?.name ?? '—'}</span>
          {!s.active ? <span style={{ fontSize: 12, fontWeight: 700, background: 'var(--panel-2)', padding: '2px 8px', borderRadius: 999 }}>Paused</span> : null}
        </div>
        <div style={{ fontSize: 14 }}>
          {s.next_due
            ? <>Next due <strong>{formatDay(s.next_due)}</strong>. MAFs open {formatDay(opensOn(s.next_due, s.lead_days))}.</>
            : <>Waiting for the {openCount} open MAF{openCount === 1 ? '' : 's'} from this round to be closed, then the next date is set.</>}
        </div>
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
          {s.repeat_from === 'completion' ? 'Counted from when the work is finished.' : 'Stays on a fixed calendar.'}
          {s.created_by_name ? ` Set up by ${s.created_by_name}.` : ''}
          {s.last_generated_at ? ` Last opened MAFs ${formatDateTime(s.last_generated_at)}.` : ' Has not opened any MAFs yet.'}
        </div>
        {canEdit ? (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start', marginTop: 6 }}>
            {s.active && s.next_due ? <RunScheduleButton scheduleId={s.id} label="Open MAFs now" /> : null}
            <ScheduleManage id={s.id} active={s.active} />
          </div>
        ) : null}
      </div>

      <h2 style={{ fontSize: '1.4rem', margin: '24px 0 10px' }}>MAFs from this schedule</h2>
      {history.length === 0 ? (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 20, color: 'var(--muted)', marginBottom: 24 }}>None yet.</div>
      ) : (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: '6px 16px', marginBottom: 24 }}>
          {history.map((m) => (
            <Link key={m.id} href={`/maintenance/${m.id}`} style={{ display: 'grid', gridTemplateColumns: '150px 1fr auto', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)', textDecoration: 'none', color: 'inherit', fontSize: 14 }}>
              <strong>{m.maf_number}</strong>
              <span>{one(m.maintenance_locations)?.name ?? '—'}{m.due_date ? ` · due ${formatDay(m.due_date)}` : ''}</span>
              <span style={{ color: m.status === 'completed' ? 'var(--ok)' : 'var(--text)', fontWeight: 600 }}>
                {STATUS_LABELS[m.status]}
                {m.completed_at && m.status === 'completed' ? <span style={{ color: 'var(--muted)', fontWeight: 400 }}> {formatDateTime(m.completed_at)}</span> : null}
              </span>
            </Link>
          ))}
        </div>
      )}

      {canEdit ? (
        <>
          <h2 style={{ fontSize: '1.4rem', margin: '24px 0 10px' }}>Edit schedule</h2>
          <ScheduleForm
            assignees={(assignees as Assignee[] | null) ?? []}
            locations={(locations as Location[] | null) ?? []}
            schedule={s}
            scheduleLocationIds={locationIds}
          />
        </>
      ) : null}
    </div>
  )
}
