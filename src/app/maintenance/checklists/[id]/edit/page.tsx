import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ChecklistForm from '../../ChecklistForm'
import { cleanLines, type Checklist } from '@/lib/checklists'

export default async function EditChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data }, { data: cats }, { data: role }] = await Promise.all([
    supabase.from('checklists').select('id, title, category, description, items, created_by_name, updated_by_name, created_at, updated_at').eq('id', id).maybeSingle(),
    supabase.from('checklists').select('category'),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])
  if (!data) notFound()
  const checklist = { ...(data as Checklist), items: cleanLines((data as Checklist).items) }
  const categories = Array.from(new Set(((cats as { category: string | null }[] | null) ?? []).map((c) => c.category?.trim()).filter(Boolean) as string[])).sort()

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto' }}>
      <Link href={`/maintenance/checklists/${id}`} style={{ fontSize: 14 }}>← Back to the checklist</Link>
      <h1 style={{ fontSize: '2rem', margin: '8px 0 20px' }}>Edit checklist</h1>
      {role?.can_close_maf ? (
        <ChecklistForm checklist={checklist} categories={categories} />
      ) : (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 24, color: 'var(--muted)' }}>Only Nick, Rhiannon, or Jon can edit checklists.</div>
      )}
    </div>
  )
}
