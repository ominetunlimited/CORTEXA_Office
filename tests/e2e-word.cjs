/* CORTEXA Word in the demonstration build: create, type, save, close, reopen.
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/e2e-word.cjs */
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4281, DIST = process.env.DIST || 'dist';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1500);
  await p.getByRole('button', { name: 'New Word document' }).click();
  const dlg = p.getByRole('dialog', { name: 'CORTEXA Word' });
  const area = dlg.locator('.ProseMirror').first();
  await area.waitFor({ timeout: 15000 }); ok(true, 'a new document opens in the editor');
  await p.waitForTimeout(800); ok(await dlg.getByText('Unsaved changes').count() === 0, 'a new document is not marked as changed before any typing');
  await area.click(); await p.keyboard.type('Quarterly budget review for the board.');
  await p.keyboard.press('Control+s'); await p.waitForTimeout(2000);
  ok(await p.getByText(/Document saved/).count() > 0, 'Ctrl+S saves and says so');
  await dlg.getByRole('button', { name: 'Close editor', exact: true }).first().click(); await p.waitForTimeout(800);
  ok(await dlg.count() === 0, 'the editor closes');
  await p.getByText('Untitled').first().click(); await p.waitForTimeout(1000);
  await p.getByRole('button', { name: 'Open in Word' }).click();
  await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  ok((await area.innerText()).includes('Quarterly budget review'), 'the saved text is there when reopened');
  ok(await dlg.getByText('Unsaved changes').count() === 0, 'reopening does not mark it as changed');
  ok(await dlg.getByText(/Retention:/).count() === 0, 'no invented retention period is shown');
  // ---- a spreadsheet: create, type, save, reopen
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3000);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'New spreadsheet' }).click();
  const sheet = p.getByRole('dialog', { name: /CORTEXA Sheet/ });
  await sheet.waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  await sheet.locator('td').nth(1).dblclick(); await p.keyboard.type('4200'); await p.keyboard.press('Enter');
  await p.keyboard.press('Control+s'); await p.waitForTimeout(2000);
  ok(await p.getByText(/Workbook saved/).count() > 0, 'a spreadsheet saves and says so');
  await p.screenshot({ path: process.env.SHOT2 || '/tmp/sheet.png' });
  await sheet.getByRole('button', { name: /Close/ }).first().click(); await p.waitForTimeout(1000);
  await p.getByText('Untitled spreadsheet').first().click(); await p.waitForTimeout(800);
  await p.getByRole('button', { name: /Open in Sheet/ }).click();
  await sheet.waitFor({ timeout: 15000 }); await p.waitForTimeout(1000);
  ok((await sheet.innerText()).includes('4200') || (await sheet.innerText()).includes('4,200'), 'the saved cell is there when reopened');
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  await p.screenshot({ path: process.env.SHOT || '/tmp/word.png' });
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
