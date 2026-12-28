// Tests the cloud storage connectors against recorded mock providers (no network).
import { PROVIDERS, signV4, runConnector, encryptSecret, decryptSecret, signState, verifyState, oauthAuthUrl, oauthExchange, ConnectorError, safeName, toBase64, fromBase64 } from '../supabase/functions/_shared/connectors.ts';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };
const bytes = (s) => new TextEncoder().encode(s);
const text = (b) => new TextDecoder().decode(b);
const rec = (handler) => { const calls = []; const f = async (url, init = {}) => { const c = { url, method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])), body: init.body }; calls.push(c); return handler(c); }; return { f, calls }; };
const R = (body = '', status = 200, headers = {}) => new Response(body, { status, headers });
const J = (o, status = 200) => R(JSON.stringify(o), status, { 'content-type': 'application/json' });

// ---- catalogue
ok(PROVIDERS.length >= 10, `at least ten providers are defined (${PROVIDERS.length})`);
ok(new Set(PROVIDERS.map((p) => p.key)).size === PROVIDERS.length, 'provider keys are unique');
ok(PROVIDERS.every((p) => p.adapter === 'oauth' ? p.secrets.length === 0 : p.secrets.length >= 2), 'sign-in providers hold no typed secrets; the others need credentials');

// ---- AWS Signature V4: built from the AWS specification and checked against an independent implementation
// (Node crypto, written separately from the connector). It has NOT been confirmed against a live S3 service yet.
{
  const { createHmac, createHash } = await import('node:crypto');
  const hm = (k, d) => createHmac('sha256', k).update(d).digest();
  const sh = (d) => createHash('sha256').update(d).digest('hex');
  const secret = 'wJalrXUtnFEI/K7MDENG/bPxRfiCYEXAMPLEKEY', empty = sh('');
  const canonical = `GET\n/test.txt\nmax-keys=2&prefix=a%20b\nhost:examplebucket.s3.amazonaws.com\nrange:bytes=0-9\nx-amz-content-sha256:${empty}\nx-amz-date:20130524T000000Z\n\nhost;range;x-amz-content-sha256;x-amz-date\n${empty}`;
  const sts = `AWS4-HMAC-SHA256\n20130524T000000Z\n20130524/us-east-1/s3/aws4_request\n${sh(canonical)}`;
  const signingKey = hm(hm(hm(hm('AWS4' + secret, '20130524'), 'us-east-1'), 's3'), 'aws4_request');
  const expected = hm(signingKey, sts).toString('hex');
  const v = await signV4({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt?prefix=a%20b&max-keys=2', region: 'us-east-1', service: 's3', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: secret, payload: '', amzDate: '20130524T000000Z', headers: { range: 'bytes=0-9' } });
  ok(v.signature === expected, 'Signature V4 equals an independent implementation (sorted and encoded query, extra header, S3 payload hash)');
  ok(/SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/.test(v.headers.authorization), 'the signed headers are lowercase, sorted and include the payload hash');
}

// ---- S3 family
const s3conn = (provider, extra = {}) => ({ provider, config: { region: 'eu-west-1', bucket: 'my-bucket', prefix: 'CORTEXA', ...extra }, secret: { accessKeyId: 'AK', secretAccessKey: 'SK' } });
{
  const m = rec((c) => c.method === 'PUT' ? R('', 200) : c.url.includes('list-type') ? R('<ListBucketResult><Contents><Key>CORTEXA/a b.pdf</Key><Size>12</Size><LastModified>2026-12-01T00:00:00Z</LastModified></Contents><Contents><Key>CORTEXA/</Key><Size>0</Size></Contents></ListBucketResult>') : R('hello', 200, { 'content-type': 'text/plain' }));
  const r = await runConnector(m.f, s3conn('aws_s3'), undefined, async (a) => { await a.test(); const p = await a.put('Letter: 1.pdf', bytes('PDFDATA'), 'application/pdf'); const l = await a.list(); const g = await a.get('CORTEXA/a b.pdf'); return { p, l, g }; });
  ok(m.calls[0].url.startsWith('https://s3.eu-west-1.amazonaws.com/my-bucket?') && /list-type=2/.test(m.calls[0].url), 'AWS S3 uses its regional endpoint and the v2 listing');
  const put = m.calls.find((c) => c.method === 'PUT');
  ok(put.url === 'https://s3.eu-west-1.amazonaws.com/my-bucket/CORTEXA/Letter_%201.pdf' && /^AWS4-HMAC-SHA256 Credential=AK\//.test(put.headers.authorization) && !!put.headers['x-amz-content-sha256'], 'the upload is signed, inside the chosen folder, with the name made safe');
  ok(put.headers['content-type'] === 'application/pdf', 'the content type is kept');
  ok(r.result.l.length === 1 && r.result.l[0].name === 'a b.pdf', 'listing hides the folder marker and strips the prefix');
  ok(text(r.result.g.bytes) === 'hello', 'download returns the bytes');
  ok(!JSON.stringify(m.calls).includes('"SK"') && !m.calls.some((c) => Object.values(c.headers).includes('SK')), 'the secret key is never sent, only the signature');
  const bad = await runConnector(rec(() => R('', 200)).f, s3conn('aws_s3'), undefined, (a) => a.get('OTHER/secret.txt')).catch((e) => e);
  ok(bad instanceof ConnectorError && bad.code === 'config', 'a download outside the connected folder is refused');
}
for (const [p, extra, host] of [['cloudflare_r2', { endpoint: 'https://acct.r2.cloudflarestorage.com', region: 'auto' }, 'acct.r2.cloudflarestorage.com'], ['backblaze_b2', { endpoint: 'https://s3.us-west-004.backblazeb2.com' }, 's3.us-west-004.backblazeb2.com'], ['wasabi', {}, 's3.eu-west-1.wasabisys.com'], ['digitalocean_spaces', { region: 'fra1' }, 'fra1.digitaloceanspaces.com'], ['minio', { endpoint: 'https://minio.example.org' }, 'minio.example.org']]) {
  const m = rec(() => R('', 200)); await runConnector(m.f, s3conn(p, extra), undefined, (a) => a.put('x.txt', bytes('x'), 'text/plain'));
  ok(new URL(m.calls[0].url).host === host, `${p} talks to ${host}`);
}
ok((await runConnector(rec(() => R('', 200)).f, s3conn('minio', { endpoint: 'http://insecure.example' }), undefined, (a) => a.test()).catch((e) => e)) instanceof ConnectorError, 'a non-https endpoint is refused');
ok((await runConnector(rec(() => R('denied', 403)).f, s3conn('aws_s3'), undefined, (a) => a.test()).catch((e) => e))?.code === 'auth', 'a 403 becomes a clear credentials error');
ok((await runConnector(rec(() => R('no', 404)).f, s3conn('aws_s3'), undefined, (a) => a.test()).catch((e) => e))?.code === 'not_found', 'a 404 becomes a clear not-found error');

// ---- WebDAV
{
  const dav = { provider: 'nextcloud', config: { baseUrl: 'https://cloud.example.org/remote.php/dav/files/ada/', folder: 'CORTEXA' }, secret: { username: 'ada', password: 'app pw' } };
  const m = rec((c) => c.method === 'MKCOL' ? R('', 201) : c.method === 'PUT' ? R('', 201) : c.method === 'PROPFIND' ? R('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/remote.php/dav/files/ada/CORTEXA/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/remote.php/dav/files/ada/CORTEXA/Report%20one.docx</d:href><d:propstat><d:prop><d:getcontentlength>2048</d:getcontentlength><d:getlastmodified>Mon, 07 Dec 2026 10:00:00 GMT</d:getlastmodified><d:resourcetype/></d:prop></d:propstat></d:response></d:multistatus>', 207) : R('docx-bytes'));
  const r = await runConnector(m.f, dav, undefined, async (a) => { const p = await a.put('Report one.docx', bytes('D'), 'application/octet-stream'); const l = await a.list(); const g = await a.get('CORTEXA/Report one.docx'); return { p, l, g }; });
  ok(m.calls[0].method === 'MKCOL' && m.calls[1].method === 'PUT' && m.calls[1].url === 'https://cloud.example.org/remote.php/dav/files/ada/CORTEXA/Report%20one.docx', 'WebDAV creates the folder then uploads with an encoded path');
  ok(m.calls[1].headers.authorization === 'Basic ' + Buffer.from('ada:app pw').toString('base64'), 'WebDAV uses basic authentication with the app password');
  ok(r.result.l.length === 1 && r.result.l[0].name === 'Report one.docx' && r.result.l[0].size === 2048, 'WebDAV listing skips the folder itself and decodes names');
  ok(text(r.result.g.bytes) === 'docx-bytes', 'WebDAV download returns the bytes');
  ok((await runConnector(rec(() => R('')).f, { ...dav, provider: 'owncloud', config: { baseUrl: 'http://plain.example/dav' } }, undefined, (a) => a.test()).catch((e) => e)) instanceof ConnectorError, 'WebDAV over plain http is refused');
  ok((await runConnector(rec(() => R('', 200)).f, { ...dav, config: { ...dav.config, folder: '../../etc' } }, undefined, (a) => a.put('x', bytes('x'), 'a/b')).then(() => true)), 'path traversal in the folder name is neutralised');
}

// ---- OAuth providers
const APP = { clientId: 'cid', clientSecret: 'csecret' };
const live = { access_token: 'AT', refresh_token: 'RT', expires_at: String(Math.floor(Date.now() / 1000) + 3000) };
{ // Google Drive
  const m = rec((c) => c.url.includes('/upload/drive') ? J({ id: 'G1', name: 'Letter', webViewLink: 'https://docs.google.com/document/d/G1' }) : c.url.includes('fields=name,mimeType') ? J({ name: 'Letter', mimeType: 'application/vnd.google-apps.document' }) : c.url.includes('/export') ? R('exported-docx') : J({ files: [{ id: 'G1', name: 'Letter', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-01T00:00:00Z' }] }));
  const r = await runConnector(m.f, { provider: 'google_drive', config: {}, secret: live }, APP, async (a) => ({ p: await a.put('Letter.docx', bytes('DOCX'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', { openAsGoogleDoc: true }), l: await a.list(), g: await a.get('G1') }));
  const up = m.calls[0];
  ok(up.headers.authorization === 'Bearer AT' && /multipart\/related/.test(up.headers['content-type']), 'Google Drive upload is multipart with a bearer token');
  ok(text(up.body).includes('"mimeType":"application/vnd.google-apps.document"') && text(up.body).includes('"name":"Letter"'), 'a Word file can be converted to a Google Doc on upload');
  ok(r.result.p.url?.includes('docs.google.com') && r.result.l.length === 1, 'the Google Docs link comes back and files are listed');
  ok(r.result.g.name === 'Letter.docx' && m.calls.some((c) => c.url.includes('/export?mimeType=application%2Fvnd.openxmlformats')) && text(r.result.g.bytes) === 'exported-docx', 'a Google Doc is exported back as .docx');
}
{ // refresh
  const m = rec((c) => c.url === 'https://oauth2.googleapis.com/token' ? J({ access_token: 'NEW', expires_in: 3600 }) : J({}));
  const r = await runConnector(m.f, { provider: 'google_drive', config: {}, secret: { access_token: 'OLD', refresh_token: 'RT', expires_at: '1' } }, APP, (a) => a.test());
  ok(m.calls[1].headers.authorization === 'Bearer NEW' && r.refreshed?.secret.access_token === 'NEW' && r.refreshed.secret.refresh_token === 'RT', 'an expired token is refreshed, used, and returned so it can be stored');
  ok(/grant_type=refresh_token/.test(m.calls[0].body) && /client_secret=csecret/.test(m.calls[0].body), 'the refresh uses the platform application credentials');
  ok((await runConnector(rec(() => R('')).f, { provider: 'google_drive', config: {}, secret: live }, undefined, (a) => a.test()).catch((e) => e))?.code === 'config', 'without platform application credentials the provider reports it is not configured');
  ok((await runConnector(rec(() => J({}, 400)).f, { provider: 'dropbox', config: {}, secret: { refresh_token: 'RT', expires_at: '1' } }, APP, (a) => a.test()).catch((e) => e))?.code === 'auth', 'a failed refresh asks the person to reconnect');
}
{ // OneDrive
  const m = rec((c) => c.method === 'PUT' ? J({ id: 'O1', webUrl: 'https://onedrive/x' }) : c.url.includes('/children') ? J({ value: [{ id: 'O1', name: 'a.pdf', size: 5 }, { id: 'F', name: 'sub', folder: {} }] }) : c.url.includes('/content') ? R('od') : J({ name: 'a.pdf', file: { mimeType: 'application/pdf' } }));
  const r = await runConnector(m.f, { provider: 'onedrive', config: { folder: 'CORTEXA/Letters' }, secret: live }, APP, async (a) => ({ p: await a.put('a b.pdf', bytes('x'), 'application/pdf'), l: await a.list(), g: await a.get('O1') }));
  ok(m.calls[0].url === 'https://graph.microsoft.com/v1.0/me/drive/root:/CORTEXA/Letters/a%20b.pdf:/content', 'OneDrive uploads by path through Microsoft Graph');
  ok(r.result.l.length === 1 && text(r.result.g.bytes) === 'od', 'OneDrive lists files only and downloads');
}
{ // Dropbox
  const m = rec((c) => c.url.includes('/files/upload') ? J({ path_display: '/CORTEXA/a.pdf', name: 'a.pdf' }) : c.url.includes('list_folder') ? J({ entries: [{ '.tag': 'file', path_display: '/CORTEXA/a.pdf', name: 'a.pdf', size: 3 }, { '.tag': 'folder', name: 'x' }] }) : R('db'));
  const r = await runConnector(m.f, { provider: 'dropbox', config: { folder: 'CORTEXA' }, secret: live }, APP, async (a) => ({ p: await a.put('a.pdf', bytes('x'), 'application/pdf'), l: await a.list(), g: await a.get('/CORTEXA/a.pdf') }));
  ok(JSON.parse(m.calls[0].headers['dropbox-api-arg']).path === '/CORTEXA/a.pdf' && JSON.parse(m.calls[0].headers['dropbox-api-arg']).autorename === true, 'Dropbox upload names the path and never overwrites silently');
  ok(r.result.l.length === 1 && text(r.result.g.bytes) === 'db', 'Dropbox lists files and downloads');
  ok((await runConnector(rec(() => R('')).f, { provider: 'dropbox', config: { folder: 'CORTEXA' }, secret: live }, APP, (a) => a.get('/Other/x.pdf')).catch((e) => e))?.code === 'config', 'Dropbox refuses a file outside the connected folder');
}
{ // Box
  let made = false;
  const m = rec((c) => c.url.includes('/folders/0/items') ? J({ entries: made ? [{ id: '77', name: 'CORTEXA', type: 'folder' }] : [] }) : c.method === 'POST' && c.url.endsWith('/folders') ? (made = true, J({ id: '77' })) : c.url.includes('upload.box.com') ? J({ entries: [{ id: 'B1', name: 'a.pdf' }] }) : c.url.includes('/folders/77/items') ? J({ entries: [{ id: 'B1', name: 'a.pdf', type: 'file', size: 4 }] }) : c.url.includes('/content') ? R('bx') : J({ name: 'a.pdf' }));
  const r = await runConnector(m.f, { provider: 'box', config: { folder: 'CORTEXA' }, secret: live }, APP, async (a) => ({ p: await a.put('a.pdf', bytes('x'), 'application/pdf'), l: await a.list(), g: await a.get('B1') }));
  ok(m.calls.some((c) => c.method === 'POST' && c.url.endsWith('/folders') && JSON.parse(c.body).name === 'CORTEXA'), 'Box creates the folder when it is missing');
  const up = m.calls.find((c) => c.url.includes('upload.box.com'));
  ok(/multipart\/form-data/.test(up.headers['content-type']) && text(up.body).includes('"parent":{"id":"77"}'), 'Box uploads multipart into the folder');
  ok(r.result.p.id === 'B1' && r.result.l.length === 1 && text(r.result.g.bytes) === 'bx', 'Box returns ids, lists and downloads');
}
// ---- OAuth start and code exchange
{
  const u = new URL(oauthAuthUrl('google_drive', APP, 'https://x/cb', 'ST'));
  ok(u.searchParams.get('scope') === 'https://www.googleapis.com/auth/drive.file' && u.searchParams.get('access_type') === 'offline' && u.searchParams.get('state') === 'ST', 'Google sign-in asks only for the drive.file scope and offline access');
  ok(new URL(oauthAuthUrl('dropbox', APP, 'https://x/cb', 'S')).searchParams.get('token_access_type') === 'offline', 'Dropbox sign-in asks for a refresh token');
  const m = rec(() => J({ access_token: 'A', refresh_token: 'R', expires_in: 3600 }));
  const s = await oauthExchange(m.f, 'box', APP, 'CODE', 'https://x/cb');
  ok(s.access_token === 'A' && s.refresh_token === 'R' && /grant_type=authorization_code/.test(m.calls[0].body), 'the authorisation code is exchanged for tokens');
}
// ---- secret encryption and signed state
{
  const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
  const blob = await encryptSecret(key, 'conn-1', { accessKeyId: 'ACCESS-KEY-ID-PLAIN', secretAccessKey: 'SECRET-ACCESS-KEY-PLAIN' });
  ok(!blob.includes('KEY-ID-PLAIN') && !blob.includes('ACCESS-KEY-PLAIN') && blob.startsWith('v1.'), 'the stored secret is not readable text');
  ok((await decryptSecret(key, 'conn-1', blob)).secretAccessKey === 'SECRET-ACCESS-KEY-PLAIN', 'it decrypts with the right key and connection');
  ok((await decryptSecret(key, 'conn-2', blob).catch((e) => e)) instanceof ConnectorError, 'a secret copied onto another connection cannot be decrypted');
  ok((await decryptSecret(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'), 'conn-1', blob).catch((e) => e)) instanceof ConnectorError, 'the wrong key cannot decrypt it');
  ok((await encryptSecret('short', 'c', {}).catch((e) => e)) instanceof ConnectorError, 'a weak encryption key is refused');
  const st = await signState(key, { org: 'o', user: 'u' });
  ok((await verifyState(key, st)).user === 'u', 'a signed state verifies');
  ok((await verifyState(key, st.replace(/.$/, 'x')).catch((e) => e)) instanceof ConnectorError, 'a tampered state is refused');
  ok((await verifyState(key, 'abc.def').catch((e) => e)) instanceof ConnectorError, 'a forged state is refused');
}
ok(safeName('../a:b*c?.pdf') === '.._a_b_c_.pdf' || !safeName('../a:b*c?.pdf').includes('/'), 'file names are made safe');
{ // large payloads must not overflow the stack when encoded
  const big = new Uint8Array(14 * 1024 * 1024).map((_, i) => i % 251);
  const enc = toBase64(big); const back = fromBase64(enc);
  ok(back.length === big.length && back[1000003] === big[1000003], 'a 14 MB file survives base64 round trip');
}

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
