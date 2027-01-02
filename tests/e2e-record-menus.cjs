/* Right-click and keyboard menus on records across the app (demonstration build).
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/e2e-record-menus.cjs */
const { chromium, devices } = require('playwright');
const { openDrawer, openModule } = require('./harness/nav.cjs');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4285, DIST = process.env.DIST || 'dist', SHOTS = process.env.SHOTS || '/tmp';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.mjs': 'application/javascript' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const menu = p.getByRole('menu');
  const home = async () => { await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500); await p.getByRole('button', { name: 'Skip intro' }).click({ timeout: 500 }).catch(() => {}); };
  const go = async (label) => {
    await home();
    await openDrawer(p);
    if (!(await p.locator('nav[aria-label="Workspace modules"]').getByText(label, { exact: true }).count())) return false;
    await openModule(p, label); await p.waitForTimeout(1200); return true;
  };
  await home();
  await openDrawer(p);
  const labels = (await p.locator('nav[aria-label="Workspace modules"] button').allTextContents()).map((t) => t.split('\n')[0].trim()).filter(Boolean);
  console.log('screens:', labels.join(', '));
  for (const label of labels) {
    if (!(await go(label))) continue;
    const record = p.locator('main [data-record]:visible').first();
    if (!(await record.count())) { console.log(`     (${label}: no records marked on the first view)`); continue; }
    const name = await record.getAttribute('data-record');
    await record.click({ button: 'right', position: { x: 12, y: 12 } }); await p.waitForTimeout(200);
    const text = (await menu.count()) ? await menu.innerText() : '';
    ok(!!text && /Open|Copy/.test(text), `${label}: right-click on "${name.slice(0, 40)}" offers ${text.split('\n').filter(Boolean).slice(1).join(' / ').slice(0, 110)}`);
    await p.keyboard.press('Escape');
  }

  await go('Documents');
  const row = p.locator('tr[data-record]').first(); const ref = await row.getAttribute('data-ref');
  await row.click({ button: 'right' }); await p.screenshot({ path: `${SHOTS}/menu-record.png` });
  await menu.getByRole('menuitem', { name: 'Copy reference' }).click(); await p.waitForTimeout(300);
  ok((await p.evaluate(() => navigator.clipboard.readText())) === ref, 'copies the reference number of the record clicked');
  await row.focus(); await p.keyboard.press('Shift+F10'); await p.waitForTimeout(200);
  ok(await menu.count() === 1, 'a focused row opens its menu from the keyboard');
  await menu.getByRole('menuitem', { name: 'Open', exact: true }).click(); await p.waitForTimeout(800);
  ok(await p.getByText('Minutes and instructions').count() > 0 || await p.getByText(ref).count() > 0 && await p.locator('tr[data-record]').count() === 0, 'Open opens that record');
  await go('Documents');
  await p.locator('tr[data-record]').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(800);
  ok(await p.getByText('Minutes and instructions').count() > 0, 'Enter opens a focused row');
  await home();
  await p.locator('main h1, main h2').first().click({ button: 'right' }).catch(() => {});
  ok(await menu.count() === 0, 'right-click away from a record leaves the browser menu alone');

  // ---- a phone: press and hold a record
  const phone = await (await b.newContext({ ...devices['Pixel 7'] })).newPage(); phone.on('pageerror', (e) => errs.push(e.message));
  await phone.goto(`http://localhost:${PORT}/?demo=admin`); await phone.waitForTimeout(3500);
  await phone.getByRole('button', { name: 'Skip intro' }).click({ timeout: 1000 }).catch(() => {}); await phone.waitForTimeout(800);
  await phone.getByRole('button', { name: 'Tasks', exact: true }).last().click(); await phone.waitForTimeout(1200);
  const card = phone.locator('main [data-record]:visible').first(); await card.scrollIntoViewIfNeeded(); const r = await card.boundingBox();
  const cdp = await phone.context().newCDPSession(phone);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] });
  await phone.waitForTimeout(900);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.waitForTimeout(500);
  ok(await phone.getByRole('menu').count() === 1, 'long-press on a record opens its menu');
  ok(await phone.getByRole('dialog').count() === 0, 'and lifting the finger does not also open the record');

  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
