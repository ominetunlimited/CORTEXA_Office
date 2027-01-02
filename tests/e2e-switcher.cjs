// Mock-backend end-to-end test for the organisation switcher and sector workspaces.
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-switcher.cjs
const { chromium } = require('playwright');
const { modulesText } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const mfg = require('../src/config/sectors/manufacturing.json');
const edu = require('../src/config/sectors/education.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4179, UID = '11111111-1111-4111-8111-111111111111';
const ORGS = {
  O1: { id: 'a0000000-0000-4000-8000-000000000001', name: 'Unity University', type: 'Education', sector: 'education', cfg: edu, role: 'Registrar' },
  O2: { id: 'a0000000-0000-4000-8000-000000000002', name: 'Delta Foods Plant', type: 'Manufacturing / Industrial', sector: 'manufacturing', cfg: mfg, role: 'Plant Manager' },
};
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' }, body: JSON.stringify(body) });
  let membershipsOrgFilter = [];
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p.endsWith('/rpc/accept_invitations')) return json(route, 0);
    if (p.endsWith('/rpc/my_modules')) {
      const org = Object.values(ORGS).find((o) => JSON.parse(req.postData() || '{}').p_org === o.id) || ORGS.O1;
      const keys = [...new Set(['dashboard', 'correspondence', 'documents', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...org.cfg.modules.recommended])];
      return json(route, keys.map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
    }
    if (p.endsWith('/rest/v1/org_config')) {
      const id = (url.searchParams.get('org_id') || '').replace('eq.', '');
      const o = Object.values(ORGS).find((x) => x.id === id);
      return json(route, o ? { sector_key: o.sector, template_version: 1, config: o.cfg } : null);
    }
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000001', name: 'Registry', code: 'REG' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: 'Ada Obi', email: 'ada@example.org' });
    if (p.endsWith('/rest/v1/memberships')) {
      const sel = url.searchParams.get('select') || '';
      const orgFilter = url.searchParams.get('org_id');
      const row = (o) => ({ org_id: o.id, user_id: UID, title: 'Officer', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: o.role }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
        organisations: { id: o.id, name: o.name, org_type: o.type, country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: null, ref_prefix: null } });
      if (orgFilter) { membershipsOrgFilter.push(orgFilter); const id = orgFilter.replace('eq.', ''); const o = Object.values(ORGS).find((x) => x.id === id); return json(route, o ? [row(o)] : []); }
      return json(route, [row(ORGS.O1), row(ORGS.O2)]);
    }
    return json(route, []);
  });
  await ctx.addInitScript(([uid]) => {
    window.__DARK = true;
    const s = { access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } };
    localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
    if (window.__DARK) localStorage.setItem('cortexa.theme', 'dark');
    if (!sessionStorage.getItem('seeded')) { localStorage.removeItem('cortexa.org.' + uid); sessionStorage.setItem('seeded', '1'); }
  }, [UID]);

  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector('text=Unity University', { timeout: 15000 });
  ok(true, 'signs in and opens the first organisation (Unity University)');
  if (process.env.SHOT) { await page.getByTitle('Switch organisation').click(); await page.waitForTimeout(1500); await page.screenshot({ path: process.env.SHOT }); console.log((await page.locator('body').innerText()).slice(0, 600)); }
  const trigger = page.getByRole('button', { name: /switch organisation|Unity University/i }).first();
  await page.getByTitle('Switch organisation').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(await page.getByTitle('Switch organisation').count() === 1, 'the switcher appears for a person with two organisations');
  await page.getByTitle('Switch organisation').click();
  const items = await page.getByRole('menuitemradio').allInnerTexts();
  ok(items.length === 2 && items[0].includes('Unity University') && items[1].includes('Delta Foods Plant'), 'the menu lists exactly the two organisations');
  ok(items[0].includes('current'), 'the current organisation is marked');
  await page.keyboard.press('Escape');
  ok(await page.getByRole('menu').count() === 0, 'Escape closes the menu');
  const isTrigger = () => page.evaluate(() => document.activeElement?.getAttribute('title') === 'Switch organisation');
  await page.waitForTimeout(200);
  ok(await isTrigger(), 'Escape returns focus to the menu button');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  ok(await page.getByRole('menu').count() === 1, 'the Down arrow opens the menu from the keyboard');
  const cur = () => page.evaluate(() => document.activeElement?.textContent ?? '');
  ok((await cur()).includes('Unity University'), 'focus starts on the current organisation');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(120);
  ok((await cur()).includes('Delta Foods Plant'), 'the Down arrow moves to the next organisation');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(120);
  ok((await cur()).includes('Unity University'), 'the arrows wrap around');
  await page.keyboard.press('End');
  await page.waitForTimeout(120);
  ok((await cur()).includes('Delta Foods Plant'), 'End goes to the last organisation');
  await page.keyboard.press('Home');
  await page.waitForTimeout(120);
  ok((await cur()).includes('Unity University'), 'Home goes to the first organisation');
  await page.keyboard.press('Tab');
  ok(await page.getByRole('menu').count() === 0, 'Tab closes the menu');
  const eduNav = (await modulesText(page)).toLowerCase();

  await page.getByTitle('Switch organisation').click();
  await page.getByRole('menuitemradio', { name: /Delta Foods Plant/ }).click();
  await page.waitForSelector('text=Switched to Delta Foods Plant', { timeout: 8000 });
  ok(true, 'switching to the manufacturing organisation is confirmed');
  ok((await page.locator('body').innerText()).toUpperCase().includes('DELTA FOODS PLANT'), 'the sidebar now names the new organisation');
  const stored = await page.evaluate((u) => localStorage.getItem('cortexa.org.' + u), UID);
  ok(stored === ORGS.O2.id, 'the chosen organisation is remembered on this device');
  const dash = (await page.locator('body').innerText()).toLowerCase();
  ok(/pending approvals/.test(dash) && /more will appear as their modules are built/.test(dash), 'the manufacturing dashboard shows its built priorities and says honestly that production widgets await their modules');
  ok(!/qa holds|open work orders|material shortages/.test(dash.replace(/more will appear[^\n]*/,'')), 'unbuilt production widgets are not drawn with fake numbers');
  ok(!/senate|lecture|student/.test(dash), 'education terminology is not carried into the manufacturing workspace');
  void eduNav;
  if (process.env.SHOT2) { console.log('SIDEBAR:', (await page.locator('body').innerText()).slice(0, 700)); }
  await page.reload();
  await page.getByText('Skip intro').click({ timeout: 8000 }).catch(() => {});
  if (process.env.SHOT2) { await page.waitForTimeout(2500); await page.screenshot({ path: process.env.SHOT2 }); console.log('AFTER:', (await page.locator('body').innerText()).slice(0, 500)); }
  await page.getByText(/delta foods plant/i).first().waitFor({ timeout: 15000 });
  ok(true, 'after a reload the person returns to the organisation they last used');
  // a stale remembered id falls back safely instead of opening an organisation they do not belong to
  await page.evaluate((u) => localStorage.setItem('cortexa.org.' + u, 'ffffffff-ffff-4fff-8fff-ffffffffffff'), UID);
  await page.reload();
  await page.getByText('Skip intro').click({ timeout: 8000 }).catch(() => {});
  await page.getByText(/unity university/i).first().waitFor({ timeout: 15000 });
  ok(true, 'a stale or forged remembered organisation falls back to a real membership');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
