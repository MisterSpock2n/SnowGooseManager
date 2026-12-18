// ThinkReservations External API (https://developers.thinkreservations.com).
// Server-only: uses a Restricted API Key bound to the Snow Goose Inn hotel.
// Snow_Goose_Manager_Full_Key (all read scopes, added 2026-12-18) is preferred; the older
// THINKRESERVATIONS_API_KEY (read:hotel + read:reservation) is the fallback.

const API_BASE = 'https://api.thinkreservations.com'

type LineItem = {
  id?: string
  billingDate?: string | null
  billingType?: string | null
  description?: string | null
  amount?: number | null
  actualAmount?: number | null
  canceled?: boolean | null
}

type Booking = {
  id?: string
  roomId?: string | null
  numberOfGuests?: number | null
  startDate?: string | null
  endDate?: string | null
  status?: string | null
  canceledAt?: string | null
  lineItems?: LineItem[] | null
}

type Customer = {
  fullName?: string | null
  firstName?: string | null
  lastName?: string | null
  repeatCustomer?: boolean | null
}

type Room = { id?: string; name?: string | null }

type Reservation = {
  id?: string
  customer?: Customer | null
  confirmationId?: string | null
  status?: string | null
  arrivalTime?: string | null
  channel?: string | null
  subTotal?: number | null
  canceledAt?: string | null
  bookings?: Booking[] | null
  lineItems?: LineItem[] | null
}

type ReservationPage = {
  content?: Reservation[]
  last?: boolean
  totalPages?: number
}

export type RoomRevenueResult =
  | { ok: true; date: string; revenue: number; reservations: number; lineItems: number }
  | { ok: false; status: number; error: string }

function day(value: string | null | undefined) {
  return (value ?? '').slice(0, 10)
}

function itemAmount(item: LineItem) {
  const value = item.actualAmount ?? item.amount ?? 0
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// Room revenue for one night: every non-canceled charge billed on that date,
// before taxes (taxes are itemized separately and not included in the amounts).
// Each room's total for the night is floored at 0, so a discount or credit can
// never make a room count as negative revenue.
export function sumRevenueForDate(reservations: Reservation[], date: string) {
  const seen = new Set<string>()
  let revenue = 0
  let reservationCount = 0
  let itemCount = 0

  const addRoom = (items: LineItem[]) => {
    let roomTotal = 0
    let counted = 0
    for (const item of items) {
      if (item.canceled) continue
      if (day(item.billingDate) !== date) continue
      if (item.id) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
      }
      roomTotal += itemAmount(item)
      counted += 1
    }
    revenue += Math.max(0, roomTotal)
    itemCount += counted
    return counted > 0
  }

  for (const reservation of reservations) {
    if (reservation.canceledAt) continue
    let counted = false
    for (const booking of reservation.bookings ?? []) {
      if (booking.canceledAt || booking.status === 'canceled' || booking.status === 'cancelled') continue
      if (addRoom(booking.lineItems ?? [])) counted = true
    }
    // Charges on the reservation itself (not tied to one room) are treated as one more "room".
    if (addRoom(reservation.lineItems ?? [])) counted = true
    if (counted) reservationCount += 1
  }

  return { revenue: Math.max(0, Math.round(revenue * 100) / 100), reservations: reservationCount, lineItems: itemCount }
}

function credentials() {
  const apiKey = process.env.Snow_Goose_Manager_Full_Key || process.env.THINKRESERVATIONS_API_KEY
  const hotelId = process.env.THINKRESERVATIONS_HOTEL_ID
  return apiKey && hotelId ? { apiKey, hotelId } : null
}

// All reservations with a stay touching [start, end]. Uses only the key's read:reservation scope.
async function fetchReservations(start: string, end: string): Promise<{ ok: true; reservations: Reservation[] } | { ok: false; status: number; error: string }> {
  const creds = credentials()
  if (!creds) {
    return { ok: false, status: 500, error: 'ThinkReservations is not set up yet (missing API key or hotel ID).' }
  }

  const all: Reservation[] = []
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({
      stay_on_start_date: start,
      stay_on_end_date: end,
      page: String(page),
      size: '100',
    })
    const res = await fetch(`${API_BASE}/v1/hotels/${encodeURIComponent(creds.hotelId)}/reservations?${params}`, {
      headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: 'application/json' },
      cache: 'no-store',
    })
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: 502, error: 'ThinkReservations rejected the API key. It may have expired or been revoked.' }
    }
    if (!res.ok) {
      return { ok: false, status: 502, error: `ThinkReservations returned an error (${res.status}).` }
    }
    const body = (await res.json()) as ReservationPage
    all.push(...(body.content ?? []))
    if (body.last !== false || (body.content ?? []).length === 0) break
  }
  return { ok: true, reservations: all }
}

export async function getRoomRevenueForDate(date: string): Promise<RoomRevenueResult> {
  const result = await fetchReservations(date, date)
  if (!result.ok) return result
  return { ok: true, date, ...sumRevenueForDate(result.reservations, date) }
}

// ---------- Upcoming arrivals (dashboard) ----------

export type UpcomingArrival = {
  id: string
  confirmationId: string | null
  arrival: string // YYYY-MM-DD
  departure: string // YYYY-MM-DD
  nights: number
  rooms: number
  guests: number
  subTotal: number | null // whole stay, before taxes
  arrivalTime: string | null
  channel: string | null
  guestName: string | null // needs read:customer
  repeatGuest: boolean
  roomNames: string[] // needs read:room
}

export type UpcomingResult =
  | { ok: true; start: string; end: string; arrivals: UpcomingArrival[]; roomNights: number; guests: number; revenue: number }
  | { ok: false; status: number; error: string }

function isCanceledBooking(b: Booking) {
  return Boolean(b.canceledAt) || b.status === 'canceled' || b.status === 'cancelled'
}

function nightsBetween(a: string, b: string) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86400000)) : 0
}

// Reservations arriving from `start` through `end` (inclusive). Guests already in house
// (arrived before `start`) are left out. Guest names and room names need extra key scopes
// (read:customer, read:room) that the Snow Goose key does not have, so they are not shown.
function guestName(c: Customer | null | undefined) {
  if (!c) return null
  const full = c.fullName?.trim() || [c.firstName, c.lastName].map((x) => x?.trim()).filter(Boolean).join(' ')
  return full || null
}

export function upcomingFromReservations(reservations: Reservation[], start: string, end: string, roomNames: Map<string, string> = new Map()) {
  const arrivals: UpcomingArrival[] = []
  const seen = new Set<string>()
  for (const r of reservations) {
    if (r.canceledAt) continue
    const id = r.id ?? r.confirmationId ?? ''
    if (id && seen.has(id)) continue
    const bookings = (r.bookings ?? []).filter((b) => !isCanceledBooking(b) && day(b.startDate))
    if (bookings.length === 0) continue
    const arrival = bookings.map((b) => day(b.startDate)).sort()[0]
    if (arrival < start || arrival > end) continue
    const departure = bookings.map((b) => day(b.endDate)).filter(Boolean).sort().pop() ?? arrival
    if (id) seen.add(id)
    arrivals.push({
      id: id || `${arrival}-${arrivals.length}`,
      confirmationId: r.confirmationId ?? null,
      arrival,
      departure,
      nights: nightsBetween(arrival, departure),
      rooms: bookings.length,
      guests: bookings.reduce((n, b) => n + (Number(b.numberOfGuests) || 0), 0),
      subTotal: typeof r.subTotal === 'number' && Number.isFinite(r.subTotal) ? r.subTotal : null,
      arrivalTime: r.arrivalTime?.trim() || null,
      channel: r.channel?.trim() || null,
      guestName: guestName(r.customer),
      repeatGuest: Boolean(r.customer?.repeatCustomer),
      roomNames: bookings.map((b) => (b.roomId ? roomNames.get(b.roomId) : undefined)).filter((n): n is string => Boolean(n)),
    })
  }
  arrivals.sort((a, b) => (a.arrival === b.arrival ? (a.confirmationId ?? '').localeCompare(b.confirmationId ?? '') : a.arrival < b.arrival ? -1 : 1))

  // Room-nights inside the window only, so a long stay does not inflate the week.
  let roomNights = 0
  for (const r of reservations) {
    if (r.canceledAt) continue
    for (const b of r.bookings ?? []) {
      if (isCanceledBooking(b)) continue
      const s = day(b.startDate), e = day(b.endDate)
      if (!s || !e) continue
      const from = s > start ? s : start
      const windowEnd = addDaysYmd(end, 1)
      const to = e < windowEnd ? e : windowEnd
      roomNights += nightsBetween(from, to)
    }
  }

  return {
    arrivals,
    roomNights,
    guests: arrivals.reduce((n, a) => n + a.guests, 0),
    revenue: Math.round(arrivals.reduce((n, a) => n + Math.max(0, a.subTotal ?? 0), 0) * 100) / 100,
  }
}

export function addDaysYmd(ymd: string, days: number) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// Room names (read:room). Best effort: without the scope, arrivals just show no room names.
async function fetchRoomNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const creds = credentials()
  if (!creds) return names
  try {
    const res = await fetch(`${API_BASE}/v1/hotels/${encodeURIComponent(creds.hotelId)}/rooms`, {
      headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: 'application/json' },
      next: { revalidate: 3600 },
    })
    if (!res.ok) return names
    const rooms = (await res.json()) as Room[]
    for (const r of Array.isArray(rooms) ? rooms : []) if (r.id && r.name) names.set(r.id, r.name)
  } catch {
    // ignore; names are optional
  }
  return names
}

export async function getUpcomingArrivals(start: string, days = 7): Promise<UpcomingResult> {
  const end = addDaysYmd(start, days - 1)
  const [result, roomNames] = await Promise.all([fetchReservations(start, end), fetchRoomNames()])
  if (!result.ok) return result
  return { ok: true, start, end, ...upcomingFromReservations(result.reservations, start, end, roomNames) }
}
