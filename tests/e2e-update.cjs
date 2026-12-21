/* Simulates a phone tab left open across a deployment: the new build must be offered without clearing anything. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(process.argv[2] || 'dist');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
  r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(fs.readFileSync(f));
});
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
srv.listen(0, async () => {
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }); const page = await ctx.newPage();
  await page.goto(url); await page.waitForTimeout(1500);
  const before = await page.evaluate(() => document.querySelector('script[type=module][src*="/assets/"]').getAttribute('src'));
  ok(!(await page.$('#cortexa-update-banner')), 'no banner while the build is current');
  /* deploy a new build: same app, new hashed entry name */
  const idx = path.join(root, 'index.html'); const orig = fs.readFileSync(idx, 'utf8');
  const name = before.split('/').pop(); const nn = 'index-NEWBUILD1.js';
  fs.copyFileSync(path.join(root, 'assets', name), path.join(root, 'assets', nn));
  fs.writeFileSync(idx, orig.replace(name, nn));
  try {
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForSelector('#cortexa-update-banner', { timeout: 6000 }).catch(() => {});
    ok(!!(await page.$('#cortexa-update-banner')), 'banner appears when the tab returns after a deployment');
    await page.click('#cortexa-update-banner button'); await page.waitForTimeout(2500);
    const after = await page.evaluate(() => document.querySelector('script[type=module][src*="/assets/"]').getAttribute('src'));
    ok(after.includes(nn), 'Update now loads the new build (' + after + ')');
    ok(!(await page.$('#cortexa-update-banner')), 'banner is gone after the update');
  } finally { fs.writeFileSync(idx, orig); fs.unlinkSync(path.join(root, 'assets', nn)); }
  await b.close(); srv.close(); console.log(fail ? `${fail} FAILED` : 'ALL PASSED'); process.exit(fail ? 1 : 0);
});
