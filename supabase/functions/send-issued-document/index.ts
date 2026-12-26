// Edge Function: send-issued-document
// Emails an issued PDF to a client. The caller's own JWT is used for every database call, so the database decides whether
// this person may email this document (authorise_issued_email), counts the sends and audits the result.
// The PDF is made in the browser; this function checks it is a PDF within the size cap and relays it. Nothing is stored.
// Secrets: the same Mailgun or SMTP secrets as send-invitation. Provided automatically: SUPABASE_URL, SUPABASE_ANON_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { resolveMailer } from '../_shared/mailer.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const MAX_BYTES = 5 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ ok: false, error: 'Sign in again to continue.' }, 401);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: 'Invalid request.' }, 400); }

  const id = String(b.issuedId ?? ''), to = String(b.to ?? '').trim(), pdf = String(b.pdfBase64 ?? '');
  const subject = String(b.subject ?? '').replace(/[\r\n]+/g, ' ').slice(0, 200), message = String(b.message ?? '').slice(0, 1000);
  const filename = String(b.filename ?? 'document.pdf').replace(/[^\p{L}\p{N} ._-]+/gu, '-').slice(0, 120) || 'document.pdf';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: 'Invalid document.' }, 400);
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to) || to.length > 254) return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  if (!/^[A-Za-z0-9+/=]+$/.test(pdf) || pdf.length * 0.75 > MAX_BYTES) return json({ ok: false, error: 'The PDF is missing or larger than 5 MB.' }, 413);
  if (!atob(pdf.slice(0, 16)).startsWith('%PDF')) return json({ ok: false, error: 'The attachment is not a PDF.' }, 400);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: who, error: whoErr } = await sb.auth.getUser();
  if (whoErr || !who.user) return json({ ok: false, error: 'Sign in again to continue.' }, 401);

  const { data: ok, error } = await sb.rpc('authorise_issued_email', { p_id: id });
  if (error) {
    const m = error.message.toLowerCase();
    if (m.includes('too many')) return json({ ok: false, error: 'Too many emails in the last hour. Try again later.' }, 429);
    if (m.includes('void')) return json({ ok: false, error: 'A void document cannot be emailed.' }, 409);
    if (m.includes('clinical')) return json({ ok: false, error: 'Clinical documents are not emailed from CORTEXA.' }, 403);
    return json({ ok: false, error: 'You do not have permission to email this document.' }, 403);
  }
  const doc = (ok as { number: string; org_name: string }[])[0];
  const mailer = resolveMailer((n) => Deno.env.get(n), fetch, () => import('../_shared/smtp.ts'));
  if (!mailer) return json({ ok: false, error: 'Email sending is not set up for this workspace yet. Ask your administrator to connect Mailgun or SMTP, or download the PDF and send it yourself.' }, 503);

  const org = doc.org_name ?? 'your organisation';
  const text = `${message ? message + '\n\n' : ''}Please find attached ${doc.number} from ${org}.\n\nThis email was sent through CORTEXA Office on behalf of ${org}.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#191936">${message ? `<p>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}<p>Please find attached <b>${esc(doc.number)}</b> from ${esc(org)}.</p><p style="color:#66677A;font-size:12px">Sent through CORTEXA Office on behalf of ${esc(org)}.</p></div>`;
  const r = await mailer.send(to, { subject: subject || `${doc.number} from ${org}`, text, html, attachments: [{ filename, contentType: 'application/pdf', base64: pdf }] });
  if (!r.ok) return json({ ok: false, error: r.permanent ? 'The mail provider refused this address or message.' : 'The email could not be sent right now. Try again shortly.' }, 502);
  await sb.rpc('record_issued_email', { p_id: id, p_to: to });
  return json({ ok: true });
});
