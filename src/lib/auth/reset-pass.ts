// Marker set when someone arrives from a real password-reset or invite link.
// The reset page only shows its form while this marker is present, so a saved
// bookmark or reopened tab of /reset-password can't keep asking for a new password.
export const RESET_PASS_COOKIE = 'sg_reset_pass'
export const RESET_PASS_MAX_AGE = 60 * 60 // one hour, matching Supabase's reset link lifetime
export const RESET_PASS_PATH = '/reset-password'
