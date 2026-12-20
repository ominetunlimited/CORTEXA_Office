'use strict';
/* Smoke test for the packaged program: node test/packaged-smoke.cjs [path-to-program]
   Starts the program, pairs, adds a mock network scanner, scans glass and feeder, and checks the images arrive byte for byte. Works on Windows, Mac and Linux. */
const { spawn, execFileSync } = require('node:child_process'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const mock = require('./mock-escl.cjs');
const bin = path.resolve(process.argv[2] || path.join(__dirname, '..', 'out', 'cortexa-scan-bridge' + (process.platform === 'win32' ? '.exe' : '')));
const ORIGIN = 'https://office.example.org'; const PORT = 47761 + Math.floor(Math.random() * 100) * 5;
const FIX = [1, 2, 3].map((i) => fs.readFileSync(path.join(__dirname, 'fixtures', `page${i}.jpg`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0; const pass = (m) => { ok++; console.log('PASS ' + m); };

(async () => {
  assert.ok(fs.existsSync(bin), `program not found: ${bin}`);
  assert.match(execFileSync(bin, ['--version']).toString().trim(), /^\d+\.\d+\.\d+/); pass('--version works with no Node installed');
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-smoke-')); const scanner = await mock.start({});
  const env = { ...process.env, CSB_STATE_DIR: state, CSB_SANE: '0', CSB_WIA: '0' };
  const child = spawn(bin, ['--origin', ORIGIN, '--port', String(PORT)], { env, stdio: 'ignore' });
  try {
    let health = null; for (let i = 0; i < 50 && !health; i++) { try { health = await (await fetch(`http://127.0.0.1:${PORT}/v1/health`)).json(); } catch { await wait(200); } }
    assert.ok(health && health.ok, 'bridge did not start'); pass('starts and answers health');
    const out = execFileSync(bin, ['pair', '--no-open', '--port', String(PORT)], { env }).toString(); const m = /(\d{3}) (\d{3})/.exec(out); assert.ok(m, out); pass('the pair command prints a code');
    const H = { Origin: ORIGIN }; const base = `http://127.0.0.1:${PORT}`;
    const pr = await fetch(`${base}/v1/pair`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: m[1] + m[2], deviceName: 'smoke' }) }); assert.equal(pr.status, 200); const token = (await pr.json()).token; pass('pairs with that code');
    const A = { ...H, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const add = await fetch(`${base}/v1/devices/escl`, { method: 'POST', headers: A, body: JSON.stringify({ address: new URL(scanner.url).host }) }); assert.equal(add.status, 201); const dev = (await add.json()).device; pass('adds a network scanner by address');
    for (const [source, count] of [['flatbed', 1], ['feeder', 3]]) {
      const j = await (await fetch(`${base}/v1/jobs`, { method: 'POST', headers: A, body: JSON.stringify({ deviceId: dev.id, source, color: 'color', dpi: 300 }) })).json();
      let job; for (let i = 0; i < 100; i++) { job = await (await fetch(`${base}/v1/jobs/${j.jobId}`, { headers: A })).json(); if (job.state !== 'scanning') break; await wait(50); }
      assert.equal(job.state, 'done'); assert.equal(job.pages.length, count);
      for (let n = 1; n <= count; n++) { const pg = Buffer.from(await (await fetch(`${base}/v1/jobs/${j.jobId}/pages/${n}`, { headers: A })).arrayBuffer()); assert.ok(pg.equals(FIX[n - 1]), `${source} page ${n}`); }
      pass(`${source} scan returns ${count} page${count > 1 ? 's' : ''}, byte for byte`);
    }
    const cfg = JSON.parse(fs.readFileSync(path.join(state, 'config.json'), 'utf8')); assert.equal(cfg.escl.length, 1); pass('the added scanner is remembered in config.json');
    console.log(`SMOKE ${ok} checks passed (${process.platform})`);
  } finally { child.kill(); await scanner.close(); fs.rmSync(state, { recursive: true, force: true }); }
})().catch((e) => { console.error('SMOKE FAILED:', e.message); process.exit(1); });
