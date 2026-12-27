// Mock-backend browser test (Stage 11D): password reset, change password, and the "account exists" reminder.
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   DIST=<that folder> NODE_PATH=$(npm root -g) node tests/e2e-account-access.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4219;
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

  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { /* no body */ }
    calls.push({ p, m: req.method(), b });
    if (p.endsWith('/auth/v1/recover')) return json(route, {});
    if (p.endsWith('/auth/v1/verify')) return b.token === '123456' && b.type === 'recovery'
      ? json(route, { access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user })
      : json(route, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403);
    if (p.endsWith('/auth/v1/user') && req.method() === 'PUT') return json(route, user);
    if (p.endsWith('/auth/v1/signup')) return json(route, user);        /* an existing address: a user with no identities */
    if (p.includes('/auth/v1/logout')) return route.fulfill({ status: 204, headers: H });
    return json(route, {});
  });

  const openSignIn = async () => {
    await page.goto(`http://localhost:${PORT}/`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
    await page.getByRole('button', { name: /sign in/i }).first().click();
    await page.waitForSelector('text=Sign in to continue', { timeout: 10000 });
  };

  await openSignIn();
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await page.locator('main input[type="email"]').fill('ada@example.org');
  await page.getByRole('button', { name: 'Email me a reset link' }).click();
  await page.waitForSelector('text=a reset link is on its way', { timeout: 6000 });
  ok(calls.some((c) => c.p.endsWith('/auth/v1/recover') && c.b.email === 'ada@example.org'), 'a reset link is requested for the address');

  // ---- following the emailed link ----
  const jwt = ['e30', Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'sig'].join('.');
  const link = await ctx.newPage();
  link.on('pageerror', (e) => errors.push(e.message));
  await link.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { /* no body */ }
    calls.push({ p, m: req.method(), b });
    if (p.endsWith('/auth/v1/user')) return json(route, user);
    if (p.includes('/auth/v1/logout')) return route.fulfill({ status: 204, headers: H });
    if (p.includes('/rpc/')) return json(route, null);
    return json(route, []);
  });
  await link.goto(`http://localhost:${PORT}/#access_token=${jwt}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`);
  await link.getByRole('heading', { name: 'Choose a new password.' }).waitFor({ timeout: 10000 });
  ok(true, 'the link opens the new-password screen, not the workspace');
  await link.reload();
  await link.getByRole('heading', { name: 'Choose a new password.' }).waitFor({ timeout: 10000 });
  ok(true, 'a reload stays on that screen');
  const linkPwds = link.locator('main input[autocomplete="new-password"]');
  const save = link.getByRole('button', { name: 'Set new password' });
  const putsNow = () => calls.filter((c) => c.p.endsWith('/auth/v1/user') && c.m === 'PUT');
  await linkPwds.nth(0).fill('Thirteen-chr1'); await linkPwds.nth(1).fill('Thirteen-chr1'); await save.click();
  await link.waitForSelector('text=no more than 12 characters', { timeout: 4000 });
  ok(putsNow().length === 0, 'a 13-character password is refused');
  await linkPwds.nth(0).fill('Kola-nut7'); await linkPwds.nth(1).fill('Kola-nut7'); await save.click();
  await link.waitForSelector('text=Your password has been changed', { timeout: 6000 });
  ok(putsNow().length === 1 && putsNow()[0].b.password === 'Kola-nut7', 'the new password is saved on the server');
  ok(calls.some((c) => c.p.includes('/auth/v1/logout')), 'sessions are signed out afterwards');
  await link.getByRole('button', { name: 'Go to sign in' }).click();
  await link.waitForTimeout(1500);
  ok(await link.getByRole('heading', { name: 'Choose a new password.' }).count() === 0, 'the person is not left on the reset screen');
  const old = await (await browser.newContext()).newPage();
  await old.goto(`http://localhost:${PORT}/#error=access_denied&error_code=otp_expired&error_description=x`);
  await old.getByRole('heading', { name: 'That link has expired.' }).waitFor({ timeout: 10000 });
  ok(true, 'a used or old link says it has expired');
  await link.close();

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await page.getByRole('tab', { name: 'First-time setup' }).click();
  await page.getByRole('button', { name: /Continue/ }).click();
  await page.getByPlaceholder('e.g. Ominet Digital').fill('Same Name Ltd');
  const selects = page.locator('main select');
  await selects.first().selectOption({ index: 1 });
  if (await selects.nth(1).isVisible().catch(() => false)) await selects.nth(1).selectOption({ index: 1 }).catch(() => {});
  await page.getByRole('button', { name: /Continue/ }).click();
  await page.getByPlaceholder('Your full name').fill('Ada Obi');
  await page.getByPlaceholder('name@organisation.com').fill('ada@example.org');
  const pwds = page.locator('main input[autocomplete="new-password"]');
  await pwds.nth(0).fill('Kola-nut7'); await pwds.nth(1).fill('Kola-nut7');
  await page.locator('main input[type="checkbox"]').check();
  await page.locator('main button[type="submit"]').click();
  await page.waitForSelector('[data-testid="account-exists"]', { timeout: 8000 });
  ok(await page.getByText('An account with this email already exists').isVisible(), 'an existing email is reminded that an account exists');
  await page.getByRole('button', { name: 'Reset my password' }).click();
  ok(await page.locator('main input[type="email"]').inputValue() === 'ada@example.org', 'the reminder leads to reset with the address filled in');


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
  await pg.getByRole('button', { name: 'Account menu' }).click({ timeout: 15000 });
  await pg.getByRole('button', { name: 'Profile & security' }).click();
  await pg.getByRole('tab', { name: /security/i }).or(pg.getByRole('button', { name: /^security$/i })).first().click();
  const cur = pg.locator('main input[autocomplete="current-password"]');
  const nw = pg.locator('main input[autocomplete="new-password"]');
  const go = pg.getByRole('button', { name: 'Change password' });
  const puts = () => seen.filter((c) => c.p.endsWith('/auth/v1/user') && c.m === 'PUT');
  await cur.fill('cortexa'); await nw.nth(0).fill('Newpass-22'); await nw.nth(1).fill('Newpass-22'); await go.click();
  await pg.waitForSelector('text=Current password is incorrect', { timeout: 6000 });
  ok(puts().length === 0, 'a wrong current password changes nothing (including the old demo default)');
  await cur.fill('oldpass1'); await go.click();
  await pg.waitForSelector('text=All other sessions were signed out', { timeout: 6000 });
  ok(puts().length === 1 && puts()[0].b.password === 'Newpass-22', 'the new password reaches the server');
  ok(seen.some((c) => c.p.includes('/auth/v1/logout') && c.q.includes('scope=others')), 'other sessions are signed out');

  ok(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
