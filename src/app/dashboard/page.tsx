import Link from 'next/link'
import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getRoomRevenueForDate, getUpcomingArrivals, type UpcomingArrival } from '@/lib/thinkreservations'
import { OPEN_STATUSES, isOverdue, one, priorityInfo } from '@/lib/maintenance'
import { stockState, type InventoryItem } from '@/lib/inventory'
import { isPastDue } from '@/lib/invoices'

export const dynamic = 'force-dynamic'

const TZ = 'America/New_York'

function todayInNY() {
  // YYYY-MM-DD for today at the inn
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function longDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

function money0(n: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

type MafRow = {
  id: string
  maf_number: string | null
  description: string | null
  priority: number
  status: string
  room_out_of_service: boolean | null
  discovered_at: string
  due_date: string | null
  maintenance_locations: { name: string } | { name: string }[] | null
}

type InvoiceRow = { amount: number; due_date: string | null; status: string }

function Panel({ title, section, children }: { title: string; section: string; children: React.ReactNode }) {
  return (
    <section className="panel" data-section={section} aria-label={title}>
      <div className="panel-head">
        <span className="cap">{title}</span>
        <span className="rule" />
      </div>
      <div className="panel-body">{children}</div>
    </section>
  )
}

async function TonightRevenue({ date }: { date: string }) {
  let result: Awaited<ReturnType<typeof getRoomRevenueForDate>>
  try {
    result = await getRoomRevenueForDate(date)
  } catch {
    result = { ok: false, status: 502, error: 'Could not reach ThinkReservations.' }
  }
  if (!result.ok) {
    return (
      <div>
        <div className="label">Room revenue tonight</div>
        <p className="err" style={{ margin: '6px 0 0' }}>{result.error}</p>
      </div>
    )
  }
  return (
    <div className="mini two">
      <div>
        <div className="label">Room revenue tonight</div>
        <div className="kpi">{money0(result.revenue)}</div>
        <div className="meta">From ThinkReservations, before taxes</div>
      </div>
      <div>
        <div className="label">Reservations</div>
        <div className="kpi">{result.reservations}</div>
        <div className="meta">Staying tonight</div>
      </div>
    </div>
  )
}

function dayHeading(ymd: string, today: string) {
  if (ymd === today) return 'Today'
  if (ymd === addDays(today, 1)) return 'Tomorrow'
  const [y, m, d] = ymd.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function ArrivalRow({ a }: { a: UpcomingArrival }) {
  const rooms = a.roomNames.length ? a.roomNames.join(', ') : a.rooms > 1 ? plural(a.rooms, 'room') : null
  const bits = [rooms, plural(a.nights, 'night'), a.guests ? plural(a.guests, 'guest') : null, a.arrivalTime ? `ETA ${a.arrivalTime}` : null]
  const conf = a.confirmationId ? `#${a.confirmationId}` : 'Reservation'
  return (
    <div className="row">
      <span>
        {a.guestName ? (
          <>
            <strong>{a.guestName}</strong>
            {a.repeatGuest ? <span className="meta" title="Has stayed before"> · returning</span> : null}
            <span className="meta"> · </span>
          </>
        ) : null}
        <span className="code">{conf}</span>
        <span className="meta"> · {bits.filter(Boolean).join(', ')}</span>
      </span>
      <span className="v">{a.subTotal === null ? '—' : money0(a.subTotal)}</span>
    </div>
  )
}

async function UpcomingReservations({ today }: { today: string }) {
  let result: Awaited<ReturnType<typeof getUpcomingArrivals>>
  try {
    result = await getUpcomingArrivals(today, 7)
  } catch {
    result = { ok: false, status: 502, error: 'Could not reach ThinkReservations.' }
  }
  if (!result.ok) return <p className="err" style={{ margin: 0 }}>{result.error}</p>

  const byDay = new Map<string, UpcomingArrival[]>()
  for (const a of result.arrivals) byDay.set(a.arrival, [...(byDay.get(a.arrival) ?? []), a])

  return (
    <div>
      <div className="mini">
        <div>
          <div className="label">Arrivals</div>
          <div className="kpi">{result.arrivals.length}</div>
        </div>
        <div>
          <div className="label">Nights</div>
          <div className="kpi">{result.roomNights}</div>
        </div>
        <div>
          <div className="label">Booked</div>
          <div className="kpi">{money0(result.revenue)}</div>
        </div>
      </div>
      <div className="meta" style={{ marginTop: 4 }}>
        {dayHeading(result.start, today)} – {dayHeading(result.end, today)}. Nights count every booked room night this week, including guests already in house; booked is the full stay of each arrival, before taxes.
      </div>
      {result.arrivals.length === 0 ? (
        <p className="empty">No arrivals in the next 7 days.</p>
      ) : (
        <div className="upcoming" style={{ marginTop: 10 }}>
          {Array.from(byDay.entries()).map(([ymd, list]) => (
            <div key={ymd} className="upcoming-day">
              <div className="label upcoming-head">
                {dayHeading(ymd, today)} · {plural(list.length, 'arrival')}
              </div>
              {list.map((a) => <ArrivalRow key={a.id} a={a} />)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function addDays(ymd: string, days: number) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: claims, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claims?.claims) redirect('/login')

  const today = todayInNY()

  const [mafsRes, itemsRes, invoicesRes, schedulesRes] = await Promise.all([
    supabase
      .from('maintenance_actions')
      .select('id, maf_number, description, priority, status, room_out_of_service, discovered_at, due_date, maintenance_locations(name)')
      .in('status', OPEN_STATUSES)
      .order('priority', { ascending: true })
      .order('discovered_at', { ascending: true }),
    supabase.from('inventory_items').select('quantity_on_hand, reorder_level, last_counted_at, active'),
    supabase.from('owner_invoices').select('amount, due_date, status').in('status', ['new', 'seen', 'disputed']),
    supabase.from('maintenance_schedules').select('next_due').eq('active', true).not('next_due', 'is', null).lte('next_due', addDays(today, 14)),
  ])

  // Maintenance
  const mafs = (mafsRes.data as MafRow[] | null) ?? []
  const toVerify = mafs.filter((m) => m.status === 'awaiting_verification').length
  const overdue = mafs.filter((m) => isOverdue(m.priority, m.discovered_at, new Date(), m.due_date)).length
  const outOfService = mafs.filter((m) => m.room_out_of_service).length
  const topMafs = mafs.slice(0, 4)
  const preventiveSoon = (schedulesRes.data as { next_due: string }[] | null)?.length ?? 0

  // Inventory
  const items = ((itemsRes.data as (Pick<InventoryItem, 'quantity_on_hand' | 'reorder_level' | 'last_counted_at'> & { active: boolean })[] | null) ?? []).filter((i) => i.active)
  const lowOrOut = items.filter((i) => ['low', 'out'].includes(stockState(i))).length
  const uncounted = items.filter((i) => stockState(i) === 'uncounted').length
  const counted = items.length - uncounted
  const countedPct = items.length ? Math.round((counted / items.length) * 100) : 0

  // Owner invoices
  const unpaid = (invoicesRes.data as InvoiceRow[] | null) ?? []
  const unpaidTotal = unpaid.reduce((s, r) => s + Number(r.amount), 0)
  const newInvoices = unpaid.filter((r) => r.status === 'new').length
  const pastDue = unpaid.filter((r) => isPastDue(r.due_date, r.status)).length

  return (
    <div>
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="stardate">{longDate(today)}</div>
      </div>

      <div className="grid g-1-2">
        <Panel title="Tonight" section="time">
          <div className="tonight">
            <div className="info">
              <Suspense
                fallback={
                  <div>
                    <div className="label">Room revenue tonight</div>
                    <div className="meta" style={{ marginTop: 6 }}>Checking ThinkReservations…</div>
                  </div>
                }
              >
                <TonightRevenue date={today} />
              </Suspense>
            </div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <span>Rooms out of service</span>
            <span className="v" style={{ color: outOfService ? 'var(--bad)' : 'var(--ok)' }}>{outOfService}</span>
          </div>
          <div className="btns">
            <Link href="/time" className="lbtn">Log overnight</Link>
          </div>
        </Panel>

        <Panel title="Upcoming reservations · next 7 days" section="payroll">
          <Suspense fallback={<div className="meta">Checking ThinkReservations…</div>}>
            <UpcomingReservations today={today} />
          </Suspense>
          <div className="btns">
            <a href="https://manage.thinkreservations.com" target="_blank" rel="noopener noreferrer" className="lbtn">Open ThinkReservations</a>
          </div>
        </Panel>
      </div>

      <div className="grid g-3" style={{ marginTop: 14 }}>
        <Panel title="Maintenance" section="maintenance">
          <div className="mini">
            <div>
              <div className="label">Open MAFs</div>
              <div className="kpi">{mafs.length}</div>
            </div>
            <div>
              <div className="label">To verify</div>
              <div className="kpi">{toVerify}</div>
            </div>
            <div>
              <div className="label">Overdue</div>
              <div className="kpi" style={overdue ? { color: 'var(--bad)' } : undefined}>{overdue}</div>
            </div>
          </div>
          {mafsRes.error ? (
            <p className="err">Could not load MAFs: {mafsRes.error.message}</p>
          ) : topMafs.length === 0 ? (
            <p className="empty">Nothing open. Nice.</p>
          ) : (
            <ul className="list" style={{ marginTop: 10 }}>
              {topMafs.map((m) => {
                const p = priorityInfo(m.priority)
                const loc = one(m.maintenance_locations)?.name
                return (
                  <li key={m.id}>
                    <span className="code">{(m.maf_number ?? '').split('-').pop()}</span>
                    <Link href={`/maintenance/${m.id}`}>
                      {m.description ?? 'Untitled'}
                      {loc ? <span className="meta"> · {loc}</span> : null}
                    </Link>
                    <span
                      style={{ background: p.color, color: p.text, borderRadius: 999, padding: '2px 9px', fontSize: 13, fontWeight: 600 }}
                      title={p.label}
                    >
                      {p.short}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="row" style={{ marginTop: 8 }}>
            <Link href="/maintenance/preventive">Preventive due in the next 14 days</Link>
            <span className="v">{preventiveSoon}</span>
          </div>
          <div className="btns">
            <Link href="/maintenance/new" className="lbtn">New MAF</Link>
            <Link href="/maintenance" className="lbtn ghost">All open</Link>
          </div>
        </Panel>

        <Panel title="Inventory" section="inventory">
          <div className="mini two">
            <div>
              <div className="label">Low or out</div>
              <div className="kpi">{lowOrOut}</div>
            </div>
            <div>
              <div className="label">Need first count</div>
              <div className="kpi">{uncounted}</div>
            </div>
          </div>
          {itemsRes.error ? (
            <p className="err">Could not load inventory: {itemsRes.error.message}</p>
          ) : (
            <div style={{ marginTop: 14 }}>
              <div className="row" style={{ paddingTop: 0 }}>
                <span>Counted so far</span>
                <span className="v">{counted} of {items.length}</span>
              </div>
              <div className="bar-meter" role="img" aria-label={`${countedPct}% of items counted`}>
                <i style={{ width: `${countedPct}%` }} />
              </div>
            </div>
          )}
          <div className="btns">
            <Link href="/inventory/count" className="lbtn">Count sheet</Link>
            <Link href="/inventory/shopping" className="lbtn ghost">Shopping list</Link>
          </div>
        </Panel>

        <Panel title="Invoices for Jon" section="dashboard">
          <div className="mini two">
            <div>
              <div className="label">New</div>
              <div className="kpi">{newInvoices}</div>
            </div>
            <div>
              <div className="label">Unpaid</div>
              <div className="kpi">{money0(unpaidTotal)}</div>
            </div>
          </div>
          {invoicesRes.error ? (
            <p className="err">Could not load invoices: {invoicesRes.error.message}</p>
          ) : (
            <div style={{ marginTop: 12 }}>
              <div className="row">
                <span>Unpaid invoices</span>
                <span className="v">{unpaid.length}</span>
              </div>
              <div className="row">
                <span>Past due</span>
                <span className="v" style={pastDue ? { color: 'var(--bad)' } : undefined}>{pastDue}</span>
              </div>
            </div>
          )}
          <div className="btns">
            <Link href="/maintenance/invoices" className="lbtn">Open invoices</Link>
          </div>
        </Panel>
      </div>

      <div className="quick">
        <Link href="/time" className="lbtn" style={{ background: 'var(--time)' }}>Log time</Link>
        <Link href="/payroll" className="lbtn" style={{ background: 'var(--pay)' }}>Payroll</Link>
        <Link href="/maintenance/new" className="lbtn" style={{ background: 'var(--maint)' }}>Report a problem</Link>
        <Link href="/inventory" className="lbtn" style={{ background: 'var(--inv)' }}>Received / used</Link>
      </div>
    </div>
  )
}
