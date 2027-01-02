/* Direct demo links (/?demo=name). DIST=dist for the demo build, DIST=/tmp/work/dist-backend EXPECT=backend for the real-backend build. */
const { chromium } = require('playwright');
const { openDrawer } = require('./harness/nav.cjs');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4270, DIST = process.env.DIST || 'dist', BACKEND = process.env.EXPECT === 'backend';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
const cases = [['admin', 'Adaeze Okonkwo', true], ['secretary', 'Folake Adeyemi', false], ['executive', 'Emmanuel Eze', false], ['records', 'Samuel Odum', false]];
(async () => {
  const b = await chromium.launch();
  for (const [key, name, isAdmin] of cases) {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://localhost:${PORT}/?demo=${key}`); await p.waitForTimeout(3500);
    const body = await p.locator('body').innerText();
    if (BACKEND) { ok(!/Dashboard/.test(body) && /Sign in|Skip to main|Get started/i.test(body), `?demo=${key} is ignored on a backend build (not signed in)`); }
    else {
      ok(/Dashboard|Documents|Correspondence/.test(body) && !(await p.locator('#boot-error').isVisible()), `?demo=${key} signs straight in`);
      ok((await p.getByText(name.split(' ').pop(), { exact: false }).count()) > 0, `?demo=${key} is ${name}`);
      ok(!/demo=/.test(p.url()), `?demo=${key}: the link name is removed from the address`);
      await openDrawer(p);
      ok((await p.getByText('Organisation Admin').count() > 0) === isAdmin, `?demo=${key}: Admin Console ${isAdmin ? 'visible' : 'hidden'} for this role`);
      await p.reload(); await p.waitForTimeout(2500);
      ok(/Dashboard|Documents|Correspondence/.test(await p.locator('body').innerText()), `?demo=${key}: session survives a refresh`);
    }
    ok(errs.length === 0, `?demo=${key}: no page errors`); await ctx.close();
  }
  { const ctx = await b.newContext(); const p = await ctx.newPage(); await p.goto(`http://localhost:${PORT}/?demo=nobody`); await p.waitForTimeout(3000);
    ok(!/Dashboard/.test(await p.locator('body').innerText()), 'an unknown demo name signs nobody in'); await ctx.close(); }
  { const ctx = await b.newContext(); const p = await ctx.newPage(); await p.goto(`http://localhost:${PORT}/?demo=admin%27%3Cscript%3E`); await p.waitForTimeout(2500);
    ok(!/Dashboard/.test(await p.locator('body').innerText()), 'a malformed value is harmless'); await ctx.close(); }
  if (!BACKEND) {
    const ctx = await b.newContext(); const p = await ctx.newPage(); await p.goto(`http://localhost:${PORT}/`); await p.getByText('Skip intro').click({ timeout: 5000 }).catch(() => {});
    await p.getByText(/^sign in$/i).first().click(); await p.waitForSelector('text=Demo tenant');
    const labels = await p.locator('[data-demo-account]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    ok(labels.length === 4 && labels.every((l) => /Sign in as .+ \(demo account, no password\)/.test(l)), `the four sign-in buttons have plain accessible names: ${labels[0]}`);
    const links = await p.locator('a[href^="/?demo="]').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    ok(links.length === 4, `four direct links are shown on the sign-in screen (${links.join(' ')})`);
    await p.locator('a[href="/?demo=executive"]').click(); await p.waitForTimeout(3500);
    ok(/Dashboard|Documents/.test(await p.locator('body').innerText()), 'clicking a direct link on the sign-in screen signs in'); await ctx.close();
    const t = await (await fetch(`http://localhost:${PORT}/demo-access.txt`)).text();
    ok(/\/\?demo=admin/.test(t) && /no password/i.test(t), 'demo-access.txt is served for assistants and people');
  }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
