// Edge Function: dispatch-notifications
// Works through the delivery queue: claims due email and web push deliveries from the database, sends them, and
// reports each outcome so the database can retry with back-off or flag a failure. Called once a minute by the
// database scheduler (see the migration), and safe to call at any time: claiming is exclusive and idempotent.
//
// Secrets (Supabase > Edge Functions > Secrets, never in the repository):
//   Email:     Mailgun (MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_FROM, MAILGUN_REGION) or SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM), plus SITE_URL
//   Web push:  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: or https: contact)
//   Android:   FCM_SERVICE_ACCOUNT_JSON (the whole Firebase service account key file, pasted as one secret)
//   Optional:  DISPATCH_SECRET. When set, callers must send it in the x-dispatch-secret header.
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// A channel that is not configured is simply not claimed, so nothing is lost or counted as failed.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { buildDigest, buildEmail, buildPush, type Delivery } from '../_shared/notify.ts';
import { resolveMailer } from '../_shared/mailer.ts';
import { fetchAccessToken, parseServiceAccount, sendFcm, type AccessToken, type FcmResult } from '../_shared/fcm.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('DISPATCH_SECRET');
  if (secret && req.headers.get('x-dispatch-secret') !== secret) return json({ error: 'Not allowed' }, 401);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/+$/, '');
  const mailer = site ? resolveMailer((n) => Deno.env.get(n), fetch, () => import('../_shared/smtp.ts')) : null;
  const vapid = Deno.env.get('VAPID_PUBLIC_KEY') && Deno.env.get('VAPID_PRIVATE_KEY') && Deno.env.get('VAPID_SUBJECT') && site
    ? { pub: Deno.env.get('VAPID_PUBLIC_KEY')!, priv: Deno.env.get('VAPID_PRIVATE_KEY')!, subject: Deno.env.get('VAPID_SUBJECT')! } : null;

  const fcm = site ? parseServiceAccount(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON')) : null;
  const channels = [...(mailer ? ['email'] : []), ...(vapid || fcm ? ['push'] : [])];
  if (!channels.length) return json({ claimed: 0, note: 'no channel is configured' });
  if (vapid) webpush.setVapidDetails(vapid.subject, vapid.pub, vapid.priv);

  const { data, error } = await sb.rpc('claim_deliveries', { p_limit: 100, p_channels: channels });
  if (error) return json({ error: 'could not read the queue' }, 500);
  const rows = (data ?? []) as Delivery[];
  const stats = { claimed: rows.length, sent: 0, retried: 0, failed: 0, suppressed: 0 };
  const done = async (id: string, args: Record<string, unknown>) => {
    const { data: r } = await sb.rpc('complete_delivery', { p_id: id, ...args });
    if (r === 'sent') stats.sent++; else if (r === 'pending') stats.retried++; else if (r === 'failed') stats.failed++; else if (r === 'suppressed') stats.suppressed++;
  };

  // Email. Daily digests collapse to one message per person and organisation.
  const emails = rows.filter((r) => r.channel === 'email');
  const singles = emails.filter((r) => !r.digest);
  const groups = new Map<string, Delivery[]>();
  for (const r of emails.filter((x) => x.digest)) { const k = `${r.user_id}:${r.org_id}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const r of singles) {
    if (!r.email) { await done(r.id, { p_ok: false, p_error: 'no email address on the account', p_suppress: true }); continue; }
    const res = await mailer!.send(r.email, buildEmail(r, site));
    await done(r.id, { p_ok: res.ok, p_error: res.error ?? null, p_ref: res.ref ?? null, p_permanent: res.permanent ?? false });
  }
  for (const g of groups.values()) {
    if (!g[0].email) { for (const r of g) await done(r.id, { p_ok: false, p_error: 'no email address on the account', p_suppress: true }); continue; }
    const res = await mailer!.send(g[0].email, buildDigest(g, site));
    for (const r of g) await done(r.id, { p_ok: res.ok, p_error: res.error ?? null, p_ref: res.ref ?? null, p_permanent: res.permanent ?? false });
  }

  // Push to every device the person has registered: browsers through Web Push, the Android app through Firebase.
  // A device the service has dropped (404, 410, UNREGISTERED) is forgotten. The text is the same generic line everywhere.
  let fcmToken: AccessToken | null = null;
  const fcmAccess = async () => {
    const now = Math.floor(Date.now() / 1000);
    if (!fcmToken || fcmToken.expiresAt - 60 < now) fcmToken = await fetchAccessToken(fetch, fcm!, now);
    return fcmToken.token;
  };
  for (const r of rows.filter((x) => x.channel === 'push')) {
    const { data: targets } = await sb.rpc('push_targets', { p_user: r.user_id });
    const { data: phones } = await sb.rpc('native_push_targets', { p_user: r.user_id });
    const web = vapid ? (targets ?? []) as { endpoint: string; p256dh: string; auth: string }[] : [];
    const native = fcm ? ((phones ?? []) as { token: string; platform: string }[]).filter((p) => p.platform === 'android') : [];
    if (!web.length && !native.length) { await done(r.id, { p_ok: false, p_error: 'no registered device that can be reached', p_suppress: true }); continue; }
    const payload = buildPush(r, site);
    const body = JSON.stringify(payload);
    let delivered = 0, transient = false, lastErr = '';
    for (const d of web) {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, body, { TTL: 3600 });
        delivered++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode ?? 0;
        if (code === 404 || code === 410) await sb.rpc('drop_push_subscription', { p_endpoint: d.endpoint });
        else { transient = true; lastErr = `push service returned ${code || 'an error'}`; }
      }
    }
    for (const d of native) {
      let res: FcmResult;
      try { res = await sendFcm(fetch, fcm!.project_id, await fcmAccess(), d.token, payload); }
      catch (e) { res = { ok: false, transient: true, error: (e as Error).message }; }
      if (res.ok) delivered++;
      else if (res.unregistered) await sb.rpc('drop_native_push_token', { p_token: d.token });
      else { transient = true; lastErr = res.error ?? 'Firebase error'; }
    }
    if (delivered > 0) await done(r.id, { p_ok: true });
    else if (transient) await done(r.id, { p_ok: false, p_error: lastErr });
    else await done(r.id, { p_ok: false, p_error: 'every registered device had expired', p_suppress: true });
  }
  return json(stats);
});
