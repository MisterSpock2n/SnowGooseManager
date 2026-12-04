'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'
import PrioritySelect from '@/components/maintenance/PrioritySelect'
import {
  EVERY_UNITS,
  SCHEDULE_TEMPLATES,
  frequencyLabel,
  opensOn,
  formatDay,
  todayEastern,
  type Assignee,
  type EveryUnit,
  type Location,
  type Priority,
  type RepeatFrom,
  type Schedule,
} from '@/lib/maintenance'

const fieldStyle = { display: 'grid', gap: 6, minWidth: 0 } as const
const inputStyle = { padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line)', fontSize: 15, background: 'var(--panel)' } as const
const labelStyle = { fontWeight: 600, fontSize: 14 } as const
const hintStyle = { fontSize: 13, color: 'var(--muted)' } as const
const chipStyle = { padding: '6px 12px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--panel-2)', fontSize: 13, cursor: 'pointer', color: 'var(--text)' } as const

export default function ScheduleForm({
  assignees,
  locations,
  schedule,
  scheduleLocationIds,
}: {
  assignees: Assignee[]
  locations: Location[]
  schedule?: Schedule
  scheduleLocationIds?: number[]
}) {
  const router = useRouter()
  const supabase = createClient()
  const editing = Boolean(schedule)

  const [title, setTitle] = useState(schedule?.title ?? '')
  const [instructions, setInstructions] = useState(schedule?.instructions ?? '')
  const [locationIds, setLocationIds] = useState<number[]>(scheduleLocationIds ?? [])
  const [assignedTo, setAssignedTo] = useState(schedule?.assigned_to ?? '')
  const [priority, setPriority] = useState<Priority | null>((schedule?.priority as Priority) ?? 4)
  const [everyCount, setEveryCount] = useState(String(schedule?.every_count ?? 3))
  const [everyUnit, setEveryUnit] = useState<EveryUnit>(schedule?.every_unit ?? 'month')
  const [repeatFrom, setRepeatFrom] = useState<RepeatFrom>(schedule?.repeat_from ?? 'completion')
  const [nextDue, setNextDue] = useState(schedule ? schedule.next_due ?? '' : todayEastern())
  const [leadDays, setLeadDays] = useState(String(schedule?.lead_days ?? 14))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const staff = assignees.filter((a) => a.kind === 'staff')
  const outside = assignees.filter((a) => a.kind !== 'staff')
  const guestRooms = locations.filter((l) => l.kind === 'guest_room')
  const otherAreas = locations.filter((l) => l.kind !== 'guest_room')
  const allRoomsPicked = guestRooms.length > 0 && guestRooms.every((r) => locationIds.includes(r.id))

  function toggleLocation(id: number) {
    setLocationIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  }

  function toggleAllRooms() {
    const roomIds = guestRooms.map((r) => r.id)
    setLocationIds((ids) => (allRoomsPicked ? ids.filter((x) => !roomIds.includes(x)) : Array.from(new Set([...ids, ...roomIds]))))
  }

  function applyTemplate(t: (typeof SCHEDULE_TEMPLATES)[number]) {
    setTitle(t.title)
    setInstructions(t.instructions)
    setEveryCount(String(t.every_count))
    setEveryUnit(t.every_unit)
    setPriority(t.priority)
    if (t.locationKind === 'guest_room') setLocationIds(guestRooms.map((r) => r.id))
  }

  const count = Math.max(1, Number(everyCount) || 1)
  const lead = Math.max(0, Number(leadDays) || 0)
  const waiting = editing && repeatFrom === 'completion' && !nextDue

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMessage('')
    if (!priority) return setMessage('Please choose a priority.')
    if (locationIds.length === 0) return setMessage('Pick at least one location. Each location gets its own MAF.')
    if (!nextDue && !waiting) return setMessage('Please choose the due date.')

    setSaving(true)
    const fields = {
      title: title.trim(),
      instructions: instructions.trim() || null,
      priority,
      assigned_to: assignedTo,
      every_count: count,
      every_unit: everyUnit,
      repeat_from: repeatFrom,
      next_due: nextDue || null,
      lead_days: lead,
    }

    let id = schedule?.id
    if (editing && id) {
      const { error } = await supabase.from('maintenance_schedules').update(fields).eq('id', id)
      if (error) {
        setSaving(false)
        return setMessage(`Could not save: ${error.message}`)
      }
      const { error: delError } = await supabase.from('maintenance_schedule_locations').delete().eq('schedule_id', id)
      if (delError) {
        setSaving(false)
        return setMessage(`Could not update locations: ${delError.message}`)
      }
    } else {
      const { data, error } = await supabase.from('maintenance_schedules').insert(fields).select('id').single()
      if (error || !data) {
        setSaving(false)
        return setMessage(`Could not save: ${error?.message ?? 'unknown error'}`)
      }
      id = data.id as string
    }

    const { error: locError } = await supabase
      .from('maintenance_schedule_locations')
      .insert(locationIds.map((location_id) => ({ schedule_id: id, location_id })))
    if (locError) {
      setSaving(false)
      return setMessage(`Saved, but the locations could not be saved: ${locError.message}`)
    }

    router.push(`/maintenance/preventive/${id}?saved=1`)
    router.refresh()
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 18, background: 'var(--panel)', borderRadius: 12, padding: 24 }}>
      {!editing ? (
        <div style={fieldStyle}>
          <span style={labelStyle}>Start from a common task (optional)</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {SCHEDULE_TEMPLATES.map((t) => (
              <button key={t.title} type="button" onClick={() => applyTemplate(t)} style={chipStyle}>
                {t.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div style={fieldStyle}>
        <label htmlFor="title" style={labelStyle}>Task</label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Replace carbon pre-filter in air purifier" style={inputStyle} />
        <span style={hintStyle}>This becomes the MAF description.</span>
      </div>

      <div style={fieldStyle}>
        <label htmlFor="instructions" style={labelStyle}>Instructions <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(optional)</span></label>
        <textarea id="instructions" value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={3} placeholder="Part numbers, steps, where supplies are kept." style={{ ...inputStyle, resize: 'vertical' }} />
      </div>

      <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 14, margin: 0, display: 'grid', gap: 10 }}>
        <legend style={{ ...labelStyle, padding: '0 6px' }}>Locations</legend>
        <span style={hintStyle}>Each location gets its own MAF so rooms can be checked off one at a time.</span>
        <div>
          <button type="button" onClick={toggleAllRooms} style={chipStyle}>
            {allRoomsPicked ? 'Clear guest rooms' : 'All guest rooms'}
          </button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6 }}>
          {[...guestRooms, ...otherAreas].map((l) => (
            <label key={l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
              <input type="checkbox" checked={locationIds.includes(l.id)} onChange={() => toggleLocation(l.id)} />
              {l.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <div style={fieldStyle}>
          <label htmlFor="assigned" style={labelStyle}>Assigned to</label>
          <select id="assigned" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} required style={inputStyle}>
            <option value="" disabled>Who should take care of this?</option>
            <optgroup label="Snow Goose staff">
              {staff.map((a) => <option key={a.id} value={a.id}>{a.name}{a.role_label ? ` — ${a.role_label}` : ''}</option>)}
            </optgroup>
            <optgroup label="Outside help">
              {outside.map((a) => <option key={a.id} value={a.id}>{a.name}{a.role_label ? ` — ${a.role_label}` : ''}</option>)}
            </optgroup>
          </select>
        </div>
        <div style={fieldStyle}>
          <span style={labelStyle}>Priority</span>
          <PrioritySelect value={priority} onChange={setPriority} />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
        <div style={fieldStyle}>
          <label htmlFor="everyCount" style={labelStyle}>Repeats every</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input id="everyCount" type="number" min={1} max={365} value={everyCount} onChange={(e) => setEveryCount(e.target.value)} required style={{ ...inputStyle, width: 90 }} />
            <select aria-label="Unit" value={everyUnit} onChange={(e) => setEveryUnit(e.target.value as EveryUnit)} style={{ ...inputStyle, flex: 1 }}>
              {EVERY_UNITS.map((u) => <option key={u.value} value={u.value}>{count === 1 ? u.one : u.many}</option>)}
            </select>
          </div>
          <span style={hintStyle}>{frequencyLabel(count, everyUnit)}</span>
        </div>
        <div style={fieldStyle}>
          <label htmlFor="nextDue" style={labelStyle}>{editing ? 'Next due date' : 'First due date'}</label>
          <input id="nextDue" type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} required={!waiting} style={inputStyle} />
          {waiting ? <span style={hintStyle}>Waiting for the current MAFs to be closed. Leave blank to keep waiting.</span> : null}
        </div>
        <div style={fieldStyle}>
          <label htmlFor="leadDays" style={labelStyle}>Open the MAF ahead by</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input id="leadDays" type="number" min={0} max={90} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} style={{ ...inputStyle, width: 90 }} />
            <span style={{ fontSize: 14 }}>days</span>
          </div>
          <span style={hintStyle}>{nextDue ? `MAFs open ${formatDay(opensOn(nextDue, lead))}` : 'Gives time to order parts.'}</span>
        </div>
      </div>

      <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 14, margin: 0, display: 'grid', gap: 8 }}>
        <legend style={{ ...labelStyle, padding: '0 6px' }}>Next date is counted from</legend>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="radio" name="repeatFrom" checked={repeatFrom === 'completion'} onChange={() => setRepeatFrom('completion')} style={{ marginTop: 3 }} />
          <span><strong>When the work is finished</strong>: the next round starts counting once every MAF from this round is closed.</span>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="radio" name="repeatFrom" checked={repeatFrom === 'schedule'} onChange={() => setRepeatFrom('schedule')} style={{ marginTop: 3 }} />
          <span><strong>The due date</strong>: stays on a fixed calendar, e.g. the 1st of every quarter.</span>
        </label>
      </fieldset>

      {message ? (
        <div role="alert" style={{ background: 'var(--bad-bg)', border: '1px solid var(--bad-line)', color: 'var(--bad)', padding: '10px 14px', borderRadius: 8 }}>{message}</div>
      ) : null}

      <div>
        <button type="submit" disabled={saving} style={{ padding: '12px 22px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, fontSize: 15, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Create schedule'}
        </button>
      </div>
    </form>
  )
}
