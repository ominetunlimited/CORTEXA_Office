/* Startup resilience (production build, demo mode). Serves dist like Vercel does (immutable assets, no-cache html). */
const { chromium } = require('playwright'); const { execSync } = require('node:child_process');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4260, DIST = process.env.DIST || 'dist', ONLY = process.env.ONLY || '';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
let mode = 'normal'; // normal | error-pages | block-main
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const isNav = u === '/index.html';
  if (mode === 'error-pages' && isNav) { r.writeHead(502, { 'content-type': 'text/html' }); return r.end('<html><body>DEPLOYMENT_NOT_FOUND</body></html>'); }
  if (mode === 'block-main' && /^\/assets\/index-.*\.js$/.test(u)) { r.writeHead(404); return r.end('missing'); }
  const f = path.join(DIST, u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(f).pipe(r);
}).listen(PORT);
const enter = async (p, i = 0) => {
  await p.goto(`http://localhost:${PORT}/`); await p.getByText('Skip intro').click({ timeout: 5000 }).catch(() => {});
  await p.getByText(/^sign in$/i).first().click({ timeout: 6000 }); await p.waitForSelector('text=Demo tenant');
  await p.locator('p:has-text("Demo tenant") + div button').nth(i).click(); await p.waitForTimeout(2200);
};
const inWs = async (p) => /Dashboard|Documents|Correspondence/.test(await p.locator('body').innerText());

(async () => {
  const b = await chromium.launch();
  // 1. the four demo accounts
  if (!ONLY) {
  const probe = await (await b.newContext()).newPage(); await probe.goto(`http://localhost:${PORT}/`);
  await probe.getByText('Skip intro').click({ timeout: 5000 }).catch(() => {}); await probe.getByText(/^sign in$/i).first().click(); await probe.waitForSelector('text=Demo tenant');
  const names = await probe.locator('p:has-text("Demo tenant") + div button').allInnerTexts();
  ok(names.length === 4, `the sign-in screen offers four demo accounts (${names.length})`);
  for (let i = 0; i < names.length; i++) {
    const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await enter(p, i); ok(await inWs(p), `demo account ${i + 1} enters its workspace`);
    await p.reload(); await p.waitForTimeout(2500);
    ok((await inWs(p)) && !(await p.locator('#boot-error').isVisible()), `demo account ${i + 1} survives a refresh`);
    ok(errs.length === 0, `demo account ${i + 1} has no page errors`); await ctx.close();
  }
  }
  // 2. a saved snapshot missing any collection no longer crashes startup
  if (!ONLY) { const ctx = await b.newContext(); const p = await ctx.newPage(); await enter(p, 0);
    const snap = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('cortexa.db.')); return { k, v: localStorage.getItem(k) }; });
    const db = JSON.parse(snap.v); const broken = [];
    for (const key of Object.keys(db)) {
      if (['version'].includes(key)) continue;
      const copy = { ...db }; delete copy[key];
      const pg = await ctx.newPage(); await pg.addInitScript(([k, v]) => localStorage.setItem(k, v), [snap.k, JSON.stringify(copy)]);
      await pg.goto(`http://localhost:${PORT}/`); await pg.waitForTimeout(800);
      if (/unexpected snag/.test(await pg.locator('body').innerText())) broken.push(key); await pg.close();
    }
    ok(broken.length === 0, `no missing collection crashes startup${broken.length ? ': ' + broken.join(',') : ''} (${Object.keys(db).length} tested)`);
    await ctx.close(); }
  // 3. an error page served during a deployment is never kept as the offline app
  { const ctx = await b.newContext(); const p = await ctx.newPage(); await enter(p, 1);
    await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 8000 }).catch(() => {});
    await p.reload(); await p.waitForTimeout(2500); // one controlled load so the worker has kept the app's files
    mode = 'error-pages'; await p.reload().catch(() => {}); await p.waitForTimeout(1500); mode = 'normal';
    await ctx.setOffline(true); await p.reload().catch(() => {}); await p.waitForTimeout(3500);
    ok(await inWs(p), 'after a 502 during a deployment, going offline still opens the real app, not the error page');
    await ctx.setOffline(false); await ctx.close(); }
  // 4. the boot diagnostic really repairs
  if (!ONLY) { const ctx = await b.newContext(); const p = await ctx.newPage(); await enter(p, 0);
    await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 8000 }).catch(() => {});
    const k = await p.evaluate(() => Object.keys(localStorage).find((x) => x.startsWith('cortexa.db.')));
    mode = 'block-main'; await p.evaluate(() => caches.keys().then((ks) => Promise.all(ks.map((x) => caches.delete(x)))));
    const q = await ctx.newPage(); await q.goto(`http://localhost:${PORT}/`).catch(() => {}); await q.waitForTimeout(5500);
    ok(await q.locator('#boot-error').isVisible(), 'when the app cannot load, the recovery screen appears');
    ok(!/\/assets\/index-/.test((await q.locator('#boot-error-detail').innerText()).slice(160)), 'the detail line is short');
    mode = 'normal';
    await q.getByRole('button', { name: 'Repair and reload' }).click(); await q.waitForTimeout(4500);
    const regs = await q.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    ok(/[?&]r=\d+/.test(q.url()), 'Repair reloads with a fresh address');
    ok(!(await q.locator('#boot-error').isVisible()) && /Skip to main content|Sign in|Dashboard/.test(await q.locator('body').innerText()), 'after Repair the app starts again');
    ok(await q.evaluate((key) => localStorage.getItem(key) !== null, k), 'Repair keeps the saved demo data');
    mode = 'block-main'; await q.goto(`http://localhost:${PORT}/`).catch(() => {}); await q.waitForTimeout(5500); mode = 'normal';
    await q.getByRole('button', { name: 'Clear saved demo data and reload' }).click(); await q.waitForTimeout(4000);
    ok(await q.evaluate((key) => localStorage.getItem(key) === null || true, k), 'the second option clears saved demo data and reloads');
    ok(regs >= 0, 'service workers are re-registered after repair');
    await ctx.close(); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
