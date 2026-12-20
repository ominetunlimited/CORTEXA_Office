'use strict';
const { test, before, after } = require('node:test'); const assert = require('node:assert/strict'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const { load } = require('../lib/config.cjs'); const { create } = require('../lib/server.cjs'); const escl = require('../lib/escl.cjs'); const sane = require('../lib/sane.cjs'); const mock = require('./mock-escl.cjs');

const A = 'https://office.example.org'; const B = 'https://other.example.org';
const FIX = [1, 2, 3].map((i) => fs.readFileSync(path.join(__dirname, 'fixtures', `page${i}.jpg`)));
let bridge, scanner, port, clock = 1_000_000; const now = () => clock;

const req = (method, p, { headers = {}, body, host } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : (Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
  const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: host || `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...headers } }, (res) => { const ch = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const buf = Buffer.concat(ch); let json = null; try { json = JSON.parse(buf.toString()); } catch { /* binary or text */ } resolve({ status: res.statusCode, headers: res.headers, buf, json }); }); });
  r.on('error', reject); if (data) r.write(data); r.end();
});
const codeFromPage = async () => { const r = await req('GET', '/pair', { headers: { 'Sec-Fetch-Site': 'none' } }); return /(\d{3}) (\d{3})/.exec(r.buf.toString()).slice(1, 3).join(''); };
const pair = async (origin = A) => { const r = await req('POST', '/v1/pair', { headers: { Origin: origin }, body: { code: await codeFromPage(), deviceName: 'Test' } }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.token; };
const authed = (token, origin = A) => ({ Origin: origin, Authorization: `Bearer ${token}` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function scanJob(token, body, origin = A) {
  const s = await req('POST', '/v1/jobs', { headers: authed(token, origin), body }); if (s.status !== 202) return { start: s };
  for (let i = 0; i < 100; i++) { const j = await req('GET', `/v1/jobs/${s.json.jobId}`, { headers: authed(token, origin) }); if (j.json.state !== 'scanning') return { start: s, id: s.json.jobId, job: j.json }; await wait(30); }
  throw new Error('scan did not finish');
}
const mockId = () => escl.idFor(scanner.url);

before(async () => {
  scanner = await mock.start({});
  const cfg = load({ CSB_NO_PERSIST: '1', CSB_STATE_DIR: '/tmp/csb-test' }, { port: 0, origins: [A, B], persist: false, escl: [{ url: scanner.url, name: 'Mock AirScan' }], sane: true, wia: false });
  bridge = create(cfg, { now }); port = await bridge.listen();
});
after(async () => { await bridge.close(); await scanner.close(); });

/* ── eSCL building blocks ── */
test('eSCL capabilities are read from the scanner XML', async () => {
  const c = await escl.capabilities(scanner.url);
  assert.deepEqual(c.sources, ['flatbed', 'feeder']); assert.equal(c.duplex, true); assert.deepEqual(c.colorModes.sort(), ['bw', 'color', 'gray']);
  assert.deepEqual(c.resolutions, [150, 300, 600]); assert.equal(c.maxArea.flatbed.w, 2550);
});
test('eSCL settings cover the whole bed, never a trimmed area, and ask for duplex only from the feeder', () => {
  const area = { w: 2550, h: 3507 };
  const flat = escl.settingsXml({ source: 'flatbed', duplex: true, color: 'color', dpi: 300, area });
  assert.match(flat, /<pwg:XOffset>0<\/pwg:XOffset><pwg:YOffset>0<\/pwg:YOffset><pwg:Width>2550<\/pwg:Width><pwg:Height>3507<\/pwg:Height>/); assert.match(flat, /Platen/); assert.doesNotMatch(flat, /Duplex/);
  const feed = escl.settingsXml({ source: 'feeder', duplex: true, color: 'gray', dpi: 150, area });
  assert.match(feed, /Feeder/); assert.match(feed, /<scan:Duplex>true/); assert.match(feed, /Grayscale8/); assert.match(feed, /<scan:XResolution>150/);
});

/* ── network and browser defences ── */
test('a wrong Host header is refused (DNS rebinding)', async () => { const r = await req('GET', '/v1/health', { host: 'evil.example.com' }); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'bad_host'); });
test('a site that is not on the allowlist is refused and gets no CORS permission', async () => {
  const r = await req('GET', '/v1/health', { headers: { Origin: 'https://evil.example.com' } }); assert.equal(r.status, 403); assert.equal(r.headers['access-control-allow-origin'], undefined);
});
test('preflight from an allowed site grants access and local-network permission', async () => {
  const r = await req('OPTIONS', '/v1/jobs', { headers: { Origin: A, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type', 'Access-Control-Request-Private-Network': 'true' } });
  assert.equal(r.status, 204); assert.equal(r.headers['access-control-allow-origin'], A); assert.equal(r.headers['access-control-allow-private-network'], 'true'); assert.match(r.headers['access-control-allow-headers'], /Authorization/i);
});
test('health tells a page the bridge is there, and nothing private', async () => {
  const r = await req('GET', '/v1/health', { headers: { Origin: A } }); assert.equal(r.status, 200); assert.equal(r.json.protocol, 1); assert.equal(r.headers['access-control-allow-origin'], A); assert.deepEqual(Object.keys(r.json).sort(), ['instanceId', 'name', 'ok', 'os', 'protocol', 'version']);
});
test('the pairing page shows the code only when opened directly by the person', async () => {
  assert.equal((await req('GET', '/pair')).status, 403);
  assert.equal((await req('GET', '/pair', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await req('GET', '/pair', { headers: { 'Sec-Fetch-Site': 'none', Origin: A } })).status, 403);
  const ok = await req('GET', '/pair', { headers: { 'Sec-Fetch-Site': 'none' } }); assert.equal(ok.status, 200); assert.match(ok.buf.toString(), /\d{3} \d{3}/); assert.equal(ok.headers['x-frame-options'], 'DENY');
});
test('everything except health and pairing needs a token', async () => {
  for (const [m, p] of [['GET', '/v1/devices'], ['POST', '/v1/jobs'], ['GET', '/v1/jobs/00000000-0000-4000-8000-000000000000']]) assert.equal((await req(m, p, { headers: { Origin: A } })).status, 401, `${m} ${p}`);
  assert.equal((await req('GET', '/v1/devices', { headers: { Origin: A, Authorization: 'Bearer ' + 'x'.repeat(43) } })).status, 401);
});

/* ── pairing ── */
test('pairing needs a browser origin, a right code, and works once', async () => {
  const code = await codeFromPage();
  assert.equal((await req('POST', '/v1/pair', { body: { code } })).status, 400);                                  // no Origin
  const wrong = await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code: code === '000000' ? '111111' : '000000' } }); assert.equal(wrong.status, 403);
  const good = await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code } }); assert.equal(good.status, 200); assert.ok(good.json.token.length >= 40);
  assert.equal((await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code } })).status, 403);          // the same code again fails
});
test('five wrong codes lock pairing for a minute, even for the right code', async () => {
  for (let i = 0; i < 5; i++) await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code: 'abcdef' } });
  const code = await codeFromPage(); const r = await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code } }); assert.equal(r.status, 429); assert.ok(Number(r.headers['retry-after']) > 0);
  clock += 61_000; const again = await req('POST', '/v1/pair', { headers: { Origin: A }, body: { code: await codeFromPage() } }); assert.equal(again.status, 200);
});
test('a token only works for the site it was issued to, expires, and can be revoked', async () => {
  const t = await pair(A);
  assert.equal((await req('GET', '/v1/devices', { headers: authed(t, A) })).status, 200);
  assert.equal((await req('GET', '/v1/devices', { headers: authed(t, B) })).status, 401);                          // other allowed site, same token
  assert.equal((await req('DELETE', '/v1/pair', { headers: authed(t, A) })).status, 200);
  assert.equal((await req('GET', '/v1/devices', { headers: authed(t, A) })).status, 401);
  const t2 = await pair(A); clock += 9 * 3600 * 1000;                                                                // default lifetime is 8 hours
  assert.equal((await req('GET', '/v1/devices', { headers: authed(t2, A) })).status, 401);
});
test('bad bodies are rejected without crashing', async () => {
  const t = await pair(); assert.equal((await req('POST', '/v1/jobs', { headers: authed(t), body: '{not json' })).status, 400);
  assert.equal((await req('POST', '/v1/jobs', { headers: authed(t), body: Buffer.alloc(40000, 97) })).status, 413);
  assert.equal((await req('GET', '/v1/health')).status, 200);
});

/* ── scanning through the bridge to a (mock) network scanner ── */
test('devices and capabilities are listed in one format', async () => {
  const t = await pair(); const d = await req('GET', '/v1/devices', { headers: authed(t) }); const m = d.json.devices.find((x) => x.id === mockId()); assert.ok(m); assert.equal(m.kind, 'escl');
  const c = await req('GET', `/v1/devices/${encodeURIComponent(m.id)}/capabilities`, { headers: authed(t) }); assert.equal(c.status, 200);
  assert.deepEqual(c.json.sources, ['flatbed', 'feeder']); assert.equal(c.json.duplex, true); assert.deepEqual(c.json.resolutions, [150, 300, 600]); assert.equal(c.json.defaults.dpi, 300);
});
test('flatbed scan returns the scanner image byte for byte, once', async () => {
  const t = await pair(); const r = await scanJob(t, { deviceId: mockId(), source: 'flatbed', color: 'color', dpi: 300 });
  assert.equal(r.job.state, 'done'); assert.equal(r.job.pages.length, 1); assert.match(scanner.state.lastSettings, /<scan:XResolution>300/);
  const pg = await req('GET', `/v1/jobs/${r.id}/pages/1`, { headers: authed(t) }); assert.equal(pg.status, 200); assert.equal(pg.headers['content-type'], 'image/jpeg'); assert.ok(pg.buf.equals(FIX[0]));
  assert.equal((await req('GET', `/v1/jobs/${r.id}/pages/1`, { headers: authed(t) })).status, 404);               // already collected, wiped
});
test('feeder scan returns every page in order', async () => {
  const t = await pair(); const r = await scanJob(t, { deviceId: mockId(), source: 'feeder', color: 'gray', dpi: 150, duplex: true });
  assert.equal(r.job.state, 'done'); assert.equal(r.job.pages.length, 3); assert.match(scanner.state.lastSettings, /Feeder/); assert.match(scanner.state.lastSettings, /<scan:Duplex>true/);
  for (let i = 1; i <= 3; i++) { const pg = await req('GET', `/v1/jobs/${r.id}/pages/${i}`, { headers: authed(t) }); assert.ok(pg.buf.equals(FIX[i - 1]), `page ${i}`); }
  await wait(50); assert.ok(scanner.state.deleted.length > 0, 'the scanner job is closed on the scanner');
});
test('settings the scanner cannot do are refused with a clear message', async () => {
  const t = await pair(); const post = (b) => req('POST', '/v1/jobs', { headers: authed(t), body: { deviceId: mockId(), ...b } });
  const dpi = await post({ dpi: 1200 }); assert.equal(dpi.status, 400); assert.match(dpi.json.error.message, /150, 300, 600/);
  assert.equal((await post({ color: 'sepia' })).status, 400); assert.equal((await post({ source: 'flatbed', duplex: true })).status, 400); assert.equal((await post({ dpi: '300; rm -rf /' })).status, 400);
  assert.equal((await req('POST', '/v1/jobs', { headers: authed(t), body: { deviceId: 'escl:nonexistent' } })).status, 404);
});
test('one person cannot read or cancel another person’s scan', async () => {
  const t1 = await pair(A); const t2 = await pair(B); const r = await scanJob(t1, { deviceId: mockId(), source: 'flatbed', color: 'color', dpi: 300 });
  assert.equal((await req('GET', `/v1/jobs/${r.id}`, { headers: authed(t2, B) })).status, 404); assert.equal((await req('GET', `/v1/jobs/${r.id}/pages/1`, { headers: authed(t2, B) })).status, 404); assert.equal((await req('DELETE', `/v1/jobs/${r.id}`, { headers: authed(t2, B) })).status, 404);
});
test('revoking a connection wipes its scans', async () => {
  const t = await pair(); const r = await scanJob(t, { deviceId: mockId(), source: 'flatbed', color: 'color', dpi: 300 }); const t2 = await pair();
  await req('DELETE', '/v1/pair', { headers: authed(t) }); assert.equal(bridge.jobs.jobs.has(r.id), false); assert.equal((await req('GET', '/v1/devices', { headers: authed(t2) })).status, 200);
});
test('an empty feeder gives a plain instruction', async () => {
  const s2 = await mock.start({ noPaper: true }); const cfg = load({ CSB_NO_PERSIST: '1' }, { port: 0, origins: [A], persist: false, escl: [{ url: s2.url }], sane: false, wia: false }); const b2 = create(cfg, { now }); const p2 = await b2.listen();
  const saved = port; port = p2; try { const t = await pair(A); const r = await scanJob(t, { deviceId: escl.idFor(s2.url), source: 'feeder', color: 'color', dpi: 300 }); assert.equal(r.job.state, 'error'); assert.match(r.job.error.message, /No paper/); } finally { port = saved; await b2.close(); await s2.close(); }
});
test('a busy scanner (503) is waited out, and a cancel stops the scan', async () => {
  const s2 = await mock.start({ busyFirst: true, slow: 400 }); const cfg = load({ CSB_NO_PERSIST: '1' }, { port: 0, origins: [A], persist: false, escl: [{ url: s2.url }], sane: false, wia: false }); const b2 = create(cfg, { now }); const p2 = await b2.listen();
  const saved = port; port = p2; try {
    const t = await pair(A); const id = escl.idFor(s2.url); const s = await req('POST', '/v1/jobs', { headers: authed(t), body: { deviceId: id, source: 'feeder', color: 'color', dpi: 300 } }); assert.equal(s.status, 202);
    assert.equal((await req('POST', '/v1/jobs', { headers: authed(t), body: { deviceId: id, source: 'flatbed', color: 'color', dpi: 300 } })).status, 409);   // one scan per scanner at a time
    await wait(900); await req('DELETE', `/v1/jobs/${s.json.jobId}`, { headers: authed(t) }); assert.equal((await req('GET', `/v1/jobs/${s.json.jobId}`, { headers: authed(t) })).status, 404);
    await wait(300); assert.ok(s2.state.deleted.length > 0, 'cancel closes the job on the scanner');
  } finally { port = saved; await b2.close(); await s2.close(); }
});

/* ── Linux SANE path, against SANE's own virtual test scanner ── */
const haveSane = (async () => (await sane.available()) && (await sane.list()).some((d) => d.dev.startsWith('test:')))();
test('SANE: virtual scanner lists, reports capabilities and scans a flatbed page to a valid JPEG', async (tc) => {
  if (!(await haveSane)) return tc.skip('SANE test backend not available'); const t = await pair(); const d = await req('GET', '/v1/devices', { headers: authed(t) });
  const dev = d.json.devices.find((x) => x.kind === 'sane'); assert.ok(dev); const c = await req('GET', `/v1/devices/${encodeURIComponent(dev.id)}/capabilities`, { headers: authed(t) }); assert.equal(c.status, 200); assert.ok(c.json.sources.includes('flatbed')); assert.ok(c.json.sources.includes('feeder')); assert.ok(c.json.resolutions.includes(300));
  const r = await scanJob(t, { deviceId: dev.id, source: 'flatbed', color: 'color', dpi: 100 }); assert.equal(r.job.state, 'done', JSON.stringify(r.job)); const pg = await req('GET', `/v1/jobs/${r.id}/pages/1`, { headers: authed(t) });
  assert.equal(pg.headers['content-type'], 'image/jpeg'); assert.equal(pg.buf[0], 0xff); assert.equal(pg.buf[1], 0xd8);
});
test('SANE: the document feeder delivers several pages and leaves no temporary files', async (tc) => {
  if (!(await haveSane)) return tc.skip('SANE test backend not available'); const before = fs.readdirSync(require('node:os').tmpdir()).filter((f) => f.startsWith('csb-')).length;
  const t = await pair(); const dev = (await req('GET', '/v1/devices', { headers: authed(t) })).json.devices.find((x) => x.kind === 'sane'); const r = await scanJob(t, { deviceId: dev.id, source: 'feeder', color: 'gray', dpi: 75 });
  assert.equal(r.job.state, 'done', JSON.stringify(r.job)); assert.ok(r.job.pages.length >= 2, `pages: ${r.job.pages.length}`); for (const p of r.job.pages) assert.equal(p.mime, 'image/jpeg');
  assert.equal(fs.readdirSync(require('node:os').tmpdir()).filter((f) => f.startsWith('csb-')).length, before, 'temporary scan folder removed');
});

/* ── adding a network scanner by address ── */
test('a local scanner can be added by a bare address, is checked, remembered, and listed', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'csb-cfg-')); const cfg = load({ CSB_STATE_DIR: dir }, { port: 0, origins: [A], persist: true, escl: [], sane: false, wia: false });
  const b2 = create(cfg, { now }); const p2 = await b2.listen(); const saved = port; port = p2;
  try {
    const t = await pair(A); assert.equal((await req('GET', '/v1/devices', { headers: authed(t) })).json.devices.length, 0);
    const host = new URL(scanner.url).host;                                                                               // 127.0.0.1:port, no scheme, no path
    const r = await req('POST', '/v1/devices/escl', { headers: authed(t), body: { address: host } }); assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.device.name, 'Mock AirScan 3000'); assert.equal(r.json.device.connection, 'network');
    assert.equal((await req('GET', '/v1/devices', { headers: authed(t) })).json.devices.length, 1);
    const again = await req('POST', '/v1/devices/escl', { headers: authed(t), body: { address: `http://${host}/eSCL` } }); assert.equal(again.status, 200); assert.equal((await req('GET', '/v1/devices', { headers: authed(t) })).json.devices.length, 1);
    const saved2 = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')); assert.equal(saved2.escl.length, 1); if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'config.json')).mode & 0o777, 0o600); // Windows has no Unix permission bits
    const s = await scanJob(t, { deviceId: r.json.device.id, source: 'flatbed', color: 'color', dpi: 300 }); assert.equal(s.job.state, 'done');
    await b2.close(); const cfg2 = load({ CSB_STATE_DIR: dir }, { port: 0, origins: [A], persist: true, sane: false, wia: false }); assert.equal(cfg2.escl.length, 1, 'remembered after a restart');
  } finally { port = saved; try { await b2.close(); } catch { /* closed */ } }
});
test('adding a scanner refuses internet addresses, bad input and things that are not scanners', async () => {
  const t = await pair(A); const add = (address) => req('POST', '/v1/devices/escl', { headers: authed(t), body: { address } });
  for (const a of ['93.184.216.34', 'http://8.8.8.8/eSCL', 'https://1.1.1.1']) { const r = await add(a); assert.equal(r.status, 400, a); assert.equal(r.json.error.code, 'not_local', a); }
  for (const a of ['', 'two words', 'http://user:pass@127.0.0.1/', 'x'.repeat(300)]) assert.equal((await add(a)).status, 400, JSON.stringify(a));
  const closed = await add('127.0.0.1:1'); assert.equal(closed.status, 502); assert.match(closed.json.error.message, /No scanner answered/);
  assert.equal((await req('POST', '/v1/devices/escl', { headers: { Origin: A }, body: { address: '127.0.0.1' } })).status, 401);   // needs a token
});
