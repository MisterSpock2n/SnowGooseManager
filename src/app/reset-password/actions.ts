'use server'

import { cookies } from 'next/headers'
import { RESET_PASS_COOKIE, RESET_PASS_PATH } from '@/lib/auth/reset-pass'

// Called after the new password is saved, so the reset form can't be reopened without a new link
export async function finishPasswordReset() {
  const store = await cookies()
  store.set(RESET_PASS_COOKIE, '', { path: RESET_PASS_PATH, maxAge: 0 })
}
