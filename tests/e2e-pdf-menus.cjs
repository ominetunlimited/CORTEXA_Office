/* Right-click and keyboard menus on the two PDF screens.
   Run: NODE_PATH=$(npm root -g) node tests/e2e-pdf-menus.cjs */
const { chromium } = require('playwright');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const SHOTS = process.env.SHOTS || '/tmp';

(async () => {
  const { createServer } = await import('vite');
  const srv = await createServer({ root: process.cwd(), logLevel: 'error', server: { port: 4284, strictPort: true } });
  await srv.listen();
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  let asked = 0; p.on('dialog', (d) => { asked++; d.accept(d.type() === 'prompt' ? 'A note' : undefined); });
  const menu = p.getByRole('menu');
  const pick = async (name) => { await menu.getByRole('menuitem', { name }).or(menu.getByRole('menuitemcheckbox', { name })).first().click(); await p.waitForTimeout(400); };

  // ---- the workbench
  await p.goto('http://localhost:4284/tests/harness/pdf.html');
  const sheet = p.getByLabel(/^Page 1 of/); await sheet.waitFor({ timeout: 60000 }); await p.waitForTimeout(1500);
  const layer = p.getByTestId('markup-layer');
  const at = async (x, y) => { const r = await layer.boundingBox(); return [r.x + x, r.y + y]; };
  const rightClick = async (x, y) => { const [a, c] = await at(x, y); await p.mouse.click(a, c, { button: 'right' }); await p.waitForTimeout(200); };
  const marks = () => p.getByRole('button', { name: 'Delete mark' }).count();

  await p.getByRole('button', { name: 'Box', exact: true }).click();
  await rightClick(200, 200);
  ok(await menu.count() === 1 && await p.getByRole('button', { name: 'Undo' }).isDisabled(), 'right-click with a drawing tool opens the menu and draws nothing');
  await pick('Add note here');
  ok(await marks() === 1, 'a note is placed from the menu');
  await rightClick(230, 220);
  ok((await menu.innerText()).includes('Delete mark'), 'right-click on a mark offers actions for that mark');
  await pick('Copy mark');
  await rightClick(300, 450); await pick('Paste mark here');
  await rightClick(320, 470);
  ok((await menu.innerText()).includes('Delete mark'), 'the copied mark is pasted where asked');
  await pick('Delete mark');
  await rightClick(320, 470);
  ok((await menu.innerText()).includes('Add text box here'), 'and can be deleted');
  await p.screenshot({ path: `${SHOTS}/menu-pdf.png` });
  await p.keyboard.press('Escape');
  await sheet.focus(); await p.keyboard.press('Shift+F10'); await p.waitForTimeout(200);
  ok(await menu.count() === 1, 'Shift+F10 opens the page menu');
  await pick('Insert blank page after');
  await p.getByLabel('Page 1 of 3').waitFor({ timeout: 15000 }).then(() => ok(true, 'a blank page is inserted'), () => ok(false, 'a blank page is inserted'));
  await p.getByRole('button', { name: 'Page 2', exact: true }).click({ button: 'right' }); await pick('Delete page');
  await p.getByLabel('Page 1 of 2').waitFor({ timeout: 15000 }).then(() => ok(true, 'a page is deleted from its thumbnail, after asking'), () => ok(false, 'a page is deleted from its thumbnail'));

  // ---- the older redaction and stamp screen
  asked = 0;
  await p.goto('http://localhost:4284/tests/harness/pdf.html?classic');
  const surface = p.locator('canvas.block').locator('..'); await surface.waitFor({ timeout: 60000 }); await p.waitForTimeout(2000);
  const overlays = () => surface.locator(':scope > div').count();
  const press = async (x, y, button = 'left') => { const r = await surface.boundingBox(); await p.mouse.click(r.x + x, r.y + y, { button }); await p.waitForTimeout(250); };
  await press(100, 100, 'right'); await pick('Stamp tool');
  await press(150, 150, 'right');
  ok(await overlays() === 0 && await menu.count() === 1, 'right-click with the stamp tool no longer places a stamp');
  await p.keyboard.press('Escape');
  await press(150, 150);
  ok(await overlays() === 1, 'left-click still does');
  await press(170, 160, 'right'); await pick('Remove this stamp');
  ok(await overlays() === 0, 'the stamp can be removed from its menu');
  await press(100, 100, 'right'); await pick('Note tool');
  asked = 0; await press(200, 200, 'right');
  ok(asked === 0, 'right-click with the note tool does not ask for a note');

  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); await srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
