/* CORTEXA Word pages and Microsoft Word keys (demonstration build).
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/e2e-word-pages.cjs */
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4286, DIST = process.env.DIST || 'dist', SHOTS = process.env.SHOTS || '/tmp';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.mjs': 'application/javascript' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);

(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'https://example.org' : undefined));
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'New Word document' }).click();
  const word = p.getByRole('dialog', { name: 'CORTEXA Word' }), area = word.locator('.ProseMirror').first(), sheet = word.locator('.cortexa-word-shell');
  await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(1500);
  const settle = () => p.waitForTimeout(700);
  const status = async () => (await word.getByText(/^Page \d+ of \d+$/).innerText()).trim();
  const A4 = 1123;
  const height = () => sheet.evaluate((e) => e.offsetHeight);
  /* every line of text and every table row must lie inside one page's printable area */
  const strays = () => sheet.evaluate((s, A4) => {
    const top = s.getBoundingClientRect().top, pm = s.querySelector('.ProseMirror');
    const gaps = [...s.querySelectorAll('.cx-between')].map((g) => { const r = g.getBoundingClientRect(); return [r.top - top, r.bottom - top]; });
    const walker = document.createTreeWalker(pm, NodeFilter.SHOW_TEXT); let bad = 0, n;
    while ((n = walker.nextNode())) {
      if (n.parentElement.closest('.cx-gap, .cx-gap-row')) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        const a = r.top - top, z = r.bottom - top, page = Math.floor(a / (A4 + 24));
        if (a - page * (A4 + 24) < 60 || z - page * (A4 + 24) > A4 - 50) bad++;
      }
    }
    return { bad, gaps: gaps.map((g) => Math.round(g[0])) };
  }, A4);

  ok(await status() === 'Page 1 of 1', 'a new document is one page');
  ok(Math.abs(await height() - A4) <= 3, `and that page is A4 high (${await height()}px)`);

  await area.click(); await p.keyboard.type('First page.'); await p.keyboard.press('Control+Enter'); await p.keyboard.type('Second page.'); await settle();
  ok(await status() === 'Page 2 of 2', 'Ctrl+Enter starts a new page and the cursor is on it');
  ok(await area.locator('.cortexa-page-break').count() === 1, 'with one page break');
  ok(await area.locator('br:not(.ProseMirror-trailingBreak)').count() === 0, 'and no stray line break');
  ok(Math.abs(await height() - (2 * A4 + 24)) <= 6, `two A4 pages with a gap between (${await height()}px)`);
  const second = await area.getByText('Second page.').evaluate((e) => e.getBoundingClientRect().top - e.closest('.cortexa-word-shell').getBoundingClientRect().top);
  ok(second > A4 + 24 + 60 && second < A4 + 24 + 180, `the new text sits at the head of page 2 (${Math.round(second)}px)`);

  // ---- text that runs over is carried onto the next page by itself
  await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await settle();
  const para = 'The committee met to consider the report and agreed the recommendations set out in the paper before it, with one amendment. '.repeat(6);
  for (let i = 0; i < 14; i++) { await p.keyboard.insertText(`${i + 1}. ${para}`); await p.keyboard.press('Enter'); }
  await p.waitForTimeout(1500);
  const pages = Number((await status()).split(' of ')[1]);
  ok(pages >= 3, `long writing flows onto more pages (${pages})`);
  let s = await strays();
  ok(s.bad === 0, `no line of text falls in a margin or between pages (${s.bad})`);
  ok(Math.abs(await height() - (pages * A4 + (pages - 1) * 24)) <= 3 * pages, `every page is A4 (${await height()}px for ${pages})`);
  await word.locator('.cx-gap').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/word-pages.png` });
  await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.waitForTimeout(1200);
  ok(await status() === 'Page 1 of 1' && await word.locator('.cx-gap').count() === 0, 'deleting the text takes the extra pages away');

  // ---- what is printed
  await area.click(); await p.keyboard.type('Page one.'); await p.keyboard.press('Control+Enter'); await p.keyboard.type('Page two.');
  await p.evaluate(() => { window.print = () => {}; }); await p.keyboard.press('Control+p'); await p.waitForTimeout(500);
  const pdf = await p.pdf({ preferCSSPageSize: true }); const raw = pdf.toString('latin1');
  const count = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length, box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(raw);
  ok(count === 2, `printing gives the same two pages (${count})`);
  ok(box && Math.abs(box[1] - 595) < 2 && Math.abs(box[2] - 842) < 2, `on A4 paper (${box?.[1]} x ${box?.[2]} points)`);
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await word.getByRole('button', { name: 'Export' }).first().click();
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), word.getByRole('button', { name: /docx/i }).first().click()]);
  const zip = await require('jszip').loadAsync(fs.readFileSync(await file.path()));
  ok((await zip.file('word/document.xml').async('string')).includes('w:br w:type="page"'), 'the page break is kept in the exported .docx file'); await area.click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.waitForTimeout(900);

  // ---- a long table breaks between rows
  await word.getByRole('button', { name: 'Insert', exact: true }).first().click(); await word.getByRole('button', { name: 'Table', exact: true }).click();
  await area.locator('th, td').first().click();
  for (let i = 0; i < 90; i++) await p.keyboard.press('Tab');
  await p.waitForTimeout(1500);
  s = await strays();
  ok(Number((await status()).split(' of ')[1]) >= 2 && await word.locator('tr.cx-gap-row').count() >= 1, 'a long table carries on to the next page between rows');

  // ---- saved file holds no spacers
  await p.keyboard.press('Control+s'); await p.waitForTimeout(2000);
  await word.getByRole('button', { name: 'Close editor', exact: true }).first().click(); await p.waitForTimeout(800);
  await p.getByText('Untitled').first().click(); await p.waitForTimeout(800);
  await p.getByRole('button', { name: 'Open in Word' }).click(); await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(1500);
  ok(await area.locator('table').count() === 1 && await area.locator('tr:not(.cx-gap-row)').count() >= 30, 'the table is whole when reopened, with nothing of the page spacers saved into it');

  // ---- Word keys
  await area.locator('th, td').first().click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.press('Delete');
  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3000);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1000);
  await p.getByRole('button', { name: 'New Word document' }).click(); await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(1000);
  const first = area.locator('p').first();
  const style = (prop) => first.evaluate((e, k) => e.style[k], prop);
  const reset = async () => { await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.type('annual report of the board'); await p.keyboard.press('Control+a'); };
  await area.click(); await reset();
  await p.keyboard.press('Control+e'); ok(await style('textAlign') === 'center' && await area.locator('code').count() === 0, 'Ctrl+E centres, and no longer turns text into code');
  await p.keyboard.press('Control+r'); ok(await style('textAlign') === 'right', 'Ctrl+R aligns right without reloading');
  await p.keyboard.press('Control+l'); ok(await style('textAlign') !== 'right', 'Ctrl+L aligns left');
  await p.keyboard.press('Control+j'); ok(await style('textAlign') === 'justify', 'Ctrl+J justifies');
  await p.keyboard.press('Control+2'); ok(await style('lineHeight') === '2', 'Ctrl+2 double spacing');
  await p.keyboard.press('Control+5'); ok(await style('lineHeight') === '1.5', 'Ctrl+5 one and a half');
  await p.keyboard.press('Control+1'); ok(await style('lineHeight') === '1', 'Ctrl+1 single');
  await p.keyboard.press('Control+m'); ok(await style('marginLeft') === '28px', 'Ctrl+M indents');
  await p.keyboard.press('Control+Shift+M'); ok(await style('marginLeft') === '', 'Ctrl+Shift+M outdents');
  await p.keyboard.press('Control+q'); ok(await style('lineHeight') === '' && await style('textAlign') !== 'justify', 'Ctrl+Q returns the paragraph to plain');
  await p.keyboard.press('Shift+F3'); ok((await first.innerText()) === 'ANNUAL REPORT OF THE BOARD', 'Shift+F3 upper case');
  await p.keyboard.press('Shift+F3'); ok((await first.innerText()) === 'Annual Report Of The Board', 'again for each word');
  await p.keyboard.press('Shift+F3'); ok((await first.innerText()) === 'annual report of the board', 'again for lower case');
  await p.keyboard.press('Control+='); ok(await area.locator('sub').count() === 1, 'Ctrl+= subscript');
  await p.keyboard.press('Control+Shift+='); ok(await area.locator('sup').count() === 1 && await area.locator('sub').count() === 0, 'Ctrl+Shift+= superscript');
  await p.keyboard.press('Control+b'); await p.keyboard.press('Control+Space'); ok(await area.locator('sup, strong').count() === 0, 'Ctrl+Space clears character formatting');
  await p.keyboard.press('Control+Shift+L'); ok(await area.locator('ul li').count() === 1, 'Ctrl+Shift+L bulleted list');
  await p.keyboard.press('Control+Shift+L'); ok(await area.locator('ul').count() === 0, 'and off again');
  await p.keyboard.press('Control+Shift+>'); ok(await area.locator('span[style*="font-size: 12pt"]').count() === 1, 'Ctrl+Shift+> larger text');
  await p.keyboard.press('Control+['); ok(await area.locator('span[style*="font-size: 11pt"]').count() === 1, 'Ctrl+[ smaller text');
  await p.keyboard.press('Control+k'); ok(await area.locator('a[href="https://example.org"]').count() === 1, 'Ctrl+K link');
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.press('Alt+Shift+D');
  ok(/\d{1,2} \w+ \d{4}/.test(await area.innerText()), 'Alt+Shift+D today\u2019s date');

  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
