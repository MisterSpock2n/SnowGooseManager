'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'
import ChecklistSheet from '@/components/checklists/ChecklistSheet'
import { CHECKLIST_TEMPLATES, itemCount, lineId, parseBulk, type Checklist, type ChecklistLine } from '@/lib/checklists'

const fieldStyle = { display: 'grid', gap: 6, minWidth: 0 } as const
const inputStyle = { padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line)', fontSize: 15, background: 'var(--panel)', width: '100%' } as const
const labelStyle = { fontWeight: 600, fontSize: 14 } as const
const hintStyle = { fontSize: 13, color: 'var(--muted)' } as const
const chipStyle = { padding: '6px 12px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--panel-2)', fontSize: 13, cursor: 'pointer', color: 'var(--text)' } as const
const iconBtn = { minWidth: 34, height: 34, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--text)', fontSize: 14, padding: '0 8px' } as const

export default function ChecklistForm({ checklist, categories, copyFrom }: { checklist?: Checklist; categories: string[]; copyFrom?: Checklist }) {
  const router = useRouter()
  const editing = Boolean(checklist)
  const start = checklist ?? copyFrom

  const [title, setTitle] = useState(checklist?.title ?? (copyFrom ? `${copyFrom.title} (copy)` : ''))
  const [category, setCategory] = useState(start?.category ?? '')
  const [description, setDescription] = useState(start?.description ?? '')
  const [lines, setLines] = useState<ChecklistLine[]>(start?.items.map((l) => ({ ...l, id: copyFrom ? lineId() : l.id })) ?? [{ id: lineId(), kind: 'item', text: '' }])
  const [bulk, setBulk] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  function update(id: string, patch: Partial<ChecklistLine>) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }
  function move(i: number, dir: -1 | 1) {
    setLines((ls) => {
      const j = i + dir
      if (j < 0 || j >= ls.length) return ls
      const next = [...ls]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }
  function remove(id: string) {
    setLines((ls) => ls.filter((l) => l.id !== id))
  }
  function add(kind: ChecklistLine['kind'], after?: number) {
    const line = { id: lineId(), kind, text: '' }
    setLines((ls) => {
      if (after === undefined) return [...ls, line]
      const next = [...ls]
      next.splice(after + 1, 0, line)
      return next
    })
    setTimeout(() => document.getElementById(`line-${line.id}`)?.focus(), 0)
  }
  function addBulk() {
    const parsed = parseBulk(bulk)
    if (!parsed.length) return
    setLines((ls) => [...ls.filter((l) => l.text.trim()), ...parsed])
    setBulk('')
    setShowBulk(false)
  }
  function applyTemplate(t: (typeof CHECKLIST_TEMPLATES)[number]) {
    setTitle(t.title)
    setCategory(t.category)
    setDescription(t.description)
    setLines(parseBulk(t.lines))
  }

  const cleaned = lines.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setMessage('')
    if (!title.trim()) return setMessage('Please give the checklist a name.')
    if (itemCount(cleaned) === 0) return setMessage('Add at least one item to check off.')
    setSaving(true)
    const fields = {
      title: title.trim(),
      category: category.trim() || null,
      description: description.trim() || null,
      items: cleaned,
    }
    const supabase = createClient()
    let id = checklist?.id
    if (editing && id) {
      const { error } = await supabase.from('checklists').update(fields).eq('id', id)
      if (error) {
        setSaving(false)
        return setMessage(`Could not save: ${error.message}`)
      }
    } else {
      const { data, error } = await supabase.from('checklists').insert(fields).select('id').single()
      if (error || !data) {
        setSaving(false)
        return setMessage(`Could not save: ${error?.message ?? 'unknown error'}`)
      }
      id = data.id as string
    }
    router.push(`/maintenance/checklists/${id}?saved=1`)
    router.refresh()
  }

  return (
    <div className="cl-edit">
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 18, background: 'var(--panel)', borderRadius: 12, padding: 24, minWidth: 0 }}>
        {!editing && !copyFrom ? (
          <div style={fieldStyle}>
            <span style={labelStyle}>Start from an example (optional)</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {CHECKLIST_TEMPLATES.map((t) => (
                <button key={t.title} type="button" onClick={() => applyTemplate(t)} style={chipStyle}>
                  {t.title}
                </button>
              ))}
            </div>
            <span style={hintStyle}>Fills in the form. Everything can be changed.</span>
          </div>
        ) : null}

        <div style={fieldStyle}>
          <label htmlFor="title" style={labelStyle}>Checklist name</label>
          <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Guest room turnover" style={inputStyle} required />
        </div>

        <div style={fieldStyle}>
          <label htmlFor="category" style={labelStyle}>Group (optional)</label>
          <input id="category" list="checklist-categories" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="e.g. Housekeeping" style={inputStyle} />
          <datalist id="checklist-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <span style={hintStyle}>Checklists are grouped by this on the list page.</span>
        </div>

        <div style={fieldStyle}>
          <label htmlFor="description" style={labelStyle}>Instructions (optional)</label>
          <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={2} placeholder="Printed under the title." style={inputStyle} />
        </div>

        <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 14, margin: 0, display: 'grid', gap: 8, minWidth: 0 }}>
          <legend style={{ ...labelStyle, padding: '0 6px' }}>Items</legend>
          <span style={hintStyle}>Section headings print in bold with no checkbox.</span>
          {lines.map((l, i) => (
            <div key={l.id} style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
              <button
                type="button"
                onClick={() => update(l.id, { kind: l.kind === 'item' ? 'heading' : 'item' })}
                title={l.kind === 'item' ? 'Make this a section heading' : 'Make this a checkbox item'}
                aria-label={l.kind === 'item' ? 'Checkbox item. Switch to heading' : 'Heading. Switch to checkbox item'}
                style={{ ...iconBtn, fontWeight: 700, width: 78, flex: '0 0 auto', background: l.kind === 'heading' ? 'var(--panel-2)' : 'var(--panel)' }}
              >
                {l.kind === 'item' ? '☐ Item' : 'Heading'}
              </button>
              <input
                id={`line-${l.id}`}
                value={l.text}
                onChange={(e) => update(l.id, { text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    add('item', i)
                  }
                }}
                maxLength={300}
                placeholder={l.kind === 'heading' ? 'Section name' : 'What to check'}
                aria-label={`Line ${i + 1}`}
                style={{ ...inputStyle, flex: 1, fontWeight: l.kind === 'heading' ? 700 : 400 }}
              />
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" style={iconBtn}>↑</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === lines.length - 1} aria-label="Move down" style={iconBtn}>↓</button>
              <button type="button" onClick={() => remove(l.id)} aria-label="Remove line" style={{ ...iconBtn, color: 'var(--bad)' }}>✕</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <button type="button" onClick={() => add('item')} style={chipStyle}>+ Item</button>
            <button type="button" onClick={() => add('heading')} style={chipStyle}>+ Section heading</button>
            <button type="button" onClick={() => setShowBulk((v) => !v)} style={chipStyle}>{showBulk ? 'Hide paste box' : 'Paste a list'}</button>
          </div>
          {showBulk ? (
            <div style={{ display: 'grid', gap: 6 }}>
              <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={6} placeholder={'One item per line.\n# Bathroom   (a line starting with # is a heading)\nReplace towels'} style={inputStyle} />
              <div>
                <button type="button" onClick={addBulk} style={{ ...chipStyle, background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' }}>Add these lines</button>
              </div>
            </div>
          ) : null}
        </fieldset>

        {message ? (
          <div role="alert" style={{ background: 'var(--bad-bg)', border: '1px solid var(--bad-line)', color: 'var(--bad)', padding: '10px 14px', borderRadius: 8 }}>{message}</div>
        ) : null}

        <div>
          <button type="submit" disabled={saving} style={{ padding: '12px 22px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, fontSize: 15, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create checklist'}
          </button>
        </div>
      </form>

      <section aria-label="Print preview" className="cl-preview">
        <div style={{ ...labelStyle, marginBottom: 8, color: 'var(--muted)' }}>Print preview</div>
        <ChecklistSheet title={title} category={category} description={description} items={cleaned} />
      </section>
    </div>
  )
}
