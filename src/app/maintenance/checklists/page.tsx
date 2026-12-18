import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import MaintenanceNav from '@/components/maintenance/MaintenanceNav'
import { cleanLines, formatUpdated, itemCount, type Checklist } from '@/lib/checklists'

export default async function ChecklistsPage({ searchParams }: { searchParams: Promise<{ deleted?: string; q?: string }> }) {
  const params = await searchParams
  const supabase = await createClient()
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
  if (claimsError || !claimsData?.claims) redirect('/login')
  const email = String(claimsData.claims.email ?? '')

  const [{ data, error }, { data: role }] = await Promise.all([
    supabase.from('checklists').select('id, title, category, description, items, created_by_name, updated_by_name, created_at, updated_at').order('title'),
    supabase.from('staff_roles').select('can_close_maf').ilike('email', email).maybeSingle(),
  ])
  const canEdit = Boolean(role?.can_close_maf)
  const q = (params.q ?? '').trim().toLowerCase()
  const all = ((data as Checklist[] | null) ?? []).map((c) => ({ ...c, items: cleanLines(c.items) }))
  const lists = q
    ? all.filter((c) => [c.title, c.category ?? '', c.description ?? '', ...c.items.map((l) => l.text)].join(' ').toLowerCase().includes(q))
    : all

  const groups = new Map<string, Checklist[]>()
  for (const c of lists) {
    const key = c.category?.trim() || 'Other'
    groups.set(key, [...(groups.get(key) ?? []), c])
  }
  const groupNames = Array.from(groups.keys()).sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)))

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto' }}>
      <h1 style={{ fontSize: '2rem', marginBottom: 8 }}>Checklists</h1>
      <p style={{ marginTop: 0, marginBottom: 20, color: 'var(--muted)' }}>
        Printable checklists for the inn. Each one prints on letter paper with the Snow Goose logo at the top.
      </p>

      <MaintenanceNav active="checklists" />

      {params.deleted ? (
        <div style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok-line)', color: 'var(--ok)', padding: '12px 16px', borderRadius: 10, marginBottom: 16 }}>
          The checklist was deleted.
        </div>
      ) : null}
      {error ? (
        <div style={{ background: 'var(--bad-bg)', border: '1px solid var(--bad-line)', color: 'var(--bad)', padding: '12px 16px', borderRadius: 10, marginBottom: 16 }}>
          Could not load checklists: {error.message}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20, alignItems: 'center' }}>
        <form action="/maintenance/checklists" style={{ display: 'flex', gap: 8, flex: '1 1 260px', maxWidth: 420 }}>
          <input name="q" defaultValue={params.q ?? ''} placeholder="Search checklists" aria-label="Search checklists" style={{ flex: 1 }} />
          <button type="submit" style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--text)', fontWeight: 600 }}>Search</button>
        </form>
        {canEdit ? (
          <Link href="/maintenance/checklists/new" style={{ marginLeft: 'auto', padding: '10px 16px', borderRadius: 8, background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, textDecoration: 'none' }}>
            + New checklist
          </Link>
        ) : null}
      </div>

      {lists.length === 0 ? (
        <div style={{ background: 'var(--panel)', borderRadius: 12, padding: 24, color: 'var(--muted)' }}>
          {q ? (
            <>No checklists match “{params.q}”. <Link href="/maintenance/checklists">Show all</Link></>
          ) : canEdit ? (
            'No checklists yet. Press “+ New checklist” to make the first one.'
          ) : (
            'No checklists yet.'
          )}
        </div>
      ) : (
        groupNames.map((g) => (
          <section key={g} style={{ marginBottom: 24 }}>
            <h3 style={{ color: 'var(--c)' }}>{g}</h3>
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
              {groups.get(g)!.map((c) => (
                <div key={c.id} style={{ background: 'var(--panel)', borderRadius: 12, padding: 16, display: 'grid', gap: 6, alignContent: 'start' }}>
                  <Link href={`/maintenance/checklists/${c.id}`} style={{ fontWeight: 700, fontSize: 17, color: 'var(--text)', textDecoration: 'none' }}>
                    {c.title}
                  </Link>
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                    {itemCount(c.items)} item{itemCount(c.items) === 1 ? '' : 's'} · Updated {formatUpdated(c.updated_at)}
                    {c.updated_by_name ? ` by ${c.updated_by_name}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 14, marginTop: 4 }}>
                    <Link href={`/maintenance/checklists/${c.id}`}>Open</Link>
                    <Link href={`/maintenance/checklists/${c.id}?print=1`}>Print</Link>
                    {canEdit ? <Link href={`/maintenance/checklists/${c.id}/edit`}>Edit</Link> : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}
