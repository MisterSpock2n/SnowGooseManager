'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'

const btn = { padding: '10px 16px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--text)', fontWeight: 600, cursor: 'pointer' } as const

export default function ScheduleManage({ id, active }: { id: string; active: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function setActive(next: boolean) {
    setBusy(true)
    setMessage('')
    const { error } = await createClient().from('maintenance_schedules').update({ active: next }).eq('id', id)
    setBusy(false)
    if (error) return setMessage(`Could not update: ${error.message}`)
    router.refresh()
  }

  async function remove() {
    if (!confirm('Delete this schedule? MAFs it already opened stay in the system.')) return
    setBusy(true)
    const { error } = await createClient().from('maintenance_schedules').delete().eq('id', id)
    if (error) {
      setBusy(false)
      return setMessage(`Could not delete: ${error.message}`)
    }
    router.push('/maintenance/preventive?deleted=1')
    router.refresh()
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" disabled={busy} onClick={() => setActive(!active)} style={btn}>
          {active ? 'Pause' : 'Resume'}
        </button>
        <button type="button" disabled={busy} onClick={remove} style={{ ...btn, color: 'var(--bad)' }}>
          Delete
        </button>
      </div>
      {message ? <span role="alert" style={{ fontSize: 13, color: 'var(--bad)' }}>{message}</span> : null}
    </div>
  )
}
