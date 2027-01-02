/* Sector documents (Stage 11B-2) on the demo build: DIST=dist NODE_PATH=$(npm root -g) node tests/e2e-sector-documents.cjs */
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const PORT = 4272, DIST = process.env.DIST || 'dist';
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
  await openModule(p, 'Documents');
  await p.getByText('Issue documents').first().click();
  await p.waitForSelector('text=What are you issuing?');
  ok(await p.getByRole('radiogroup', { name: /People and HR/ }).isVisible() && await p.getByRole('radiogroup', { name: /Education and records/ }).isVisible() && await p.getByRole('radiogroup', { name: /Clinical/ }).isVisible(), 'the three sector groups are offered');
  ok((await p.locator('[role=radio]').count()) >= 5 + 5, 'five document types and five designs are shown');

  /* offer letter */
  await p.getByRole('radio', { name: /Offer letter/ }).click();
  ok(await p.getByLabel('Particular 1 label').inputValue() === 'Position', 'offer letter starts with editable particulars');
  ok((await p.getByLabel('Letter text').inputValue()).startsWith('Dear'), 'offer letter starts with editable wording');
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'Download waits for the candidate name');
  await p.getByLabel('Candidate name').fill('Amina Yusuf Bello'); await p.getByLabel('Particular 1 value').fill('Programme Officer'); await p.getByLabel('Subject').fill('Offer of appointment: Programme Officer');
  await p.getByLabel('Add a row').click().catch(() => {}); await p.getByRole('button', { name: 'Add a row' }).click();
  await p.getByLabel('Particular 8 label').fill('Notice period'); await p.getByLabel('Particular 8 value').fill('One month');
  const offer = await pdfOf(/Download PDF/); ok(offer.getPageCount() === 1 && offer.getPage(0).getSize().width < offer.getPage(0).getSize().height, 'the offer letter downloads as a portrait A4 PDF');

  /* certificate */
  await p.getByRole('radio', { name: /Certificate Completion/ }).click();
  ok((await p.getByRole('radio', { name: /Double border/ }).count()) === 1 && (await p.getByRole('radio', { name: /Classic letter/ }).count()) === 0, 'certificate designs replace letter designs');
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'a certificate needs a name, an achievement and a signatory');
  await p.getByLabel('Recipient name').fill('Ọlámidé Adéyẹmi'); await p.getByLabel('Achievement').fill('has successfully completed the Housing Policy Fellowship');
  await p.getByLabel('Signatory 1 name').fill('Omini Nfawa'); await p.getByLabel('Signatory 1 title').fill('Director');
  await p.getByRole('radio', { name: /Seal/ }).first().click(); await p.getByLabel('Seal text').fill('HipCity Innovation');
  const cert = await pdfOf(/Download PDF/); const cs = cert.getPage(0).getSize(); ok(cs.width > cs.height, 'the certificate downloads landscape');

  /* transcript */
  await p.getByRole('radio', { name: /^Transcript Courses/ }).click();
  await p.getByLabel('Student name').fill('Chukwuemeka Obi');
  await p.getByLabel('Term 1 name').fill('2022/2023, First semester');
  await p.getByLabel('Term 1 course 1 title').fill('Introduction to Urban Planning'); await p.getByLabel('Term 1 course 1 grade').fill('A'); await p.getByLabel('Term 1 course 1 points').fill('5');
  await p.getByRole('button', { name: 'Add a course' }).click();
  await p.getByLabel('Term 1 course 2 title').fill('Site Analysis'); await p.getByLabel('Term 1 course 2 grade').fill('C'); await p.getByLabel('Term 1 course 2 points').fill('3');
  await p.getByLabel('Term 1 course 2 points').fill('x'); await p.waitForTimeout(300);
  ok(await p.getByRole('button', { name: /Download PDF/ }).isDisabled(), 'a non-numeric grade point blocks the transcript');
  await p.getByLabel('Term 1 course 2 points').fill('3'); await p.waitForTimeout(300);
  const tr = await pdfOf(/Download PDF/); ok(tr.getPageCount() === 1, 'the transcript downloads');

  /* clinical */
  await p.getByRole('radio', { name: /Medical certificate/ }).click();
  ok(await p.getByRole('note').filter({ hasText: /keeps no patient name/ }).isVisible(), 'clinical documents explain that nothing about the patient is kept on the server');
  await p.getByLabel('Patient name').fill('Musa Ibrahim');
  const med = await pdfOf(/Download PDF/); ok(med.getPageCount() === 1, 'the medical certificate downloads');
  ok(errs.length === 0, 'no console errors: ' + errs.slice(0, 2).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
