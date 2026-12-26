import test from 'node:test';
import assert from 'node:assert/strict';
import { parseServiceAccount, signAssertion, fetchAccessToken, buildFcmMessage, sendFcm, TOKEN_URL, FCM_SCOPE } from '../../supabase/functions/_shared/fcm.ts';

const toPem = (der: ArrayBuffer) => `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const sa = { project_id: 'cortexa-test', client_email: 'push@cortexa-test.iam.gserviceaccount.com', private_key: toPem(await crypto.subtle.exportKey('pkcs8', pair.privateKey)) };
const payload = { title: 'Harbour Trading', body: 'You have a new approval.', url: 'https://site.example/?n=1', tag: 'Approvals' };
const dec = (s: string) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());

test('service account parsing accepts only a usable key', () => {
  assert.equal(parseServiceAccount(undefined), null);
  assert.equal(parseServiceAccount('not json'), null);
  assert.equal(parseServiceAccount(JSON.stringify({ project_id: 'x', client_email: 'y' })), null);
  assert.equal(parseServiceAccount(JSON.stringify({ project_id: 'x', client_email: 'y', private_key: 'plain' })), null);
  assert.equal(parseServiceAccount(JSON.stringify(sa))?.project_id, 'cortexa-test');
});

test('the signed assertion is a valid RS256 token for the right audience and scope', async () => {
  const jwt = await signAssertion(sa, 1_800_000_000);
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
  const claims = dec(c);
  assert.equal(claims.iss, sa.client_email); assert.equal(claims.aud, TOKEN_URL); assert.equal(claims.scope, FCM_SCOPE);
  assert.equal(claims.exp - claims.iat, 3600);
  const sig = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  assert.equal(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, sig, new TextEncoder().encode(`${h}.${c}`)), true, 'the signature verifies with the public key');
});

test('access token exchange', async () => {
  let seen: { url?: string; body?: string } = {};
  const ok = async (url: string, init?: RequestInit) => { seen = { url, body: String(init?.body) }; return new Response(JSON.stringify({ access_token: 'ya29.x', expires_in: 3599 })); };
  const t = await fetchAccessToken(ok, sa, 1000);
  assert.equal(t.token, 'ya29.x'); assert.equal(t.expiresAt, 4599);
  assert.equal(seen.url, TOKEN_URL); assert.match(seen.body!, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
  await assert.rejects(fetchAccessToken(async () => new Response('{}', { status: 400 }), sa, 1000), /returned 400/);
  await assert.rejects(fetchAccessToken(async () => new Response('{}'), sa, 1000), /no token/);
});

test('message carries only the generic text, a link and the monochrome icon name', () => {
  const m = buildFcmMessage('tok', payload).message;
  assert.equal(m.token, 'tok'); assert.equal(m.notification.body, 'You have a new approval.');
  assert.equal(m.data.url, payload.url); assert.equal(m.android.notification.icon, 'ic_stat_cortexa'); assert.equal(m.android.priority, 'HIGH');
  assert.ok(!JSON.stringify(m).includes('secret'));
});

test('send outcomes: ok, expired phone, bad token, refused sender, transient', async () => {
  const res = (status: number, errStatus?: string) => async () => new Response(JSON.stringify(errStatus ? { error: { status: errStatus } } : {}), { status });
  assert.deepEqual(await sendFcm(res(200), 'p', 'a', 't', payload), { ok: true });
  assert.equal((await sendFcm(res(404, 'NOT_FOUND'), 'p', 'a', 't', payload)).unregistered, true);
  assert.equal((await sendFcm(res(400, 'INVALID_ARGUMENT'), 'p', 'a', 't', payload)).unregistered, true);
  const refused = await sendFcm(res(403, 'PERMISSION_DENIED'), 'p', 'a', 't', payload);
  assert.equal(refused.transient, true); assert.match(refused.error!, /service account/);
  assert.equal((await sendFcm(res(503), 'p', 'a', 't', payload)).transient, true);
  assert.equal((await sendFcm(res(429), 'p', 'a', 't', payload)).transient, true);
  assert.equal((await sendFcm(async () => { throw new Error('x'); }, 'p', 'a', 't', payload)).transient, true);
});

import { sendMailgun } from '../../supabase/functions/_shared/notify.ts';
test('Mailgun sends a PDF attachment as multipart, and plain mail as before', async () => {
  const seen: { body?: unknown; headers?: Record<string, string> }[] = [];
  const f = async (_u: string, init?: RequestInit) => { seen.push({ body: init?.body, headers: init?.headers as Record<string, string> }); return new Response(JSON.stringify({ id: '<x>' }), { status: 200 }); };
  const cfg = { key: 'k', domain: 'mg.example.org', from: 'a@example.org', region: 'eu' };
  const pdf = btoa('%PDF-1.7 test');
  const r = await sendMailgun(f, cfg, 'client@example.org', { subject: 'S', text: 'T', html: '<p>T</p>', attachments: [{ filename: 'Invoice 1.pdf', contentType: 'application/pdf', base64: pdf }] });
  assert.equal(r.ok, true);
  assert.ok(seen[0].body instanceof FormData);
  const file = (seen[0].body as FormData).get('attachment') as File;
  assert.equal(file.name, 'Invoice 1.pdf'); assert.equal(await file.text(), '%PDF-1.7 test');
  assert.ok(!('Content-Type' in (seen[0].headers ?? {})), 'the multipart boundary is left to fetch');
  await sendMailgun(f, cfg, 'client@example.org', { subject: 'S', text: 'T', html: '<p>T</p>' });
  assert.ok(seen[1].body instanceof URLSearchParams);
});
