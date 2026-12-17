'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase-browser'
import AuthCard, { authButton, authInput } from '@/components/auth/AuthCard'
import { finishPasswordReset } from './actions'

const MIN_LENGTH = 8
const HOME_DELAY_MS = 2500

export default function ResetPasswordForm({ email }: { email: string }) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  // Clear the reset-link marker, then go to the app, so this page can't be reopened without a new link
  const goToApp = useCallback(async () => {
    await finishPasswordReset()
    router.replace('/')
  }, [router])

  // After saving, show the confirmation briefly, then head to the app on its own
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(goToApp, HOME_DELAY_MS)
    return () => clearTimeout(timer)
  }, [done, goToApp])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`)
    if (password !== confirm) return setError("The two passwords don't match.")
    setLoading(true)
    const { error } = await createClient().auth.updateUser({ password })
    if (error) {
      setLoading(false)
      setError(/different from the old/i.test(error.message) ? 'Pick a password different from your old one.' : error.message)
      return
    }
    setLoading(false)
    setDone(true)
  }

  if (done) {
    return (
      <AuthCard title="Password updated" intro="Your new password is saved and you're signed in. Taking you to the app…">
        <button type="button" onClick={goToApp} style={{ ...authButton, width: '100%' }}>Go to the app</button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Set a new password" intro={email ? `Choose a new password for ${email}.` : 'Choose a new password.'}>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '16px' }}>
        <div style={{ display: 'grid', gap: '8px' }}>
          <label htmlFor="password">New password</label>
          <input id="password" type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus style={authInput} />
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>At least {MIN_LENGTH} characters.</span>
        </div>
        <div style={{ display: 'grid', gap: '8px' }}>
          <label htmlFor="confirm">Confirm new password</label>
          <input id="confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required style={authInput} />
        </div>
        <label style={{ fontSize: 14, display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
        </label>
        <button type="submit" disabled={loading} style={authButton}>
          {loading ? 'Saving…' : 'Save new password'}
        </button>
        {error ? <p style={{ color: 'var(--bad)', margin: 0 }}>{error}</p> : null}
      </form>
    </AuthCard>
  )
}
