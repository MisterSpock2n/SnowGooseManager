import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import MaintenanceNav from '@/components/maintenance/MaintenanceNav'
import ScheduleForm from '../ScheduleForm'
import type { Assignee, Location } from '@/lib/maintenance'

export default async function NewSchedulePage() {
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data: assignees }, { data: locations }, { data: role }] = await Promise.all([
    supabase.from('maintenance_assignees').select('id, name, kind, role_label, phone').eq('active', true).order('sort_order'),
    supabase.from('maintenance_locations').select('id, name, kind').eq('active', true).order('sort_order'),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <Link href="/maintenance/preventive" style={{ fontSize: 14 }}>← Back to preventive maintenance</Link>
      <h1 style={{ fontSize: '2rem', margin: '8px 0' }}>New preventive schedule</h1>
      <p style={{ marginTop: 0, marginBottom: 20, color: 'var(--muted)' }}>
        Set up a task that repeats. The app opens a MAF for each location ahead of the due date.
      </p>
      <MaintenanceNav active="preventive" />
      {role?.can_close_maf ? (
        <ScheduleForm assignees={(assignees as Assignee[] | null) ?? []} locations={(locations as Location[] | null) ?? []} />
      ) : (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 24, color: 'var(--muted)' }}>
          Only Nick, Rhiannon, or Jon can set up preventive schedules.
        </div>
      )}
    </div>
  )
}
