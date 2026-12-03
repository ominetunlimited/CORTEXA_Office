// Edge Function: send-invitation
// Records a staff invitation (as the calling administrator, so database permissions apply),
// issues a single-use link token (only its SHA-256 hash is stored), and emails the link
// through Mailgun. If Mailgun is not configured the invitation is still recorded and the
// response says plainly that no email was sent.
//
// Secrets (Supabase > Edge Functions > Secrets, never in the repository):
//   MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_FROM, MAILGUN_REGION (eu | us), SITE_URL
// Provided automatically: SUPABASE_URL, SUPABASE_ANON_KEY
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function mapDbError(message: string): { status: number; error: string } {
  const m = message.toLowerCase();
  if (m.includes('not allowed')) return { status: 403, error: 'You do not have permission to invite staff.' };
  if (m.includes('more authority')) return { status: 403, error: 'You cannot assign a role with more authority than your own.' };
  if (m.includes('already a member')) return { status: 409, error: 'This person is already a member of the organisation.' };
  if (m.includes('invitations_one_pending') || m.includes('duplicate key')) return { status: 409, error: 'This person already has a pending invitation. Use resend instead.' };
  if (m.includes('seat limit')) return { status: 402, error: 'Your plan has no free staff seats left. Remove a pending invitation or upgrade the plan to add more people.' };
  if (m.includes('unknown role')) return { status: 400, error: 'Unknown role.' };
  return { status: 400, error: 'The invitation could not be recorded.' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in again to continue.' }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Invalid request.' }, 400); }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: who, error: whoErr } = await sb.auth.getUser();
  if (whoErr || !who.user) return json({ error: 'Sign in again to continue.' }, 401);

  let invitationId = typeof body.invitation_id === 'string' ? body.invitation_id : '';
  let email = '';
  let orgId = '';

  if (invitationId) {
    // Resend: administrator only (RLS limits this read to the organisation's administrators).
    const { data, error } = await sb.from('invitations').select('id,org_id,email,status').eq('id', invitationId).maybeSingle();
    if (error || !data) return json({ error: 'Invitation not found.' }, 404);
    if (data.status !== 'pending') return json({ error: 'This invitation is no longer pending.' }, 409);
    email = data.email; orgId = data.org_id;
  } else {
    orgId = String(body.org ?? '');
    email = String(body.email ?? '').trim().toLowerCase();
    const roleKey = String(body.role_key ?? '');
    if (!orgId || !roleKey || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Enter a valid email address and role.' }, 400);
    const { data, error } = await sb.rpc('invite_staff', {
      p_org: orgId, p_email: email, p_role_key: roleKey,
      p_department: body.department ?? null, p_title: body.title ?? null,
    });
    if (error) { const m = mapDbError(error.message); return json({ error: m.error }, m.status); }
    invitationId = String(data);
  }

  // Single-use token: only the hash is stored; the raw value exists only in the email.
  const token = newToken();
  const { error: tokErr } = await sb.rpc('set_invitation_token', { p_invitation: invitationId, p_token_hash: await sha256Hex(token) });
  if (tokErr) { const m = mapDbError(tokErr.message); return json({ error: m.error }, m.status); }

  const key = Deno.env.get('MAILGUN_API_KEY');
  const domain = Deno.env.get('MAILGUN_DOMAIN');
  const from = Deno.env.get('MAILGUN_FROM');
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '');
  if (!key || !domain || !from || !site) {
    await sb.rpc('record_invitation_email', { p_invitation: invitationId, p_sent: false, p_error: 'email delivery not configured' });
    return json({ invitation_id: invitationId, emailed: false, reason: 'email_not_configured' });
  }

  const { data: org } = await sb.from('organisations').select('name').eq('id', orgId).maybeSingle();
  const { data: me } = await sb.from('profiles').select('full_name').eq('id', who.user.id).maybeSingle();
  const orgName = org?.name ?? 'an organisation';
  const inviter = me?.full_name || 'An administrator';
  const link = `${site}/join?t=${token}`;

  const text =
`${inviter} has invited you to join ${orgName} on CORTEXA Office.

Open this link, create your account with this email address (${email}) and verify it:
${link}

The link works for 14 days and only for this email address. If you were not expecting this, ignore this message.

CORTEXA Office. Your office never closes. Work never stops.`;
  const html =
`<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;color:#191936">
<h2 style="margin:0 0 12px">You have been invited to ${esc(orgName)}</h2>
<p>${esc(inviter)} invited you to join <strong>${esc(orgName)}</strong> on CORTEXA Office.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#0B8CD0;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Join the workspace</a></p>
<p style="font-size:13px;color:#66677A">Create your account with <strong>${esc(email)}</strong> and verify it. The link works for 14 days and only for this address. If you were not expecting this, ignore this message.</p>
<p style="font-size:12px;color:#66677A">CORTEXA Office. Your office never closes. Work never stops.</p></div>`;

  const host = (Deno.env.get('MAILGUN_REGION') ?? 'eu').toLowerCase() === 'us' ? 'api.mailgun.net' : 'api.eu.mailgun.net';
  const form = new URLSearchParams({ from, to: email, subject: `You have been invited to ${orgName} on CORTEXA Office`, text, html });
  try {
    const r = await fetch(`https://${host}/v3/${domain}/messages`, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`api:${key}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    if (!r.ok) {
      await sb.rpc('record_invitation_email', { p_invitation: invitationId, p_sent: false, p_error: `mail provider returned ${r.status}` });
      return json({ invitation_id: invitationId, emailed: false, reason: 'provider_error' });
    }
  } catch {
    await sb.rpc('record_invitation_email', { p_invitation: invitationId, p_sent: false, p_error: 'mail provider unreachable' });
    return json({ invitation_id: invitationId, emailed: false, reason: 'provider_unreachable' });
  }
  await sb.rpc('record_invitation_email', { p_invitation: invitationId, p_sent: true });
  return json({ invitation_id: invitationId, emailed: true });
});
