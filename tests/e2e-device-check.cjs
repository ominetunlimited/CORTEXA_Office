// End-to-end test of the standalone device check page (Stage 10A) in a real browser.
// Build: npm run build      Run: NODE_PATH=$(npm root -g) node tests/e2e-device-check.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const PORT = 4241;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };
(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', process.env.DIST || 'dist', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const url = `http://localhost:${PORT}/#device-check`;
  await page.goto(url);
  await page.waitForSelector('text=Automatic checks', { timeout: 15000 });
  await page.waitForSelector('text=Saved data survives closing the app', { timeout: 15000 });
  const body = async () => page.innerText('body');
  let t = await body();
  ok(/Running in: web on linux/.test(t), 'the page names the platform it runs in');
  ok(/Wrote and read back 64 KB correctly/.test(t), 'the local database round trip passes');
  ok(/First launch: a 2 MB test record was saved/.test(t), 'the first launch explains what to do next');
  ok(/Encryption for the offline vault[\s\S]*AES-GCM encrypt and decrypt work/.test(t), 'encryption check passes');
  ok(/demo mode/.test(t), 'a build without a backend says so instead of pretending');
  // second launch
  await page.reload();
  await page.waitForSelector('text=earlier test record', { timeout: 15000 });
  t = await body();
  ok(/1 earlier test record intact/.test(t), 'the second launch finds the first launch record intact');
  // third launch after wiping only the database but not localStorage
  await page.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('cortexa-device-check'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();
  await page.waitForSelector('text=Saved data survives closing the app', { timeout: 15000 });
  await page.waitForSelector('text=database was emptied', { timeout: 15000 });
  ok(true, 'an emptied database is reported as a problem, not as a first launch');
  // manual tests and report
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a test file' }).click();
  ok((await dl).suggestedFilename() === 'cortexa-device-check.txt', 'the save test produces a file');
  await page.getByRole('group', { name: 'Did a file save, or did a save window appear?' }).getByRole('button', { name: 'Yes' }).click();
  await page.getByRole('button', { name: 'Copy report' }).click();
  await page.waitForSelector('text=Report copied', { timeout: 5000 });
  const rep = JSON.parse(await page.inputValue('textarea'));
  ok(rep.platform.shell === 'web' && rep.manual.save_file_result === 'Yes' && rep.results.length >= 8, 'the report holds results and the tester answers');
  ok(!/@|token|password/i.test(JSON.stringify(rep.results)), 'the report holds no account data');
  // the normal app is unaffected
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 3000 }).catch(() => {});
  await page.waitForSelector('text=Get started', { timeout: 15000 });
  ok(await page.locator('text=Automatic checks').count() === 0, 'the normal app does not show the device check');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill(); process.exit(fail ? 1 : 0);
})();
