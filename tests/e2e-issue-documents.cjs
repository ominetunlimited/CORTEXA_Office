/* Issue documents (Stage 11A) on the demo build: DIST=dist NODE_PATH=$(npm root -g) node tests/e2e-issue-documents.cjs */
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const PORT = 4271, DIST = process.env.DIST || 'dist';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/mock\.supabase|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500);
  await p.locator('aside nav').getByText('Finance', { exact: true }).first().click();
  await p.getByRole('tab', { name: /Issue documents/ }).click().catch(async () => { await p.getByText('Issue documents').first().click(); });
  await p.waitForSelector('text=What are you issuing?');
  ok(true, 'Finance has an Issue documents tab');
  ok((await p.locator('[role=radio]').count()) >= 13 + 10, 'thirteen document types and ten designs are offered');
  await p.getByRole('radio', { name: /Receipt Confirm that a payment/ }).click();
  ok(await p.locator('[role=radio][aria-checked=true]').first().innerText().then((t) => /Receipt/.test(t)), 'Receipt is selected');
  ok((await p.getByRole('radio', { name: /Paid stamp/ }).count()) === 1 && (await p.getByRole('radio', { name: /Classic Logo left/ }).count()) === 0, 'receipt designs replace invoice designs');
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'Download is disabled until the form is complete');
  await p.getByLabel('Client name').fill('Ọlámidé Adéyẹmi');
  await p.getByLabel('Line 1 description').fill('School fees, first term');
  await p.getByLabel('Line 1 unit price').fill('12,500');
  await p.waitForTimeout(400);
  ok(await p.getByText('₦12,500.00').first().isVisible(), 'the total is shown in the organisation currency');
  ok(await p.getByText('Twelve thousand, five hundred naira only').first().isVisible(), 'the amount is written in words');
  await p.getByLabel('Document language').selectOption('fr'); await p.waitForTimeout(400);
  ok(await p.getByText('12 500,00 ₦').first().isVisible(), 'French shows the amount with French grouping and the naira symbol');
  ok(await p.getByText('Douze mille cinq cents naira').first().isVisible(), 'the amount is written in French');
  const [dlf] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.getByRole('button', { name: /Download PDF/ }).click()]);
  /* headless Chromium reports 'download' for any non-ASCII blob file name, so the name itself is not asserted here */
  ok(fs.readFileSync(await dlf.path()).slice(0, 5).toString() === '%PDF-', 'the French document downloads as a PDF');
  await p.getByLabel('Document language').selectOption('en'); await p.waitForTimeout(300);
  await p.getByLabel('Line 1 unit price').fill('12x');
  ok(await p.getByRole('alert').first().innerText().then((t) => /price must be an amount/.test(t)), 'a bad price is explained in plain words');
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'a bad price blocks download');
  await p.getByLabel('Line 1 unit price').fill('12,500');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.getByRole('button', { name: /Download PDF/ }).click()]);
  const file = await dl.path(); const bytes = fs.readFileSync(file);
  ok(/^Receipt .*\.pdf$/.test(dl.suggestedFilename()), `downloaded as ${dl.suggestedFilename()}`);
  ok(bytes.slice(0, 5).toString() === '%PDF-', 'the file is a PDF');
  const pdf = await PDFDocument.load(bytes); const { width, height } = pdf.getPage(0).getSize();
  ok(Math.abs(width - 419.53) < 0.1 && Math.abs(height - 595.28) < 0.1, `the page is A5 (${width.toFixed(1)} x ${height.toFixed(1)} pt)`);
  await p.getByRole('button', { name: /File in Documents/ }).click(); await p.waitForTimeout(1500);
    await p.locator('aside nav').getByText('Documents', { exact: true }).first().click(); await p.waitForTimeout(1500);
  ok((await p.getByText(/Receipt .*: Ọlámidé Adéyẹmi/).count()) > 0, 'the receipt now appears in Documents');
  ok(errs.length === 0, `no page errors ${errs.join(' | ').slice(0, 200)}`);
  await ctx.close();
  /* a phone-sized screen */
  const m = await b.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }); const q = await m.newPage();
  await q.goto(`http://localhost:${PORT}/?demo=admin`); await q.waitForTimeout(3500);
  await q.goto(`http://localhost:${PORT}/?demo=admin`); await q.waitForTimeout(500);
  await q.evaluate(() => { const m = document.querySelector('button[aria-label="Open menu"]'); m && m.click(); }); await q.waitForTimeout(400);
  await q.locator('aside nav').getByText('Finance', { exact: true }).first().click(); await q.waitForTimeout(400);
  await q.getByText('Issue documents').first().click(); await q.waitForSelector('text=What are you issuing?');
  const over = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 1, `no sideways scrolling on a 360 px phone (overflow ${over}px)`);
  await m.close(); await b.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
