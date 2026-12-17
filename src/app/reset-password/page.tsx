import Link from 'next/link'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AuthCard, { authButton } from '@/components/auth/AuthCard'
import { RESET_PASS_COOKIE } from '@/lib/auth/reset-pass'
import ResetPasswordForm from './ResetPasswordForm'

export default async function ResetPasswordPage() {
  const fromResetLink = (await cookies()).get(RESET_PASS_COOKIE)?.value === '1'
  const { data } = await (await createClient()).auth.getUser()
  const user = data.user

  // Signed in but not arriving from a reset or invite link (e.g. a saved bookmark): go to the app
  if (user && !fromResetLink) redirect('/')

  if (!user) {
    return (
      <AuthCard title="Link expired" intro="This reset link has expired or was already used.">
        <Link href="/forgot-password" style={{ ...authButton, display: 'inline-block', textDecoration: 'none', textAlign: 'center' }}>Send a new link</Link>
      </AuthCard>
    )
  }

  return <ResetPasswordForm email={user.email ?? ''} />
}
