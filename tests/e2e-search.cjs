// Mock-backend browser test: the search box asks the server, and says so when it cannot.
// Run: DIST=<mock backend build> NODE_PATH=$(npm root -g) node tests/e2e-search.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4223;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
  const user = { id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', email: 'ada@example.org', identities: [], app_metadata: {}, user_metadata: {} };

  let broken = false;
  // ---- change password while signed in ----
  const c2 = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const pg = await c2.newPage();
  pg.on('pageerror', (e) => errors.push(e.message));
  const seen = [];
  const ORG = 'a0000000-0000-4000-8000-000000000001';
  await pg.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { /* no body */ }
    seen.push({ p, m: req.method(), b, q: new URL(req.url()).search });
    if (p.endsWith('/auth/v1/token')) return b.password === 'oldpass1'
      ? json(route, { access_token: 'x.y.z', refresh_token: 'r2', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user })
      : json(route, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    if (p.endsWith('/auth/v1/user')) return json(route, user);
    if (p.includes('/auth/v1/logout')) return route.fulfill({ status: 204, headers: H });
    if (p.includes('/rpc/search_records')) return broken ? json(route, { message: 'boom' }, 500) : json(route, b.p_query === 'nothing' ? [] : [
      { kind: 'document', id: 'e0000000-0000-4000-8000-000000000001', ref: 'HTL/GEN/2023/0007', title: 'Old lease agreement', detail: 'Contract', archived: true, at: '2023-01-01' },
    ]);
    if (p.includes('/rpc/register_device')) return json(route, { status: 'ok' });
    if (p.includes('/rpc/accept_invitations')) return json(route, 0);
    if (p.includes('/rpc/my_modules')) return json(route, [{ module_key: 'dashboard', name: 'Dashboard', state: 'active' }]);
    if (p.includes('/rpc/')) return json(route, null);
    if (p.endsWith('/rest/v1/memberships')) return json(route, [{ org_id: ORG, user_id: user.id, title: 'Owner', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: 'Owner' }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
      organisations: { id: ORG, name: 'Harbour Trading Ltd', org_type: 'Corporate', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: 'HT', ref_prefix: 'HTL' } }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: 'Ada Obi', email: 'ada@example.org', phone: null, country: null, avatar: null });
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: require('../src/config/sectors/corporate.json') });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    return json(route, []);
  });
  await c2.addInitScript(([uid]) => {
    localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } }));
  }, [user.id]);
  await pg.goto(`http://localhost:${PORT}/`);
  await pg.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
  const box = pg.getByRole('textbox', { name: 'Search the institutional register' }).first();
  await box.waitFor({ timeout: 15000 });
  await box.fill('lease');
  await pg.getByText('Old lease agreement').first().waitFor({ timeout: 6000 });
  const call = seen.filter((c) => c.p.endsWith('/rpc/search_records')).pop();
  ok(call?.b.p_query === 'lease' && call?.b.p_org === ORG, 'typing asks the server, for this organisation');
  ok(await pg.getByText(/HTL\/GEN\/2023\/0007.*Archived.*not loaded here/).isVisible(), 'a record the browser never loaded is shown, and said to be so');
  await box.press('Enter');
  await pg.getByRole('heading', { name: 'Search the institutional register' }).waitFor();
  await pg.locator('main').getByText('Old lease agreement').waitFor({ timeout: 6000 });
  ok(true, 'the results page shows the same server result');
  const big = pg.locator('main').getByRole('textbox', { name: 'Search the institutional register' });
  await big.fill('nothing');
  await pg.getByText(/No records visible to you match/).first().waitFor({ timeout: 6000 });
  ok(true, 'no match is stated plainly');
  broken = true;
  await big.fill('harbour');
  await pg.getByText('The server could not be reached').first().waitFor({ timeout: 6000 });
  ok(true, 'if the server fails it says only this device was searched');
  ok(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
