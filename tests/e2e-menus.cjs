/* Right-click, long-press and keyboard menus in the document engines (demonstration build).
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/e2e-menus.cjs */
const { chromium, devices } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PORT = 4283, DIST = process.env.DIST || 'dist', SHOTS = process.env.SHOTS || '/tmp';
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mjs': 'application/javascript' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
const URL0 = `http://localhost:${PORT}/?demo=admin`;

async function newSheet(p) {
  await p.goto(URL0); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'New spreadsheet' }).click();
  const sheet = p.getByRole('dialog', { name: /CORTEXA Sheet/ });
  await sheet.waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  return sheet;
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  let answer = ''; p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? answer : undefined));
  const sheet = await newSheet(p);
  const cell = (ref) => { const c = ref.charCodeAt(0) - 65, r = Number(ref.slice(1)) - 1; return sheet.locator(`[data-cell="${c},${r}"]`); };
  const text = async (ref) => (await cell(ref).innerText()).trim();
  const menu = p.getByRole('menu');
  const item = (name) => menu.getByRole('menuitem', { name, exact: false }).first().or(menu.getByRole('menuitemcheckbox', { name }).first());
  const pick = async (name) => { await item(name).click(); await p.waitForTimeout(250); };
  const type = async (ref, v) => { await cell(ref).dblclick(); const inCell = cell(ref).locator('input'); await inCell.fill(v); await inCell.press('Enter'); await p.waitForTimeout(100); };

  await type('A1', '10'); await type('A2', '20'); await type('A3', '=A1+A2');
  ok(await text('A3') === '30', 'a formula works before anything is moved');

  // ---- right-click selects what is under the pointer and opens its menu
  await cell('A2').click({ button: 'right' });
  ok(await menu.count() === 1, 'right-click on a cell opens the menu');
  ok((await menu.innerText()).includes('A2'), 'the menu names the cell that was clicked');
  await pick('Insert row above');
  ok(await text('A2') === '' && await text('A3') === '20', 'a row is inserted above the clicked cell');
  ok(await text('A4') === '30', 'the formula follows the cells it adds up');
  await cell('A2').click({ button: 'right' }); await pick('Delete row 2');
  ok(await text('A2') === '20' && await text('A3') === '30', 'deleting the row puts everything back');

  // ---- columns, from the header
  await sheet.locator('th[data-col="0"]').click({ button: 'right' });
  await pick('Insert column left');
  ok(await text('A1') === '' && await text('B1') === '10' && await text('B3') === '30', 'a column is inserted and the formula moves with it');
  await sheet.locator('th[data-col="0"]').click({ button: 'right' }); await pick('Delete column A');
  ok(await text('A1') === '10' && await text('A3') === '30', 'deleting the column puts everything back');

  // ---- a range: drag, then copy and paste from the menu
  const a = await cell('A1').boundingBox(), z = await cell('A3').boundingBox();
  await p.mouse.move(a.x + 10, a.y + 8); await p.mouse.down(); await p.mouse.move(z.x + 10, z.y + 8, { steps: 6 }); await p.mouse.up();
  ok(await sheet.locator('td[aria-selected="true"]').count() === 3, 'dragging selects a range');
  await cell('A2').click({ button: 'right' });
  ok(await sheet.locator('td[aria-selected="true"]').count() === 3 && (await menu.innerText()).includes('A1:A3'), 'right-click inside the range keeps it');
  await pick('Copy');
  await cell('C1').click({ button: 'right' }); await pick('Paste');
  ok(await text('C1') === '10' && await text('C2') === '20' && await text('C3') === '30', 'copy and paste from the menu');
  await cell('C3').click(); 
  ok((await sheet.locator('input').evaluateAll((els) => els.map((e) => e.value))).includes('=C1+C2'), 'the pasted formula points at its new neighbours');

  // ---- shift-click and shift-arrows
  await cell('A1').click(); await cell('C3').click({ modifiers: ['Shift'] });
  ok(await sheet.locator('td[aria-selected="true"]').count() === 9, 'shift-click extends the selection');
  await cell('A1').click(); await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowRight');
  ok(await sheet.locator('td[aria-selected="true"]').count() === 4, 'shift with the arrows extends the selection');
  await p.keyboard.press('Shift+F10');
  ok(await menu.count() === 1 && (await menu.innerText()).includes('A1:B2'), 'Shift+F10 opens the menu for the selection');
  await p.screenshot({ path: `${SHOTS}/menu-sheet.png` });
  await p.keyboard.press('Escape');
  ok(await menu.count() === 0 && await sheet.count() === 1, 'Escape closes the menu and leaves the editor open');

  // ---- clear, keyboard choice, notes
  await cell('C1').click(); await cell('C3').click({ modifiers: ['Shift'] });
  await cell('C2').click({ button: 'right' }); await pick('Clear contents');
  ok(await text('C1') === '' && await text('C3') === '', 'clear contents empties the whole range');
  await cell('A1').click({ button: 'right' }); await p.keyboard.type('bol'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok(await cell('A1').evaluate((e) => getComputedStyle(e).fontWeight) >= '600', 'the menu can be used from the keyboard');
  answer = 'Check this figure';
  await cell('B5').click({ button: 'right' }); await pick('Add note');
  ok((await cell('B5').getAttribute('title')) === 'Check this figure', 'a note goes on the cell that was right-clicked');

  // ---- worksheet tabs
  const tab = sheet.getByRole('button', { name: /^Sheet ?1$/ }).first();
  await tab.click({ button: 'right' }); await pick('Duplicate');
  ok(await sheet.getByRole('button', { name: /copy$/ }).count() >= 1, 'a worksheet is duplicated from its tab');
  await sheet.getByRole('button', { name: /copy$/ }).first().click({ button: 'right' });
  answer = 'Forecast'; await pick('Rename');
  ok(await sheet.getByRole('button', { name: 'Forecast' }).count() >= 1, 'and renamed');
  await sheet.getByRole('button', { name: 'Forecast' }).first().click({ button: 'right' }); await pick('Delete sheet');
  ok(await sheet.getByRole('button', { name: 'Forecast' }).count() === 0, 'and deleted');

  // ---- the menu stays on screen
  await p.setViewportSize({ width: 800, height: 700 }); await p.waitForTimeout(300);
  await cell('A2').click({ button: 'right' });
  const mb = await menu.boundingBox();
  ok(mb && mb.x >= 0 && mb.y >= 0 && mb.x + mb.width <= 800 && mb.y + mb.height <= 700, 'the menu fits inside a small window');
  await p.mouse.click(5, 5); ok(await menu.count() === 0, 'clicking elsewhere closes it');

  // ---- CORTEXA Word
  await p.setViewportSize({ width: 1360, height: 900 });
  await p.goto(URL0); await p.waitForTimeout(3500);
  await p.getByRole('button', { name: /^Documents/ }).first().click(); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'New Word document' }).click();
  const word = p.getByRole('dialog', { name: 'CORTEXA Word' }); const area = word.locator('.ProseMirror').first();
  await area.waitFor({ timeout: 15000 }); await p.waitForTimeout(800);
  await area.click(); await p.keyboard.type('Budget review'); 
  await p.keyboard.press('Control+a'); await area.locator('p').first().click({ button: 'right', position: { x: 20, y: 8 } });
  ok(await menu.count() === 1 && (await menu.innerText()).includes('Paste'), 'right-click in the document opens the text menu');
  await pick('Bold');
  ok(await area.locator('strong').innerText() === 'Budget review', 'right-click inside a selection keeps it, and Bold applies to it');
  await area.locator('p').first().click({ button: 'right', position: { x: 20, y: 8 } }); await pick('Copy');
  ok((await p.evaluate(() => navigator.clipboard.readText())) === 'Budget review', 'Copy from the menu fills the clipboard');
  await area.click(); await p.keyboard.press('End'); await p.keyboard.press('Enter');
  await p.keyboard.press('Shift+F10');
  ok(await menu.count() === 1, 'Shift+F10 opens the text menu at the cursor');
  await pick('Paste');
  await p.waitForTimeout(300);
  ok((await area.innerText()).match(/Budget review/g).length === 2, 'Paste from the menu pastes');
  await p.keyboard.press('Enter');
  await word.getByRole('button', { name: 'Insert', exact: true }).first().click(); await word.getByRole('button', { name: 'Table', exact: true }).click();
  const rows = () => area.locator('tr').count();
  await area.locator('td').first().click({ button: 'right' });
  ok((await menu.innerText()).includes('Insert row below'), 'inside a table the menu offers rows and columns');
  await pick('Insert row below'); ok(await rows() === 4, 'a row is added to the table');
  await area.locator('td').first().click({ button: 'right' }); await pick('Delete column');
  ok(await area.locator('tr').first().locator('th, td').count() === 2, 'a column is removed from the table');
  await area.locator('td').first().click({ button: 'right' }); await p.screenshot({ path: `${SHOTS}/menu-word.png` });
  await p.keyboard.press('Escape'); ok(await word.count() === 1 && await menu.count() === 0, 'Escape closes only the menu');

  await area.click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.type('The recieved file. ');
  await p.locator('.cortexa-misspelt').first().waitFor({ timeout: 20000 }).catch(() => {});
  const wrong = area.locator('.cortexa-misspelt').first();
  if (await wrong.count()) { await wrong.click({ button: 'right' }); await p.waitForTimeout(400); ok(await menu.filter({ hasText: 'Paste' }).count() === 0, 'a misspelt word still gets the spelling menu, not the text menu'); await p.keyboard.press('Escape'); }
  else ok(false, 'no misspelling was marked, so the spelling menu could not be checked');

  // ---- a phone: long-press
  const phone = await (await b.newContext({ ...devices['Pixel 7'] })).newPage(); phone.on('pageerror', (e) => errs.push(e.message));
  await phone.goto(URL0); await phone.waitForTimeout(3500);
  await phone.getByRole('button', { name: 'Skip intro' }).click().catch(() => {}); await phone.waitForTimeout(800);
  await phone.getByRole('button', { name: 'Files', exact: true }).click();
  await phone.waitForTimeout(1200);
  await phone.getByRole('button', { name: 'New spreadsheet' }).click();
  const ps = phone.getByRole('dialog', { name: /CORTEXA Sheet/ }); await ps.waitFor({ timeout: 15000 }); await phone.waitForTimeout(800);
  const target = ps.locator('[data-cell="0,1"]'); const t = await target.boundingBox();
  const cdp = await phone.context().newCDPSession(phone);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t.x + 15, y: t.y + 10 }] });
  await phone.waitForTimeout(900);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.waitForTimeout(400);
  ok(await phone.getByRole('menu').count() === 1, 'long-press opens the menu on a phone');
  await phone.screenshot({ path: `${SHOTS}/menu-phone.png` });

  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
