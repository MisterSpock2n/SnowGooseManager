import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import MaintenanceNav from '@/components/maintenance/MaintenanceNav'
import PriorityBadge from '@/components/maintenance/PriorityBadge'
import MafActions from './MafActions'
import MafPhotos, { type PhotoItem } from './MafPhotos'
import MafParts, { type PartItem, type PartTxn } from './MafParts'
import { PHOTO_BUCKET } from '@/lib/photos'
import InvoiceStatusBadge from '@/components/maintenance/InvoiceStatusBadge'
import { currency, formatDate } from '@/lib/invoices'
import {
  STATUS_LABELS,
  daysOpen,
  formatDay,
  frequencyLabel,
  formatDateTime,
  isOverdue,
  one,
  priorityInfo,
  type Assignee,
  type EveryUnit,
  type MafStatus,
  type Priority,
} from '@/lib/maintenance'

type MafDetail = {
  id: string
  maf_number: string
  description: string
  priority: number
  status: MafStatus
  room_out_of_service: boolean
  discovered_at: string
  initiated_by_name: string
  location_detail: string | null
  completion_notes: string | null
  completed_at: string | null
  verified_at: string | null
  completed_by_name: string | null
  verified_by_name: string | null
  assigned_to: string
  cost: number | null
  due_date: string | null
  schedule_id: string | null
  maintenance_schedules: { id: string; title: string; every_count: number; every_unit: EveryUnit } | { id: string; title: string; every_count: number; every_unit: EveryUnit }[] | null
  maintenance_locations: { name: string } | { name: string }[] | null
  maintenance_assignees:
    | { name: string; kind: string; role_label: string | null; phone: string | null }
    | { name: string; kind: string; role_label: string | null; phone: string | null }[]
    | null
}

type EventRow = {
  id: string
  event: string
  from_value: string | null
  to_value: string | null
  by_name: string | null
  created_at: string
}

const EVENT_LABELS: Record<string, string> = {
  created: 'Created',
  status_changed: 'Status changed',
  reassigned: 'Reassigned',
  priority_changed: 'Priority changed',
  completed: 'Completed',
  reopened: 'Reopened',
  verified: 'Verified',
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
      <div style={{ color: 'var(--muted)', fontSize: 14 }}>{label}</div>
      <div>{children}</div>
    </div>
  )
}

export default async function MafDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) {
    redirect('/login')
  }

  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const email = String(claimsData.claims.email ?? '')
  const currentUserId = String(claimsData.claims.sub ?? '')

  const [{ data, error }, { data: events }, { data: assignees }, { data: role }, { data: photoRows }, { data: invoiceRows }, { data: partItems }, { data: partTxns }] = await Promise.all([
    supabase
      .from('maintenance_actions')
      .select(
        `id, maf_number, description, priority, status, room_out_of_service, discovered_at,
         initiated_by_name, location_detail, completion_notes, completed_at, verified_at, cost,
         completed_by_name, verified_by_name, assigned_to, due_date, schedule_id,
         maintenance_schedules(id, title, every_count, every_unit),
         maintenance_locations(name),
         maintenance_assignees(name, kind, role_label, phone)`
      )
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('maintenance_action_events')
      .select('id, event, from_value, to_value, by_name, created_at')
      .eq('action_id', id)
      .order('created_at', { ascending: true }),
    supabase.from('maintenance_assignees').select('id, name, kind, role_label, phone').eq('active', true).order('sort_order'),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
    supabase
      .from('maintenance_photos')
      .select('id, storage_path, kind, uploaded_by, uploaded_by_name, created_at')
      .eq('action_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('owner_invoices')
      .select('id, vendor_name, amount, invoice_date, status')
      .eq('related_action_id', id)
      .order('invoice_date', { ascending: false }),
    supabase
      .from('inventory_items')
      .select('id, name, category, unit, quantity_on_hand, reorder_level, last_counted_at')
      .eq('active', true)
      .order('name'),
    supabase
      .from('inventory_transactions')
      .select('id, item_id, kind, quantity, note, created_by_name, created_at, inventory_items(name, unit)')
      .eq('related_action_id', id)
      .order('created_at', { ascending: true }),
  ])

  if (error) {
    return <p style={{ color: 'var(--bad)' }}>Could not load MAF: {error.message}</p>
  }
  if (!data) notFound()

  const maf = data as MafDetail
  const isClosed = maf.status === 'completed' || maf.status === 'cancelled'

  const rawPhotos = (photoRows as Omit<PhotoItem, 'url'>[] | null) ?? []
  let photos: PhotoItem[] = rawPhotos.map((p) => ({ ...p, url: null }))
  if (rawPhotos.length) {
    const { data: signed } = await supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrls(rawPhotos.map((p) => p.storage_path), 60 * 60)
    const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]))
    photos = rawPhotos.map((p) => ({ ...p, url: byPath.get(p.storage_path) ?? null }))
  }
  const p = priorityInfo(maf.priority)
  const assignee = one(maf.maintenance_assignees)
  const location = one(maf.maintenance_locations)?.name ?? '—'
  const overdue = maf.status !== 'completed' && maf.status !== 'cancelled' && isOverdue(maf.priority, maf.discovered_at, new Date(), maf.due_date)
  const age = daysOpen(maf.discovered_at)
  const schedule = one(maf.maintenance_schedules)

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <Link href={isClosed ? '/maintenance/archive' : '/maintenance'} style={{ fontSize: 14 }}>
        ← Back to {isClosed ? 'archive' : 'open MAFs'}
      </Link>
      <h1 style={{ fontSize: '2rem', margin: '8px 0' }}>{maf.maf_number}</h1>
      <MaintenanceNav />

      <div style={{ background: 'var(--panel)', borderRadius: 12, padding: '8px 24px 16px', borderTop: `8px solid ${p.color}` }}>
        <Row label="Priority">
          <PriorityBadge priority={maf.priority} showLabel /> <span style={{ color: 'var(--muted)', fontSize: 14 }}>· {p.description}</span>
        </Row>
        <Row label="Status">
          <strong>{STATUS_LABELS[maf.status]}</strong>
          {overdue ? <span style={{ marginLeft: 10, fontSize: 12, fontWeight: 700, color: 'var(--bad)', background: 'var(--bad-bg)', padding: '2px 8px', borderRadius: 999 }}>Overdue</span> : null}
          <span style={{ marginLeft: 10, color: 'var(--muted)', fontSize: 14 }}>{age === 0 ? 'Opened today' : `${age} day${age === 1 ? '' : 's'} open`}</span>
        </Row>
        <Row label="Location">
          {location}
          {maf.location_detail ? ` — ${maf.location_detail}` : ''}
          {maf.room_out_of_service ? (
            <span style={{ marginLeft: 10, fontSize: 12, fontWeight: 700, color: 'var(--bad)', background: 'var(--bad-bg)', padding: '2px 8px', borderRadius: 999 }}>Room out of service</span>
          ) : null}
        </Row>
        <Row label="Assigned to">
          {assignee?.name ?? '—'}
          {assignee?.role_label ? <span style={{ color: 'var(--muted)' }}> — {assignee.role_label}</span> : null}
          {assignee?.phone ? <span style={{ color: 'var(--muted)' }}> · {assignee.phone}</span> : null}
          {assignee && assignee.kind !== 'staff' ? (
            <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>Outside vendor — requires verified-by sign-off before closing.</div>
          ) : null}
        </Row>
        <Row label="Initiated by">{maf.initiated_by_name}</Row>
        {maf.schedule_id ? (
          <Row label="Preventive">
            {schedule ? (
              <Link href={`/maintenance/preventive/${schedule.id}`}>{schedule.title}</Link>
            ) : (
              'Schedule deleted'
            )}
            {schedule ? <span style={{ color: 'var(--muted)' }}> · {frequencyLabel(schedule.every_count, schedule.every_unit)}</span> : null}
            {maf.due_date ? <div style={{ fontSize: 14, marginTop: 4 }}>Due <strong>{formatDay(maf.due_date)}</strong></div> : null}
          </Row>
        ) : null}
        <Row label="Discovered">{formatDateTime(maf.discovered_at)}</Row>
        <Row label="Discrepancy">
          <div style={{ whiteSpace: 'pre-wrap' }}>{maf.description}</div>
        </Row>
        <Row label="Corrective action / notes">
          {maf.completion_notes ? <div style={{ whiteSpace: 'pre-wrap' }}>{maf.completion_notes}</div> : <span style={{ color: 'var(--muted)' }}>None yet</span>}
        </Row>
        {maf.cost !== null ? <Row label="Cost">{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(maf.cost)}</Row> : null}
        {maf.verified_at ? (
          <Row label="Verified by">
            {maf.verified_by_name ?? '—'} <span style={{ color: 'var(--muted)' }}>· {formatDateTime(maf.verified_at)}</span>
          </Row>
        ) : null}
        {maf.completed_at ? (
          <Row label={maf.status === 'cancelled' ? 'Cancelled by' : 'Completed by'}>
            {maf.completed_by_name ?? '—'} <span style={{ color: 'var(--muted)' }}>· {formatDateTime(maf.completed_at)}</span>
          </Row>
        ) : null}
      </div>

      <div style={{ marginTop: 16 }}>
        <MafActions
          mafId={maf.id}
          mafNumber={maf.maf_number}
          status={maf.status}
          priority={maf.priority as Priority}
          assignedTo={maf.assigned_to}
          completionNotes={maf.completion_notes}
          cost={maf.cost}
          isVendor={Boolean(assignee && assignee.kind !== 'staff')}
          canClose={Boolean(role?.can_close_maf)}
          currentUserId={currentUserId}
          assignees={(assignees as Assignee[] | null) ?? []}
        />
      </div>

      <div style={{ marginTop: 16 }}>
        <MafPhotos
          actionId={maf.id}
          photos={photos}
          canManage={Boolean(role?.can_close_maf)}
          currentUserId={currentUserId}
          defaultKind={isClosed || maf.status === 'awaiting_verification' ? 'after' : 'before'}
        />
      </div>

      <div style={{ marginTop: 16 }}>
        <MafParts
          actionId={maf.id}
          mafNumber={maf.maf_number}
          items={(partItems as PartItem[] | null) ?? []}
          txns={(partTxns as PartTxn[] | null) ?? []}
          canLog={maf.status !== 'cancelled'}
        />
      </div>

      <div style={{ marginTop: 16, background: 'var(--panel)', borderRadius: 12, padding: 20, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: '1.15rem', margin: 0 }}>Invoices for Jon</h2>
          <Link href={`/maintenance/invoices/new?maf=${maf.id}`} style={{ fontSize: 14, fontWeight: 600 }}>+ Log an invoice for this MAF</Link>
        </div>
        {((invoiceRows as { id: string; vendor_name: string; amount: number; invoice_date: string; status: string }[] | null) ?? []).length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)' }}>No invoices linked to this MAF.</p>
        ) : (
          ((invoiceRows as { id: string; vendor_name: string; amount: number; invoice_date: string; status: string }[] | null) ?? []).map((inv) => (
            <Link key={inv.id} href={`/maintenance/invoices/${inv.id}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--line)', textDecoration: 'none', color: 'inherit' }}>
              <span>
                <strong>{inv.vendor_name}</strong> <span style={{ color: 'var(--muted)' }}>· {formatDate(inv.invoice_date)}</span> <InvoiceStatusBadge status={inv.status} />
              </span>
              <strong>{currency.format(Number(inv.amount))}</strong>
            </Link>
          ))
        )}
      </div>

      <h2 style={{ fontSize: '1.2rem', marginTop: 28 }}>History</h2>
      <div style={{ background: 'var(--panel)', borderRadius: 12, padding: '4px 20px' }}>
        {((events as EventRow[] | null) ?? []).map((ev) => (
          <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)', fontSize: 14 }}>
            <span>
              <strong>{EVENT_LABELS[ev.event] ?? ev.event}</strong>
              {(ev.event === 'status_changed' || ev.event === 'reopened') && ev.from_value && ev.to_value
                ? ` — ${STATUS_LABELS[ev.from_value as MafStatus] ?? ev.from_value} → ${STATUS_LABELS[ev.to_value as MafStatus] ?? ev.to_value}`
                : ''}
              {(ev.event === 'reassigned' || ev.event === 'priority_changed') && ev.to_value
                ? ` — ${ev.from_value ?? '—'} → ${ev.to_value}`
                : ''}
              {ev.event === 'completed' && ev.from_value ? ` — from ${STATUS_LABELS[ev.from_value as MafStatus] ?? ev.from_value}` : ''}
              {ev.by_name ? <span style={{ color: 'var(--muted)' }}> by {ev.by_name}</span> : null}
            </span>
            <span style={{ color: 'var(--muted)' }}>{formatDateTime(ev.created_at)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
