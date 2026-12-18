'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'

const btn = { padding: '10px 16px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--text)', fontWeight: 600, cursor: 'pointer', textDecoration: 'none', fontSize: 15 } as const

export default function ChecklistActions({ id, canEdit, autoPrint }: { id: string; canEdit: boolean; autoPrint: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!autoPrint) return
    // Wait for the logo before opening the print dialog
    const img = document.querySelector<HTMLImageElement>('.cl-logo')
    const go = () => {
      window.print()
      router.replace(`/maintenance/checklists/${id}`, { scroll: false })
    }
    if (!img || img.complete) {
      const t = setTimeout(go, 150)
      return () => clearTimeout(t)
    }
    img.addEventListener('load', go, { once: true })
    return () => img.removeEventListener('load', go)
  }, [autoPrint, id, router])

  async function remove() {
    if (!confirm('Delete this checklist? This cannot be undone.')) return
    setBusy(true)
    setMessage('')
    const { error } = await createClient().from('checklists').delete().eq('id', id)
    if (error) {
      setBusy(false)
      return setMessage(`Could not delete: ${error.message}`)
    }
    router.push('/maintenance/checklists?deleted=1')
    router.refresh()
  }

  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => window.print()} style={{ ...btn, background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' }}>
          Print
        </button>
        {canEdit ? (
          <>
            <Link href={`/maintenance/checklists/${id}/edit`} style={btn}>Edit</Link>
            <Link href={`/maintenance/checklists/new?copy=${id}`} style={btn}>Duplicate</Link>
            <button type="button" disabled={busy} onClick={remove} style={{ ...btn, color: 'var(--bad)' }}>Delete</button>
          </>
        ) : null}
      </div>
      {message ? <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{message}</div> : null}
    </div>
  )
}
