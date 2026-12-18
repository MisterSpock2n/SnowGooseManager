import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import TimePageClient, { type Property, type TimeEntry, type UserRow } from './TimePageClient'
import type { OpenShift } from './TimeClock'

export const dynamic = 'force-dynamic'

export default async function TimePage() {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()

  if (error || !data?.claims) {
    redirect('/login')
  }

  const myEmail = String(data.claims.email ?? '').toLowerCase()

  const [propertiesRes, usersRes, entriesRes, shiftsRes] = await Promise.all([
    supabase.from('properties').select('id, name').order('name'),
    supabase.from('users').select('id, full_name, email').order('full_name'),
    supabase
      .from('time_entries')
      .select('id, entry_date, entry_type, work_type, hours_worked, calculated_pay, notes, property_id, user_id, properties(name), users(full_name)')
      .order('entry_date', { ascending: false })
      .limit(20),
    supabase
      .from('time_clock_shifts')
      .select('id, user_id, property_id, work_type, rate_applied, notes, clocked_in_at')
      .is('clocked_out_at', null)
      .order('clocked_in_at'),
  ])

  const users = ((usersRes.data as (UserRow & { email: string | null })[] | null) ?? [])
  const myUserId = users.find((u) => (u.email ?? '').toLowerCase() === myEmail)?.id ?? ''

  const loadError = propertiesRes.error
    ? `Could not load properties: ${propertiesRes.error.message}`
    : usersRes.error
      ? `Could not load users: ${usersRes.error.message}`
      : entriesRes.error
        ? `Could not load time entries: ${entriesRes.error.message}`
        : ''

  return (
    <TimePageClient
      initialProperties={(propertiesRes.data as Property[] | null) ?? []}
      initialUsers={users.map(({ id, full_name }) => ({ id, full_name }))}
      initialEntries={(entriesRes.data as TimeEntry[] | null) ?? []}
      loadError={loadError}
      initialShifts={(shiftsRes.data as OpenShift[] | null) ?? []}
      clockError={shiftsRes.error ? `The time clock is not available yet: ${shiftsRes.error.message}` : ''}
      myUserId={myUserId}
      myEmail={myEmail}
    />
  )
}
