// Tests the notification message builders and the mail sender against a recorded mock (no network).
import { buildEmail, buildDigest, buildPush, deepLink, phrase, isPermanentFailure, sendMailgun } from '../supabase/functions/_shared/notify.ts';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };
const site = 'https://cortexa.example/';
const d = { name: 'Amina Yusuf', org_name: 'Alpha <Foundation>', category: 'Approvals', notification_id: '7d1f0c2e-1111-4222-8333-944455556666' };

const m = buildEmail(d, site);
ok(m.subject.includes('Alpha <Foundation>') && m.subject.includes('approval'), 'the subject names the organisation and the kind of item');
ok(m.text.includes('https://cortexa.example/?n=7d1f0c2e-1111-4222-8333-944455556666'), 'the link opens the notification (no double slash)');
ok(!m.html.includes('Alpha <Foundation>') && m.html.includes('Alpha &lt;Foundation&gt;'), 'names are escaped in the HTML body');
ok(m.text.includes('no details of the item'), 'the message says it carries no details');
const withSecret = buildEmail({ ...d, title: 'Salary review for Mr X', body: 'Confidential' }, site);
ok(!JSON.stringify(withSecret).includes('Salary') && !JSON.stringify(withSecret).includes('Confidential'), 'a title or body handed in by mistake never reaches the message');
ok(deepLink('https://a.b///', 'x y') === 'https://a.b/?n=x%20y', 'links are tidy and encoded');
ok(phrase('Nonsense') === 'a notification', 'an unknown category still reads sensibly');

const g = buildDigest([{ ...d, category: 'Tasks' }, { ...d, category: 'Tasks' }, { ...d, category: 'Approvals' }], site);
ok(g.subject.includes('3 items') && g.text.includes('2 x Tasks') && g.text.includes('1 x Approvals'), 'a digest counts items by category');
ok(buildDigest([{ ...d }], site).subject.includes('1 item waiting'), 'a single item is not pluralised');
ok(!g.text.includes('7d1f0c2e'), 'a digest carries no per-item identifiers');

const p = buildPush(d, site);
ok(p.body === 'You have an approval that needs attention.' && p.url.endsWith('/?n=' + d.notification_id), 'a push says the category and carries the link');
ok(Object.keys(p).sort().join() === 'body,tag,title,url', 'a push has no other fields');

ok(!isPermanentFailure(429) && !isPermanentFailure(503) && !isPermanentFailure(408), 'rate limits and server faults are retried');
ok(isPermanentFailure(400) && isPermanentFailure(401) && isPermanentFailure(404), 'a refused request is not retried');

const cfg = { key: 'key-abc', domain: 'mg.example.org', from: 'CORTEXA <no-reply@mg.example.org>', region: 'eu' };
const rec = (status, body = '{"id":"<20261215.1@mg>"}') => { const calls = []; return { calls, f: async (url, init) => { calls.push({ url, init }); return new Response(body, { status }); } }; };
{ const r = rec(200); const res = await sendMailgun(r.f, cfg, 'amina@alpha.org', m);
  ok(res.ok && res.ref === '<20261215.1@mg>', 'a sent email returns the provider reference');
  ok(r.calls[0].url === 'https://api.eu.mailgun.net/v3/mg.example.org/messages', 'the EU region uses the EU host');
  ok(r.calls[0].init.headers.Authorization === 'Basic ' + btoa('api:key-abc'), 'the key is sent as basic authentication');
  ok(String(r.calls[0].init.body).includes('to=amina%40alpha.org'), 'the recipient is set'); }
{ const r = rec(200); await sendMailgun(r.f, { ...cfg, region: 'US' }, 'a@b.org', m); ok(r.calls[0].url.startsWith('https://api.mailgun.net/'), 'the US region uses the US host'); }
{ const res = await sendMailgun(rec(429).f, cfg, 'a@b.org', m); ok(!res.ok && !res.permanent, 'a rate limit is a temporary failure'); }
{ const res = await sendMailgun(rec(401).f, cfg, 'a@b.org', m); ok(!res.ok && res.permanent === true && !res.error.includes('key-abc'), 'a bad key is permanent and the key is not echoed'); }
{ const res = await sendMailgun(async () => { throw new Error('down'); }, cfg, 'a@b.org', m); ok(!res.ok && !res.permanent && res.error === 'mail provider unreachable', 'an unreachable provider is retried'); }
{ const res = await sendMailgun(rec(200, 'not json').f, cfg, 'a@b.org', m); ok(res.ok && res.ref === undefined, 'an unreadable acknowledgement still counts as sent'); }


// Mail provider selection (SMTP fallback)
{
  const { resolveMailer, smtpConfig } = await import('../supabase/functions/_shared/mailer.ts');
  const env = (o) => (n) => o[n];
  const never = async () => { throw new Error('smtp must not load'); };
  ok(resolveMailer(env({}), fetch, never) === null, 'no provider configured gives no mailer');
  ok(resolveMailer(env({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@b.c' }), fetch, never) === null, 'SMTP without a password is not configured');
  ok(resolveMailer(env({ MAILGUN_API_KEY: 'k', MAILGUN_DOMAIN: 'd', MAILGUN_FROM: 'f' }), fetch, never)?.provider === 'mailgun', 'Mailgun is used when configured');
  ok(resolveMailer(env({ MAILGUN_API_KEY: 'k', MAILGUN_DOMAIN: 'd', MAILGUN_FROM: 'f', SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p' }), fetch, never)?.provider === 'mailgun', 'Mailgun wins over SMTP when both are set');
  const c = smtpConfig(env({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'cortexa@gmail.com', SMTP_PASS: 'x' }));
  ok(c.port === 465 && c.from === 'cortexa@gmail.com', 'SMTP defaults to port 465 and the login as sender');
  ok(smtpConfig(env({ SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_PORT: 'abc' })).port === 465, 'a bad port falls back to 465');
  let sent = null;
  const m = resolveMailer(env({ SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'CORTEXA <u>' }), fetch, async () => ({ sendSmtp: async (cfg, to) => { sent = { cfg, to }; return { ok: true }; } }));
  const r = await m.send('x@y.z', { subject: 's', text: 't', html: 'h' });
  ok(m.provider === 'smtp' && r.ok && sent.to === 'x@y.z' && sent.cfg.from === 'CORTEXA <u>', 'SMTP sends through the loaded sender with the configured From');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
