'use strict';
/* CORTEXA Scan Bridge: local HTTP API for the browser. Listens on 127.0.0.1 only.
   Defences, in order: loopback bind, Host check (stops DNS rebinding), exact origin allowlist, pairing code, origin-bound
   expiring tokens, input checks against device capabilities, one-time page download, no document content in logs. */
const http = require('node:http'); const path = require('node:path'); const crypto = require('node:crypto');
const { Auth } = require('./auth.cjs'); const { Devices } = require('./devices.cjs'); const { Jobs } = require('./jobs.cjs');
const VERSION = '0.1.0-spike'; const PROTOCOL = 1; const MAX_BODY = 16 * 1024;

function create(cfg, { log = () => undefined, now = () => Date.now() } = {}) {
  const auth = new Auth({ tokenHours: cfg.tokenHours, stateFile: cfg.persist ? path.join(cfg.stateDir, 'sessions.json') : null, now });
  const devices = new Devices(cfg); const jobs = new Jobs({ now }); const instanceId = crypto.randomBytes(8).toString('hex');
  let port = 0;

  const originOk = (o) => cfg.origins.includes(o) || (cfg.dev && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
  const hostOk = (h) => !!h && (h === `127.0.0.1:${port}` || h === `localhost:${port}`);

  function send(res, status, body, extra = {}) {
    const isBuf = Buffer.isBuffer(body); const data = isBuf ? body : Buffer.from(JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': isBuf ? (extra['Content-Type'] || 'application/octet-stream') : 'application/json; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(data);
  }
  const fail = (res, status, error, message, extra) => send(res, status, { error: { code: error, message } }, extra);
  const readBody = (req) => new Promise((resolve, reject) => {
    let n = 0; let over = false; const ch = [];
    req.on('data', (c) => { if (over) return; n += c.length; if (n > MAX_BODY) { over = true; ch.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); } else ch.push(c); }); // keep draining so the reply can be delivered
    req.on('end', () => { if (over) return; try { resolve(ch.length ? JSON.parse(Buffer.concat(ch).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
    req.on('error', reject);
  });

  const handler = async (req, res) => {
    const origin = req.headers.origin; const url = new URL(req.url, 'http://x'); const p = url.pathname;
    if (!hostOk(req.headers.host)) return fail(res, 403, 'bad_host', 'This address is not allowed. Use http://127.0.0.1.');
    const cors = {};
    if (origin) {
      if (!originOk(origin)) return fail(res, 403, 'origin_not_allowed', 'This website is not on the list of sites allowed to use the scanner bridge. Ask your administrator to add it.');
      Object.assign(cors, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Private-Network': 'true' });
    }
    if (req.method === 'OPTIONS') return send(res, 204, Buffer.alloc(0), { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '120' });

    /* the pairing page: only when the person opened it themselves, never inside another site */
    if (p === '/pair' && req.method === 'GET') {
      const site = req.headers['sec-fetch-site'];
      if (origin || !(site === 'none' || site === 'same-origin')) return send(res, 403, Buffer.from('Open this page yourself in your browser address bar. It cannot be shown inside another website.'), { 'Content-Type': 'text/plain; charset=utf-8' });
      const c = auth.currentCode(); const spaced = c.value.slice(0, 3) + ' ' + c.value.slice(3);
      const html = `<!doctype html><meta charset="utf-8"><title>CORTEXA Scan Bridge</title><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;max-width:30rem;margin:4rem auto;padding:0 1rem"><h1>CORTEXA Scan Bridge</h1><p>Enter this code in CORTEXA Scan to connect this computer's scanners.</p><p style="font-size:3rem;letter-spacing:.2em;font-weight:700">${spaced}</p><p>The code works once and expires in five minutes. Reload this page for the current code.</p></body>`;
      return send(res, 200, Buffer.from(html), { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" , ...cors });
    }

    if (p === '/v1/health' && req.method === 'GET') return send(res, 200, { ok: true, name: 'CORTEXA Scan Bridge', version: VERSION, protocol: PROTOCOL, instanceId, os: process.platform }, cors);

    try {
      if (p === '/v1/pair' && req.method === 'POST') {
        const b = await readBody(req); const r = auth.pair(origin, b.code, b.deviceName);
        if (!r.ok) return fail(res, r.status, r.error, r.message, { ...cors, ...(r.retryAfter ? { 'Retry-After': String(r.retryAfter) } : {}) });
        log('paired', origin); return send(res, 200, { token: r.token, expiresAt: r.expiresAt, instanceId }, cors);
      }
      const sess = auth.verify(req.headers.authorization, origin);
      if (!sess) return fail(res, 401, 'not_paired', 'This browser is not connected to the scanner bridge yet, or the connection has expired. Connect again with a new code.', cors);

      if (p === '/v1/pair' && req.method === 'DELETE') { jobs.purgeOwner(sess.hash); auth.revoke(sess.hash); return send(res, 200, { ok: true }, cors); }
      if (p === '/v1/devices' && req.method === 'GET') return send(res, 200, { devices: await devices.refresh() }, cors);
      if (p === '/v1/devices/escl' && req.method === 'POST') {
        const b = await readBody(req);
        try { const d = await devices.addEscl(b.address, b.name); log('scanner added', 'network'); return send(res, d.existed ? 200 : 201, { device: { id: d.id, name: d.name, kind: d.kind, connection: d.connection } }, cors); }
        catch (e) { const st = e.code === 'not_a_scanner' ? 502 : 400; return fail(res, st, e.code || 'bad_address', e.message, cors); }
      }
      let m = /^\/v1\/devices\/([^/]+)\/capabilities$/.exec(p);
      if (m && req.method === 'GET') {
        const dev = await devices.get(decodeURIComponent(m[1])); if (!dev) return fail(res, 404, 'no_device', 'That scanner is no longer available. Refresh the list.', cors);
        try { return send(res, 200, await devices.capabilities(dev), cors); } catch (e) { return fail(res, 502, 'scanner_unreachable', e.message || 'The scanner could not be reached. Check that it is on and connected.', cors); }
      }
      if (p === '/v1/jobs' && req.method === 'POST') {
        const b = await readBody(req); const dev = await devices.get(String(b.deviceId || '')); if (!dev) return fail(res, 404, 'no_device', 'That scanner is no longer available. Refresh the list.', cors);
        if (jobs.busy(dev.id)) return fail(res, 409, 'busy', 'This scanner is already scanning. Wait for it to finish.', cors);
        let cap; try { cap = await devices.capabilities(dev); } catch (e) { return fail(res, 502, 'scanner_unreachable', e.message || 'The scanner could not be reached.', cors); }
        const c = devices.check(cap, b); if (c.error) return fail(res, 400, 'bad_settings', c.error, cors);
        const job = jobs.start({ deviceId: dev.id, ownerHash: sess.hash, opts: { ...c.opts, caps: dev.caps }, backend: devices.backendFor(dev) });
        log('job started', dev.kind); return send(res, 202, { jobId: job.id }, cors);
      }
      m = /^\/v1\/jobs\/([0-9a-f-]{36})(?:\/pages\/(\d+))?$/.exec(p);
      if (m) {
        const job = jobs.get(m[1], sess.hash); if (!job) return fail(res, 404, 'no_job', 'That scan is no longer available.', cors);
        if (req.method === 'GET' && !m[2]) return send(res, 200, jobs.view(job), cors);
        if (req.method === 'GET' && m[2]) { const pg = jobs.take(job, Number(m[2])); if (!pg) return fail(res, 404, 'no_page', 'That page has already been collected or does not exist.', cors); return send(res, 200, pg.buf, { ...cors, 'Content-Type': pg.mime }); }
        if (req.method === 'DELETE' && !m[2]) { jobs.cancel(job); return send(res, 200, { ok: true }, cors); }
      }
      return fail(res, 404, 'not_found', 'Unknown request.', cors);
    } catch (e) { return fail(res, e.status || 500, e.status === 413 ? 'too_large' : e.status === 400 ? 'bad_request' : 'internal', e.status ? 'The request was not valid.' : 'Something went wrong inside the bridge.', { ...cors, ...(e.status === 413 ? { Connection: 'close' } : {}) }); }
  };

  const server = http.createServer((req, res) => { handler(req, res).catch(() => { try { fail(res, 500, 'internal', 'Something went wrong inside the bridge.'); } catch { /* connection gone */ } }); });
  server.headersTimeout = 10000; server.requestTimeout = 60000;

  /** Listens on the first free port in the range. Returns the port. */
  const listen = async () => {
    const tries = cfg.port === 0 ? [0] : Array.from({ length: cfg.portSpan }, (_, i) => cfg.port + i);
    for (const t of tries) {
      const ok = await new Promise((resolve) => { const onErr = (e) => { server.removeListener('listening', onOk); resolve(e.code === 'EADDRINUSE' ? false : Promise.reject(e)); }; const onOk = () => { server.removeListener('error', onErr); resolve(true); }; server.once('error', onErr); server.once('listening', onOk); server.listen(t, '127.0.0.1'); });
      if (ok) { port = server.address().port; return port; }
    }
    throw new Error(`Ports ${cfg.port} to ${cfg.port + cfg.portSpan - 1} are all in use. Close the other copy of the bridge and try again.`);
  };
  return { server, listen, auth, devices, jobs, instanceId, close: () => new Promise((r) => { jobs.close(); server.close(() => r()); server.closeAllConnections?.(); }), get port() { return port; } };
}
module.exports = { create, VERSION, PROTOCOL };
