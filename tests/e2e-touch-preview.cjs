/* Document preview and pinch zoom on a touch screen (demonstration build, Chromium touch emulation). The PDF preview is checked in e2e-documents.cjs,
   because the demonstration build keeps no file contents.
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/e2e-touch-preview.cjs */
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4291, DIST = process.env.DIST || 'dist', SHOTS = process.env.SHOTS || '/tmp';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(PORT);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1024, height: 900 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  const pageScale = () => p.evaluate(() => Math.round(window.visualViewport.scale * 100) / 100);
  /* two fingers moving apart (factor > 1) or together, about the middle of an element */
  const pinch = async (loc, factor) => {
    const r = await loc.boundingBox(); const x = r.x + Math.min(r.width, 700) / 2, y = r.y + Math.min(r.height, 400) / 2;
    const at = (d) => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }];
    const from = factor > 1 ? 40 : 40 / factor, to = from * factor;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + (to - from) * i / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(500);
  };
  const zoomOf = (loc) => loc.evaluate((e) => Number(e.style.zoom || 1));

  await p.goto(`http://localhost:${PORT}/?demo=admin`); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1200);

  // ---- write a document of a few pages and save it
  await p.getByRole('button', { name: 'New Word document' }).click();
  const word = p.getByRole('dialog', { name: 'CORTEXA Word' }), area = word.locator('.ProseMirror').first(), sheet = word.locator('.cortexa-word-shell');
  await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(1500);
  await area.click();
  const para = 'The committee met to consider the report and agreed the recommendations set out in the paper before it. '.repeat(7);
  for (let i = 0; i < 14; i++) { await p.keyboard.insertText(`${i + 1}. ${para}`); await p.keyboard.press('Enter'); }
  await p.keyboard.press('Control+s'); await p.waitForTimeout(2500);

  const before = await zoomOf(sheet);
  await pinch(word.getByTestId('word-canvas'), 2);
  const wider = await zoomOf(sheet);
  ok(wider > before * 1.5, `spreading two fingers enlarges the page (${before} to ${wider})`);
  ok(await pageScale() === 1, 'and the application itself does not zoom');
  ok((await word.getByText(`${Math.round(wider * 100)}%`, { exact: true }).count()) >= 1, 'the status bar shows the new zoom');
  await pinch(word.getByTestId('word-canvas'), 0.4);
  ok(await zoomOf(sheet) < wider, 'pinching together shrinks it again');
  await pinch(word.locator('div.border-b').first(), 2);
  ok(await pageScale() === 1, 'two fingers on the toolbar do not zoom the application either');
  const z = await zoomOf(sheet);
  const stopped = await word.getByTestId('word-canvas').evaluate((e) => !e.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, bubbles: true, cancelable: true, clientX: 500, clientY: 400 })));
  await p.waitForTimeout(500);
  ok(stopped && await zoomOf(sheet) > z, 'Ctrl + wheel (trackpad pinch) zooms the page, not the browser');
  await word.getByRole('button', { name: 'Close editor', exact: true }).first().click(); await p.waitForTimeout(800);

  // ---- the record shows the document itself
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await p.getByText('Untitled').first().click();
  const pages = p.getByTestId('preview-pages'), paper = pages.locator('.cortexa-word-shell');
  await paper.locator('.ProseMirror').waitFor({ timeout: 15000 }); await p.waitForTimeout(2000);
  ok((await paper.innerText()).includes('14. The committee'), 'the preview holds the whole document');
  const gaps = await paper.locator('.cx-gap').count();
  ok(gaps >= 2, `drawn as pages (${gaps + 1})`);
  ok(await p.getByRole('region', { name: 'Preview' }).getByText(`${gaps + 1} pages`).count() === 1, 'and says how many');
  const ink = await paper.locator('.ProseMirror p').first().evaluate((e) => getComputedStyle(e).color.match(/\d+/g).map(Number));
  ok(Math.max(...ink.slice(0, 3)) < 100, `dark writing on white paper in the dark theme (${ink})`);
  const fits = await pages.evaluate((e) => e.scrollWidth <= e.clientWidth + 2);
  ok(fits, 'the page is fitted to the width');
  const moved = await pages.evaluate((e) => { e.scrollTop = e.scrollHeight; return { top: e.scrollTop, more: e.scrollHeight > e.clientHeight * 2 }; });
  ok(moved.more && moved.top > 500, `it scrolls up and down (${Math.round(moved.top)}px)`);
  await pages.evaluate((e) => { e.scrollTop = 0; });
  await pages.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/preview-dark.png` });
  const p0 = await zoomOf(paper);
  await pinch(pages, 2.5);
  ok(await zoomOf(paper) > p0 * 1.8 && await pageScale() === 1, `pinch enlarges only the preview (${p0.toFixed(2)} to ${(await zoomOf(paper)).toFixed(2)})`);
  await pinch(pages, 0.2);
  ok(await zoomOf(paper) < p0, 'and it can be shrunk again');
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);

  // ---- spreadsheet
  await p.getByRole('button', { name: 'New spreadsheet' }).click();
  const xl = p.getByRole('dialog', { name: /CORTEXA (Excel|Sheet)/ }); await xl.locator('table').first().waitFor({ timeout: 15000 }); await p.waitForTimeout(1000);
  await xl.locator('[data-cell="0,0"]').click(); await p.keyboard.type('Budget line'); await p.keyboard.press('Enter'); await p.keyboard.type('=2*21'); await p.keyboard.press('Enter');
  await p.keyboard.press('Control+s'); await p.waitForTimeout(2500);
  const grid = xl.locator('table').first(), g0 = await zoomOf(grid);
  await pinch(grid.locator('xpath=..'), 1.8);
  ok(await zoomOf(grid) > g0 * 1.4 && await pageScale() === 1, 'pinch enlarges only the spreadsheet');
  await xl.getByRole('button', { name: 'Close editor', exact: true }).first().click(); await p.waitForTimeout(800);
  await p.getByText('Untitled').first().click();
  const sp = p.getByTestId('preview-sheet'); await sp.waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  const cells = await sp.innerText();
  ok(cells.includes('Budget line') && cells.includes('42'), 'the spreadsheet preview shows the cells and worked-out values');

  // ---- outside a document the browser zoom still works for people who need it
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  await pinch(p.locator('main').first(), 2);
  ok(await pageScale() > 1.05, `elsewhere the browser's own zoom is left alone (${await pageScale()})`);

  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 900)); process.exit(1); });
