'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase-browser'
import type { Property, UserRow } from './TimePageClient'

type WorkType = 'cleaning' | 'maintenance' | 'it' | 'general'

export type OpenShift = {
  id: string
  user_id: string
  property_id: string
  work_type: WorkType
  rate_applied: number
  notes: string | null
  clocked_in_at: string
}

const WORK_LABELS: Record<WorkType, string> = { cleaning: 'Cleaning', maintenance: 'Maintenance', it: 'IT', general: 'General' }

// Same default rates as the manual entry form.
function defaultRate(w: WorkType) {
  return w === 'it' ? '75' : w === 'general' ? '25' : '40'
}

function elapsedText(fromIso: string, now: number) {
  const ms = Math.max(0, now - Date.parse(fromIso))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// Matches the database rule: nearest quarter hour, at least 0.25 h.
function roundedHours(fromIso: string, now: number) {
  const ms = Math.max(0, now - Date.parse(fromIso))
  return Math.max(0.25, Math.round(ms / 900000) * 0.25)
}

function clockTime(iso: string) {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  return d.toLocaleString('en-US', sameDay ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

const card = { border: '1px solid var(--line)', borderRadius: 10, padding: 16, background: 'var(--panel-2)' } as const
const btn = { padding: '10px 16px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, cursor: 'pointer' } as const

export default function TimeClock({
  properties,
  users,
  initialShifts,
  myUserId,
  myEmail,
  onEntryCreated,
}: {
  properties: Property[]
  users: UserRow[]
  initialShifts: OpenShift[]
  myUserId: string
  myEmail: string
  onEntryCreated: () => Promise<void> | void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [shifts, setShifts] = useState<OpenShift[]>(initialShifts)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  const free = users.filter((u) => !shifts.some((s) => s.user_id === u.id))
  const [userId, setUserId] = useState(() => (free.some((u) => u.id === myUserId) ? myUserId : free[0]?.id ?? ''))
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? '')
  const [workType, setWorkType] = useState<WorkType>('cleaning')
  const [rate, setRate] = useState(defaultRate('cleaning'))
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (shifts.length === 0) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [shifts.length])

  const name = (id: string) => users.find((u) => u.id === id)?.full_name ?? 'Unknown'
  const propName = (id: string) => properties.find((p) => p.id === id)?.name ?? ''
  const selectedUser = free.some((u) => u.id === userId) ? userId : free[0]?.id ?? ''

  async function reload() {
    const { data, error } = await supabase
      .from('time_clock_shifts')
      .select('id, user_id, property_id, work_type, rate_applied, notes, clocked_in_at')
      .is('clocked_out_at', null)
      .order('clocked_in_at')
    if (!error) setShifts((data as OpenShift[] | null) ?? [])
  }

  async function clockIn(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUser || !propertyId) return
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.from('time_clock_shifts').insert({
      user_id: selectedUser,
      property_id: propertyId,
      work_type: workType,
      rate_applied: Number(rate || 0),
      notes: notes.trim() || null,
      clocked_in_by: myEmail || null,
    })
    if (error) {
      const dup = error.code === '23505'
      setMessage({ text: dup ? `${name(selectedUser)} is already on the clock.` : `Could not clock in: ${error.message}`, error: true })
    } else {
      setMessage({ text: `${name(selectedUser)} clocked in at ${clockTime(new Date().toISOString())}.`, error: false })
      setNotes('')
    }
    await reload()
    setNow(Date.now())
    setBusy(false)
  }

  async function clockOut(s: OpenShift) {
    const hrs = roundedHours(s.clocked_in_at, now)
    if (!window.confirm(`Clock out ${name(s.user_id)}? This logs about ${hrs} h of ${WORK_LABELS[s.work_type].toLowerCase()} work.`)) return
    setBusy(true)
    setMessage(null)
    const { data, error } = await supabase.rpc('clock_out_shift', { p_shift_id: s.id })
    if (error) {
      setMessage({ text: `Could not clock out: ${error.message}`, error: true })
    } else {
      const entry = data as { hours_worked: number; calculated_pay: number } | null
      setMessage({
        text: `${name(s.user_id)} clocked out. Logged ${Number(entry?.hours_worked ?? hrs)} h, $${Number(entry?.calculated_pay ?? 0).toFixed(2)}.`,
        error: false,
      })
      await onEntryCreated()
    }
    await reload()
    setBusy(false)
  }

  async function discard(s: OpenShift) {
    if (!window.confirm(`Discard ${name(s.user_id)}'s shift without logging any time? Use this only for a mistaken clock-in.`)) return
    setBusy(true)
    const { error } = await supabase.from('time_clock_shifts').delete().eq('id', s.id).is('clocked_out_at', null)
    setMessage(error ? { text: `Could not discard: ${error.message}`, error: true } : { text: 'Shift discarded. No time was logged.', error: false })
    await reload()
    setBusy(false)
  }

  return (
    <section style={{ marginBottom: 32 }} aria-label="Time clock">
      <h2 style={{ fontSize: '1.25rem', marginBottom: 4 }}>Time clock</h2>
      <p style={{ marginTop: 0, marginBottom: 14, color: 'var(--muted)' }}>
        Clock in when you start and out when you finish. Clocking out logs an hourly entry, rounded to the nearest quarter hour.
      </p>

      {shifts.length > 0 ? (
        <div style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
          {shifts.map((s) => (
            <div key={s.id} style={{ ...card, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{name(s.user_id)}</div>
                <div style={{ color: 'var(--muted)', fontSize: 14 }}>
                  {WORK_LABELS[s.work_type]} · ${Number(s.rate_applied).toFixed(0)}/h · since {clockTime(s.clocked_in_at)}
                  {properties.length > 1 ? ` · ${propName(s.property_id)}` : ''}
                  {s.notes ? ` · ${s.notes}` : ''}
                </div>
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums', fontSize: '1.6rem', fontWeight: 700 }} aria-live="off">
                {elapsedText(s.clocked_in_at, now)}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => clockOut(s)} disabled={busy} style={btn}>
                  Clock out
                </button>
                <button
                  type="button"
                  onClick={() => discard(s)}
                  disabled={busy}
                  style={{ ...btn, background: 'var(--panel)', color: 'var(--bad)', border: '1px solid var(--bad)' }}
                >
                  Discard
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p style={{ ...card, marginTop: 0, color: 'var(--muted)' }}>Nobody is on the clock.</p>
      )}

      {free.length > 0 ? (
        <form onSubmit={clockIn} style={{ ...card, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 6 }}>
            Person
            <select value={selectedUser} onChange={(e) => setUserId(e.target.value)} required>
              {free.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            Work type
            <select
              value={workType}
              onChange={(e) => {
                const w = e.target.value as WorkType
                setWorkType(w)
                setRate(defaultRate(w))
              }}
            >
              {(Object.keys(WORK_LABELS) as WorkType[]).map((w) => (
                <option key={w} value={w}>
                  {WORK_LABELS[w]}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            Rate ($/h)
            <input type="number" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} required />
          </label>
          {properties.length > 1 ? (
            <label style={{ display: 'grid', gap: 6 }}>
              Property
              <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} required>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label style={{ display: 'grid', gap: 6, gridColumn: '1 / -1' }}>
            Note (optional)
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Rooms 4–7 turnover" />
          </label>
          <button type="submit" disabled={busy || !selectedUser || !propertyId} style={{ ...btn, gridColumn: '1 / -1', padding: '12px 16px' }}>
            {busy ? 'Working…' : 'Clock in'}
          </button>
        </form>
      ) : null}

      {message ? (
        <p role="status" style={{ marginTop: 10, color: message.error ? 'var(--bad)' : 'var(--ok)' }}>
          {message.text}
        </p>
      ) : null}
    </section>
  )
}
