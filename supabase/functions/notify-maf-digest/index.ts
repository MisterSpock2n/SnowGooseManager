// Snow Goose App 2.1.1: once-a-day email to each person with maf_digest on (Nick and Rhiannon)
// listing MAFs that were created and assigned to them since their last digest.
// Nothing is sent to a person who has no new MAFs.
// Called by pg_cron (x-cron-secret header) or by a signed-in manager. Body { "dry_run": true } previews without sending.
import { corsHeaders } from 'npm:@supabase/supabase-js@^2/cors'
import { createClient } from 'npm:@supabase/supabase-js@2'

const APP_URL = 'https://snowgoose.warpninedesigns.com'
const FROM = 'Snow Goose Maintenance <maintenance@notifications.warpninedesigns.com>'
const FIRST_RUN_HOURS = 24 // look back this far the first time someone gets a digest
const MAX_LOOKBACK_DAYS = 14

const PRIORITY: Record<number, { label: string; bg: string; fg: string }> = {
  1: { label: 'P1 Emergency / Safety', bg: '#D32F2F', fg: '#FFFFFF' },
  2: { label: 'P2 Urgent', bg: '#F57C00', fg: '#FFFFFF' },
  3: { label: 'P3 Important', bg: '#FFB300', fg: '#1F1F1F' },
  4: { label: 'P4 Routine', bg: '#FDD835', fg: '#1F1F1F' },
  5: { label: 'P5 Low / Cosmetic', bg: '#C0CA33', fg: '#1F1F1F' },
}

type Maf = {
  id: string
  maf_number: string
  description: string
  priority: number
  initiated_by_name: string | null
  created_at: string
  due_date: string | null
  room_out_of_service: boolean
  location_detail: string | null
  maintenance_locations: { name: string } | { name: string }[] | null
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

function esc(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function one<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v
}

function place(m: Maf) {
  const loc = one(m.maintenance_locations)?.name ?? ''
  return [loc, m.location_detail].filter(Boolean).join(' · ')
}

function when(iso: string) {
  return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function day(d: string) {
  const [y, mo, da] = d.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, da)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: 'Supabase configuration is incomplete.' }, 500)
  const admin = createClient(supabaseUrl, serviceKey)

  let body: { dry_run?: boolean } = {}
  try {
    body = await request.json()
  } catch {
    // no body
  }
  const dryRun = body.dry_run === true

  let trigger: 'schedule' | 'manual'
  const cronSecret = request.headers.get('x-cron-secret')
  if (cronSecret) {
    const { data: expected } = await admin.rpc('maf_digest_cron_secret')
    if (!expected || cronSecret !== expected) return json({ error: 'Unauthorized' }, 401)
    trigger = 'schedule'
  } else {
    const authHeader = request.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: userData, error: userError } = await userClient.auth.getUser(authHeader.replace('Bearer ', ''))
    if (userError || !userData.user) return json({ error: 'Unauthorized' }, 401)
    const { data: isManager } = await userClient.rpc('can_close_maf')
    if (!isManager) return json({ error: 'Only Nick, Rhiannon or Jon can send the MAF digest.' }, 403)
    trigger = 'manual'
  }

  const { data: people, error: peopleError } = await admin.from('staff_roles').select('email, display_name').eq('maf_digest', true)
  if (peopleError) return json({ error: `Could not load recipients: ${peopleError.message}` }, 500)
  const { data: assignees } = await admin.from('maintenance_assignees').select('id, email').eq('kind', 'staff')

  const results: Record<string, unknown>[] = []
  for (const person of (people ?? []) as { email: string; display_name: string }[]) {
    const mine = ((assignees ?? []) as { id: string; email: string | null }[]).filter((a) => a.email && a.email.toLowerCase() === person.email.toLowerCase()).map((a) => a.id)
    if (!mine.length) {
      results.push({ to: person.email, sent: false, reason: 'No assignee is linked to this email.' })
      continue
    }

    const { data: last } = await admin.from('maf_digest_log').select('sent_at').ilike('recipient', person.email).order('sent_at', { ascending: false }).limit(1).maybeSingle()
    const floor = Date.now() - MAX_LOOKBACK_DAYS * 86_400_000
    const sinceMs = last?.sent_at ? Math.max(new Date(last.sent_at).getTime(), floor) : Date.now() - FIRST_RUN_HOURS * 3_600_000
    const since = new Date(sinceMs).toISOString()

    const { data: rows, error: mafError } = await admin
      .from('maintenance_actions')
      .select('id, maf_number, description, priority, initiated_by_name, created_at, due_date, room_out_of_service, location_detail, maintenance_locations(name)')
      .in('assigned_to', mine)
      .gt('created_at', since)
      .not('status', 'in', '(completed,cancelled)')
      .order('priority')
      .order('created_at')
    if (mafError) {
      results.push({ to: person.email, sent: false, error: mafError.message })
      continue
    }
    const mafs = (rows ?? []) as Maf[]
    if (!mafs.length) {
      results.push({ to: person.email, sent: false, reason: 'No new MAFs.' })
      continue
    }

    const n = mafs.length
    const urgent = mafs.filter((m) => m.priority <= 2).length
    const subject = `Snow Goose: ${n} new MAF${n === 1 ? '' : 's'} assigned to you${urgent ? ` (${urgent} urgent)` : ''}`

    if (dryRun) {
      results.push({ to: person.email, sent: false, dry_run: true, since, subject, mafs: mafs.map((m) => m.maf_number) })
      continue
    }
    if (!resendApiKey) return json({ error: 'Email service configuration is incomplete.' }, 500)

    const rowsHtml = mafs
      .map((m) => {
        const p = PRIORITY[m.priority] ?? PRIORITY[4]
        const badge = `<span style="background:${p.bg};color:${p.fg};font-weight:bold;font-size:12px;padding:1px 6px;border-radius:999px;white-space:nowrap">${esc(p.label)}</span>`
        const extra = [
          place(m),
          m.due_date ? `Due ${esc(day(m.due_date))}` : '',
          m.room_out_of_service ? '<strong style="color:#991b1b">Room out of service</strong>' : '',
          `From ${esc(m.initiated_by_name ?? 'someone')}, ${esc(when(m.created_at))}`,
        ]
          .filter(Boolean)
          .join(' · ')
        return `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb">
          ${badge} <a href="${APP_URL}/maintenance/${m.id}" style="font-weight:bold;color:#111827">${esc(m.maf_number)}</a> ${esc(m.description)}
          <div style="color:#6b7280;font-size:12px;margin-top:2px">${extra}</div>
        </td></tr>`
      })
      .join('')

    const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;color:#111827">
      <p>Hi ${esc(person.display_name)}, <strong>${n} new MAF${n === 1 ? ' was' : 's were'}</strong> assigned to you since the last update.</p>
      <table style="border-collapse:collapse;font-size:14px;width:100%">${rowsHtml}</table>
      <p style="margin:22px 0">
        <a href="${APP_URL}/maintenance" style="background:#0f172a;color:#ffffff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">Open MAFs</a>
      </p>
      <p style="color:#6b7280;font-size:13px">Sent once a day by the Snow Goose operations app, only when something new is assigned to you.${trigger === 'manual' ? ' (sent on request)' : ''}</p>
    </div>`

    const text = [
      `Hi ${person.display_name}, ${n} new MAF(s) were assigned to you since the last update.`,
      '',
      ...mafs.map((m) => `- ${m.maf_number} ${PRIORITY[m.priority]?.label ?? ''}: ${m.description}${place(m) ? ` (${place(m)})` : ''}${m.due_date ? `, due ${day(m.due_date)}` : ''}`),
      '',
      `Open MAFs: ${APP_URL}/maintenance`,
    ].join('\n')

    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [person.email], subject, html, text }),
    })
    let resendData: { id?: string; message?: string; name?: string } = {}
    try {
      resendData = await resendResponse.json()
    } catch {
      // ignore
    }
    if (!resendResponse.ok) {
      results.push({ to: person.email, sent: false, error: resendData.message || resendData.name || `HTTP ${resendResponse.status}` })
      continue
    }
    await admin.from('maf_digest_log').insert({ recipient: person.email, maf_ids: mafs.map((m) => m.id), email_id: resendData.id ?? null, trigger })
    results.push({ to: person.email, sent: true, count: n, emailId: resendData.id })
  }

  return json({ success: true, results })
})
