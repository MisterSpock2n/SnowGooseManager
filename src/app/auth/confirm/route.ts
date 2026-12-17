import { NextRequest, NextResponse } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { RESET_PASS_COOKIE, RESET_PASS_MAX_AGE, RESET_PASS_PATH } from '@/lib/auth/reset-pass'

// Where the password-reset email link lands. Signs the person in for this one reset, then sends them on.
// Handles both link styles: ?code= (Supabase's default email) and ?token_hash=&type= (custom email template).
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const tokenHash = url.searchParams.get('token_hash')
  const type = url.searchParams.get('type') as EmailOtpType | null
  const nextParam = url.searchParams.get('next') ?? '/reset-password'
  const next = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/reset-password'

  const supabase = await createClient()
  let ok = false
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    ok = !error
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    ok = !error
  }

  if (!ok) {
    return NextResponse.redirect(new URL('/forgot-password?expired=1', url.origin))
  }
  const response = NextResponse.redirect(new URL(next, url.origin))
  if (next === RESET_PASS_PATH) {
    // Lets the reset page know this visit came from a real reset or invite link
    response.cookies.set(RESET_PASS_COOKIE, '1', {
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'lax',
      path: RESET_PASS_PATH,
      maxAge: RESET_PASS_MAX_AGE,
    })
  }
  return response
}
