import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ChecklistForm from '../ChecklistForm'
import { cleanLines, type Checklist } from '@/lib/checklists'

export default async function NewChecklistPage({ searchParams }: { searchParams: Promise<{ copy?: string }> }) {
  const params = await searchParams
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data: cats }, { data: role }, copy] = await Promise.all([
    supabase.from('checklists').select('category'),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
    params.copy
      ? supabase.from('checklists').select('id, title, category, description, items, created_by_name, updated_by_name, created_at, updated_at').eq('id', params.copy).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const categories = Array.from(new Set(((cats as { category: string | null }[] | null) ?? []).map((c) => c.category?.trim()).filter(Boolean) as string[])).sort()
  const copyFrom = copy.data ? ({ ...(copy.data as Checklist), items: cleanLines((copy.data as Checklist).items) } as Checklist) : undefined

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto' }}>
      <Link href="/maintenance/checklists" style={{ fontSize: 14 }}>← Back to checklists</Link>
      <h1 style={{ fontSize: '2rem', margin: '8px 0' }}>{copyFrom ? 'Copy checklist' : 'New checklist'}</h1>
      <p style={{ marginTop: 0, marginBottom: 20, color: 'var(--muted)' }}>
        {copyFrom ? `Starting from “${copyFrom.title}”. Change anything, then save as a new checklist.` : 'Add the items to check off. Press Enter in an item to add the next one.'}
      </p>
      {role?.can_close_maf ? (
        <ChecklistForm categories={categories} copyFrom={copyFrom} />
      ) : (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 24, color: 'var(--muted)' }}>Only Nick, Rhiannon, or Jon can create checklists.</div>
      )}
    </div>
  )
}
