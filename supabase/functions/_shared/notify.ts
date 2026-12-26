/* CORTEXA notification messages and delivery rules (Stage 8).
   Pure TypeScript with no environment access, so it runs in the Edge Function (Deno) and in the Node tests.

   PRIVACY RULE: a message that leaves CORTEXA (email, push) never carries the title or body of the item.
   It names a category and gives a link. The sender is never even given the title or body: the database
   hands over only the category, the link target and the recipient. */

export type Category = 'Meetings' | 'Tasks' | 'Approvals' | 'Correspondence' | 'Deadlines' | 'System';

export interface Delivery {
  id: string; channel: 'email' | 'push'; digest: boolean; attempts: number;
  user_id: string; org_id: string; notification_id: string; category: Category;
  email: string | null; name: string | null; org_name: string | null;
}

const PHRASE: Record<Category, string> = {
  Meetings: 'a meeting update', Tasks: 'a task update', Approvals: 'an approval that needs attention',
  Correspondence: 'correspondence update', Deadlines: 'a deadline reminder', System: 'a workspace notice',
};
export const phrase = (c: string): string => PHRASE[c as Category] ?? 'a notification';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const first = (name: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'there';

/** Where a notification opens. The page signs the person in if needed and checks permission on the record itself. */
export const deepLink = (site: string, notificationId: string): string => `${site.replace(/\/+$/, '')}/?n=${encodeURIComponent(notificationId)}`;

export interface MailAttachment { filename: string; contentType: string; base64: string }
export interface Mail { subject: string; text: string; html: string; attachments?: MailAttachment[] }

export function buildEmail(d: Pick<Delivery, 'name' | 'org_name' | 'category' | 'notification_id'>, site: string): Mail {
  const org = d.org_name ?? 'your organisation';
  const link = deepLink(site, d.notification_id);
  const subject = `${org}: ${phrase(d.category)} on CORTEXA`;
  const text = `Hello ${first(d.name)},

You have ${phrase(d.category)} waiting in ${org} on CORTEXA Office.

Open it here (you may be asked to sign in):
${link}

For your protection this email carries no details of the item. Change which emails you receive under Account, Notifications.

CORTEXA Office. Your office never closes. Work never stops.`;
  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;color:#191936">
<h2 style="margin:0 0 12px">You have ${esc(phrase(d.category))}</h2>
<p>Hello ${esc(first(d.name))}, something is waiting for you in <strong>${esc(org)}</strong> on CORTEXA Office.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#0B8CD0;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Open in CORTEXA</a></p>
<p style="font-size:13px;color:#66677A">For your protection this email carries no details of the item. You may be asked to sign in. Change which emails you receive under Account, Notifications.</p>
<p style="font-size:12px;color:#66677A">CORTEXA Office. Your office never closes. Work never stops.</p></div>`;
  return { subject, text, html };
}

/** One email for several items of one person in one organisation: counts by category, one link to the inbox. */
export function buildDigest(rows: Pick<Delivery, 'name' | 'org_name' | 'category'>[], site: string): Mail {
  const org = rows[0]?.org_name ?? 'your organisation';
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  const lines = [...counts].map(([c, n]) => `${n} x ${c}`);
  const link = `${site.replace(/\/+$/, '')}/`;
  const subject = `${org}: ${rows.length} item${rows.length === 1 ? '' : 's'} waiting on CORTEXA`;
  const text = `Hello ${first(rows[0]?.name ?? null)},

Your daily summary for ${org}:
${lines.map((l) => '  ' + l).join('\n')}

Open CORTEXA: ${link}

This summary carries no details of the items. Change it under Account, Notifications.

CORTEXA Office. Your office never closes. Work never stops.`;
  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;color:#191936">
<h2 style="margin:0 0 12px">Your daily summary</h2><p>Hello ${esc(first(rows[0]?.name ?? null))}, here is what is waiting in <strong>${esc(org)}</strong>:</p>
<ul>${[...counts].map(([c, n]) => `<li>${n} &times; ${esc(c)}</li>`).join('')}</ul>
<p><a href="${esc(link)}" style="display:inline-block;background:#0B8CD0;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Open CORTEXA</a></p>
<p style="font-size:13px;color:#66677A">This summary carries no details of the items. Change it under Account, Notifications.</p></div>`;
  return { subject, text, html };
}

export interface PushPayload { title: string; body: string; url: string; tag: string }
export function buildPush(d: Pick<Delivery, 'org_name' | 'category' | 'notification_id'>, site: string): PushPayload {
  return { title: d.org_name ?? 'CORTEXA', body: `You have ${phrase(d.category)}.`, url: deepLink(site, d.notification_id), tag: d.category };
}

/** Whether a failed HTTP call is worth trying again. Rate limits and server faults are; a refused address or key is not. */
export function isPermanentFailure(status: number): boolean {
  if (status === 408 || status === 425 || status === 429) return false;
  return status >= 400 && status < 500;
}

export interface MailgunConfig { key: string; domain: string; from: string; region: string }
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export interface SendResult { ok: boolean; ref?: string; error?: string; permanent?: boolean }

export async function sendMailgun(f: Fetch, cfg: MailgunConfig, to: string, mail: Mail): Promise<SendResult> {
  const host = cfg.region.toLowerCase() === 'us' ? 'api.mailgun.net' : 'api.eu.mailgun.net';
  try {
    let init: { method: string; headers: Record<string, string>; body: BodyInit };
    const auth = `Basic ${btoa(`api:${cfg.key}`)}`;
    if (mail.attachments?.length) {
      const fd = new FormData(); fd.set('from', cfg.from); fd.set('to', to); fd.set('subject', mail.subject); fd.set('text', mail.text); fd.set('html', mail.html);
      for (const a of mail.attachments) { const bin = atob(a.base64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); fd.append('attachment', new Blob([u], { type: a.contentType }), a.filename); }
      init = { method: 'POST', headers: { Authorization: auth }, body: fd };
    } else init = { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ from: cfg.from, to, subject: mail.subject, text: mail.text, html: mail.html }) };
    const r = await f(`https://${host}/v3/${cfg.domain}/messages`, init);
    if (!r.ok) return { ok: false, error: `mail provider returned ${r.status}`, permanent: isPermanentFailure(r.status) };
    let ref: string | undefined;
    try { ref = (await r.json())?.id; } catch { /* the id is a courtesy */ }
    return { ok: true, ref };
  } catch {
    return { ok: false, error: 'mail provider unreachable' };
  }
}
