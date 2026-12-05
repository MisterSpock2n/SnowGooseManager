export type MafStatus =
  | 'open'
  | 'in_progress'
  | 'awaiting_parts'
  | 'awaiting_vendor'
  | 'awaiting_verification'
  | 'completed'
  | 'cancelled'

export type Priority = 1 | 2 | 3 | 4 | 5

export const PRIORITIES: {
  value: Priority
  label: string
  short: string
  description: string
  color: string
  text: string
  responseDays: number | null
}[] = [
  { value: 1, short: 'P1', label: 'Emergency / Safety', description: 'Immediately, same day', color: '#D32F2F', text: '#FFFFFF', responseDays: 1 },
  { value: 2, short: 'P2', label: 'Urgent / Guest-impacting', description: 'Within 24–48 hours', color: '#F57C00', text: '#FFFFFF', responseDays: 2 },
  { value: 3, short: 'P3', label: 'Important', description: 'Within 1 week', color: '#FFB300', text: '#1F1F1F', responseDays: 7 },
  { value: 4, short: 'P4', label: 'Routine', description: 'Within 30 days', color: '#FDD835', text: '#1F1F1F', responseDays: 30 },
  { value: 5, short: 'P5', label: 'Low / Cosmetic', description: 'When convenient', color: '#C0CA33', text: '#1F1F1F', responseDays: null },
]

export function priorityInfo(p: number) {
  return PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[4]
}

export const STATUS_LABELS: Record<MafStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  awaiting_parts: 'Awaiting Parts',
  awaiting_vendor: 'Awaiting Vendor',
  awaiting_verification: 'Awaiting Verification',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const OPEN_STATUSES: MafStatus[] = [
  'open',
  'in_progress',
  'awaiting_parts',
  'awaiting_vendor',
  'awaiting_verification',
]

export const ASSIGNEE_GROUP_LABELS: Record<string, string> = {
  staff: 'Snow Goose staff',
  plumber: 'Outside help',
  electrician: 'Outside help',
  handyman: 'Outside help',
  other: 'Outside help',
}

export function daysOpen(discoveredAt: string, now = new Date()) {
  const ms = now.getTime() - new Date(discoveredAt).getTime()
  return Math.max(0, Math.floor(ms / 86_400_000))
}

// Today's date in Eastern time as YYYY-MM-DD
export function todayEastern(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now)
}

// Preventive MAFs are overdue after their due date; others after their priority's response time
export function isOverdue(priority: number, discoveredAt: string, now = new Date(), dueDate?: string | null) {
  if (dueDate) return todayEastern(now) > dueDate
  const days = priorityInfo(priority).responseDays
  if (days === null) return false
  return now.getTime() - new Date(discoveredAt).getTime() > days * 86_400_000
}

export function formatDateTime(value: string | null) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/New_York',
  }).format(new Date(value))
}

// Supabase returns joined rows as an object or a one-item array depending on the relationship
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

export type Assignee = {
  id: string
  name: string
  kind: 'staff' | 'plumber' | 'electrician' | 'handyman' | 'other'
  role_label: string | null
  phone: string | null
}

export type Location = {
  id: number
  name: string
  kind: string
}

// ---------- Preventive maintenance schedules ----------

export type EveryUnit = 'day' | 'week' | 'month' | 'year'
export type RepeatFrom = 'schedule' | 'completion'

export type Schedule = {
  id: string
  title: string
  instructions: string | null
  priority: number
  assigned_to: string
  every_count: number
  every_unit: EveryUnit
  repeat_from: RepeatFrom
  next_due: string | null
  lead_days: number
  active: boolean
  created_by_name: string | null
  last_generated_at: string | null
}

export const EVERY_UNITS: { value: EveryUnit; one: string; many: string }[] = [
  { value: 'day', one: 'day', many: 'days' },
  { value: 'week', one: 'week', many: 'weeks' },
  { value: 'month', one: 'month', many: 'months' },
  { value: 'year', one: 'year', many: 'years' },
]

export function frequencyLabel(count: number, unit: EveryUnit) {
  const u = EVERY_UNITS.find((x) => x.value === unit) ?? EVERY_UNITS[2]
  if (count === 1) {
    return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[unit]
  }
  if (unit === 'month' && count === 3) return 'Every 3 months (quarterly)'
  if (unit === 'month' && count === 6) return 'Every 6 months'
  return `Every ${count} ${count === 1 ? u.one : u.many}`
}

// Format a plain YYYY-MM-DD date without shifting it across time zones
export function formatDay(value: string | null) {
  if (!value) return '—'
  const [y, m, d] = value.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

// Days from today (Eastern) until a YYYY-MM-DD date; negative means past
export function daysUntil(value: string, now = new Date()) {
  const [ty, tm, td] = todayEastern(now).split('-').map(Number)
  const [y, m, d] = value.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000)
}

// The day MAFs will be opened for a schedule's next due date
export function opensOn(nextDue: string, leadDays: number) {
  const [y, m, d] = nextDue.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d - leadDays))
  return t.toISOString().slice(0, 10)
}

// Starting points for common inn tasks; everything stays editable
export const SCHEDULE_TEMPLATES: {
  title: string
  instructions: string
  every_count: number
  every_unit: EveryUnit
  priority: Priority
  locationKind: 'guest_room' | 'none'
}[] = [
  { title: 'Replace carbon pre-filter in air purifier', instructions: '', every_count: 3, every_unit: 'month', priority: 4, locationKind: 'guest_room' },
  { title: 'Test smoke and CO detectors', instructions: 'Press test on each detector. Replace any that fail or are past their expiration date.', every_count: 1, every_unit: 'month', priority: 3, locationKind: 'guest_room' },
  { title: 'Replace smoke detector batteries', instructions: '', every_count: 1, every_unit: 'year', priority: 3, locationKind: 'guest_room' },
  { title: 'Change furnace / HVAC filters', instructions: 'Note the filter size in the completion notes.', every_count: 3, every_unit: 'month', priority: 4, locationKind: 'none' },
  { title: 'Inspect fire extinguishers', instructions: 'Check the gauge is in the green, the pin and seal are intact, and initial the tag.', every_count: 1, every_unit: 'month', priority: 3, locationKind: 'none' },
  { title: 'Clean dryer vent and lint duct', instructions: '', every_count: 6, every_unit: 'month', priority: 3, locationKind: 'none' },
  { title: 'Flush water heater', instructions: '', every_count: 1, every_unit: 'year', priority: 4, locationKind: 'none' },
  { title: 'Clean kitchen range hood filters', instructions: '', every_count: 1, every_unit: 'month', priority: 4, locationKind: 'none' },
]

export function locationSummary(names: string[]) {
  if (names.length === 0) return 'No locations'
  const rooms = names.filter((n) => n.startsWith('Room '))
  if (names.length > 4) return rooms.length === names.length ? `${names.length} guest rooms` : `${names.length} locations`
  return names.join(', ')
}
