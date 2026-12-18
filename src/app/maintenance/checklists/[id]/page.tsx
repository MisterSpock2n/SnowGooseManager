import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ChecklistSheet from '@/components/checklists/ChecklistSheet'
import ChecklistActions from './ChecklistActions'
import { cleanLines, formatUpdated, itemCount, type Checklist } from '@/lib/checklists'

export default async function ChecklistPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; print?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data }, { data: role }] = await Promise.all([
    supabase.from('checklists').select('id, title, category, description, items, created_by_name, updated_by_name, created_at, updated_at').eq('id', id).maybeSingle(),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])
  if (!data) notFound()
  const c = { ...(data as Checklist), items: cleanLines((data as Checklist).items) }
  const n = itemCount(c.items)

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="no-print">
        <Link href="/maintenance/checklists" style={{ fontSize: 14 }}>← Back to checklists</Link>
        <h1 style={{ fontSize: '2rem', margin: '8px 0' }}>{c.title}</h1>
        <p style={{ marginTop: 0, marginBottom: 16, color: 'var(--muted)', fontSize: 14 }}>
          {c.category ? `${c.category} · ` : ''}
          {n} item{n === 1 ? '' : 's'} · Updated {formatUpdated(c.updated_at)}
          {c.updated_by_name ? ` by ${c.updated_by_name}` : ''}
          {c.created_by_name ? ` · Created by ${c.created_by_name}` : ''}
        </p>
        {sp.saved ? (
          <div style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok-line)', color: 'var(--ok)', padding: '10px 14px', borderRadius: 10, marginBottom: 16 }}>Checklist saved.</div>
        ) : null}
        <ChecklistActions id={c.id} canEdit={Boolean(role?.can_close_maf)} autoPrint={sp.print === '1'} />
      </div>
      <ChecklistSheet title={c.title} category={c.category} description={c.description} items={c.items} />
    </div>
  )
}
