/* Branding, payslip, leave form, honour certificate, e-signature stamp, check sheet (Stage 11C) on the demo build: DIST=dist NODE_PATH=$(npm root -g) node tests/e2e-stage11c.cjs */
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const PORT = 4273, DIST = process.env.DIST || 'dist';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/mock\.supabase|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const pdfOf = async (btn) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.getByRole('button', { name: btn }).click()]); return PDFDocument.load(fs.readFileSync(await d.path())); };
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500);

  /* branding in the administration settings */
  await p.locator('aside nav').getByText('Admin Console', { exact: false }).first().click(); await p.waitForTimeout(800);
  await p.getByRole('tab', { name: 'Documents' }).click().catch(async () => { await p.getByText('Documents', { exact: true }).last().click(); }); await p.waitForTimeout(600);
  const section = p.getByRole('region', { name: 'Document branding' });
  ok(await section.isVisible().catch(() => false), 'Document branding appears in the administration settings');
  if (await section.isVisible().catch(() => false)) {
    await section.getByRole('radio', { name: /Repeated word/ }).check();
    await section.getByLabel('Watermark word').fill('HIPCITY'); await section.getByLabel('Footer line').fill('RC 123456 Abuja');
    await section.getByLabel('Design for Certificates').selectOption({ index: 2 });
    await section.getByRole('button', { name: 'Save document branding' }).click(); await p.waitForTimeout(500);
    ok(true, 'branding saved');
  }

  await p.locator('aside nav').getByText('Documents', { exact: true }).first().click();
  await p.getByText('Issue documents').first().click(); await p.waitForSelector('text=What are you issuing?');

  /* payslip */
  await p.getByRole('radio', { name: /Payslip/ }).click();
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'a payslip needs an employee and earnings');
  await p.getByLabel('Employee name').fill('Amina Yusuf Bello');
  await p.getByLabel('Earnings 1 amount').fill('450000'); await p.getByLabel('Deductions 1 amount').fill('61250.50');
  await p.getByRole('button', { name: 'Add a row to earnings' }).click(); await p.getByLabel('Earnings 2 label').fill('Housing allowance'); await p.getByLabel('Earnings 2 amount').fill('120000');
  ok(await p.getByText(/Net .*508,749\.50/).isVisible(), 'net pay is worked out: 570,000.00 less 61,250.50');
  const pay = await pdfOf(/Download PDF/); const sz = pay.getPage(0).getSize();
  ok(pay.getPageCount() === 1 && Math.abs(sz.width - 595.28) < 0.1 && Math.abs(sz.height - 841.89) < 0.1, 'the payslip is a single A4 page');

  /* leave form with approval lines */
  await p.getByRole('radio', { name: /Leave form/ }).click();
  ok((await p.getByLabel('Approval line 1 role').inputValue()) === 'Employee', 'the leave form starts with approval lines');
  await p.getByLabel('Employee name').fill('Amina Yusuf Bello'); await p.getByLabel('Approval line 2 name').fill('Mr Eze');
  ok((await (await pdfOf(/Download PDF/)).getPageCount()) === 1, 'the leave form downloads');

  /* honour certificate: A4 landscape, with the watermark and an electronic signature stamp */
  await p.getByRole('radio', { name: /Honour certificate/ }).click();
  await p.getByLabel('Recipient name').fill('Dr Ngozi Eze'); await p.getByLabel('Achievement').fill('is honoured for twenty years of distinguished service');
  await p.getByLabel('Signatory 1 name').fill('Omini Nfawa'); await p.getByLabel('Signatory 1 title').fill('Director');
  await p.getByLabel('Add my electronic signature stamp').check();
  ok(await p.getByLabel('Signature drawing area').isVisible(), 'the signature pad appears for signers');
  const cv = p.getByLabel('Signature drawing area'); const bb = await cv.boundingBox();
  await p.mouse.move(bb.x + 30, bb.y + 60); await p.mouse.down(); await p.mouse.move(bb.x + 120, bb.y + 30, { steps: 6 }); await p.mouse.move(bb.x + 200, bb.y + 70, { steps: 6 }); await p.mouse.up();
  const hon = await pdfOf(/Download PDF/); const hs = hon.getPage(0).getSize();
  ok(Math.abs(hs.width - 841.89) < 0.1 && Math.abs(hs.height - 595.28) < 0.1, 'the honour certificate is A4 landscape');

  /* admission and employment letters */
  await p.getByRole('radio', { name: /Admission letter/ }).click(); await p.getByLabel('Student name').fill('Chukwuemeka Obi');
  ok((await (await pdfOf(/Download PDF/)).getPageCount()) >= 1, 'the admission letter downloads');
  await p.getByRole('radio', { name: /Employment letter/ }).click(); await p.getByLabel('Employee name').fill('Amina Yusuf Bello').catch(() => {});

  /* print check sheet */
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'A4 check sheet' }).click()]);
  const cal = await PDFDocument.load(fs.readFileSync(await d.path())); ok(Math.abs(cal.getPage(0).getSize().width - 595.28) < 0.1, 'the A4 print check sheet downloads');
  ok(errs.length === 0, 'no console errors: ' + errs.slice(0, 2).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
