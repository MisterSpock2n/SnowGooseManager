'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'

type Result = { created: number; skipped: number; maf_numbers: string[] }

export default function RunScheduleButton({ scheduleId, label }: { scheduleId?: string; label: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function run() {
    if (scheduleId && !confirm('Open MAFs for this schedule now, even though it may not be due yet? The next due date moves forward one round.')) return
    setBusy(true)
    setMessage('')
    const supabase = createClient()
    const { data, error } = await supabase.rpc('generate_preventive_mafs', scheduleId ? { p_schedule: scheduleId } : {})
    setBusy(false)
    if (error) {
      setMessage(`Could not run: ${error.message}`)
      return
    }
    const r = data as Result
    const parts = [r.created ? `Opened ${r.created} MAF${r.created === 1 ? '' : 's'} (${r.maf_numbers.join(', ')}).` : 'Nothing new to open.']
    if (r.skipped) parts.push(`Skipped ${r.skipped} location${r.skipped === 1 ? '' : 's'} that still had an open MAF from this task.`)
    setMessage(parts.join(' '))
    router.refresh()
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <button type="button" onClick={run} disabled={busy} style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid var(--accent)', background: 'var(--panel)', color: 'var(--accent)', fontWeight: 600, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
        {busy ? 'Working…' : label}
      </button>
      {message ? <span role="status" style={{ fontSize: 13, maxWidth: 360 }}>{message}</span> : null}
    </div>
  )
}
