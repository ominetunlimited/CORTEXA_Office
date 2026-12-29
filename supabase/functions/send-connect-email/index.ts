// Edge Function: send-connect-email
// Sends Connect invitations and notices from the database queue, using the same mail settings as the other
// functions (see _shared/mailer.ts). Called by the database scheduler when something is waiting; claiming is
// exclusive, so calling it again is harmless. With no mail provider configured nothing is claimed or lost.
// Optional secret: DISPATCH_SECRET, checked against the x-dispatch-secret header.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { resolveMailer } from '../_shared/mailer.ts';
import { buildConnectEmail, type ConnectMail } from '../_shared/connect-mail.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('DISPATCH_SECRET');
  if (secret && req.headers.get('x-dispatch-secret') !== secret) return json({ error: 'Not allowed' }, 401);

  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '');
  const mailer = site ? resolveMailer((n) => Deno.env.get(n), fetch, () => import('../_shared/smtp.ts')) : null;
  if (!mailer) return json({ claimed: 0, note: 'email is not configured' });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc('claim_connect_emails', { p_limit: 50 });
  if (error) return json({ error: 'could not read the queue' }, 500);
  const rows = (data ?? []) as ConnectMail[];
  const stats = { claimed: rows.length, sent: 0, retried: 0, failed: 0 };
  for (const r of rows) {
    if (!r.email) { await sb.rpc('complete_connect_email', { p_id: r.id, p_ok: false, p_error: 'no address', p_suppress: true }); continue; }
    const res = await mailer.send(r.email, buildConnectEmail(r, site));
    const { data: st } = await sb.rpc('complete_connect_email', { p_id: r.id, p_ok: res.ok, p_error: res.error ?? null, p_permanent: res.permanent ?? false });
    if (st === 'sent') stats.sent++; else if (st === 'pending') stats.retried++; else if (st === 'failed') stats.failed++;
  }
  return json(stats);
});
