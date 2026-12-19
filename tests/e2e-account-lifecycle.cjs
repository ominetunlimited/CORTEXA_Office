// Mock-backend end-to-end test: account lifecycle (backup, deactivate, delete, reactivate) (Stage 10B).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-account-lifecycle.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4231, UID = '11111111-1111-4111-8111-111111111111';
const ORG = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Harbour Trading Ltd', role: 'Managing Director' };
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
  const base = { status: 'active', deactivated_at: null, deletion_requested_at: null, deletion_due_at: null, grace_days: 30, blockers: [], open_tasks: 2, owned_documents: 1, active_delegations: 0, last_export_at: null };
  let acct = { ...base };
  let prof = { name: 'Ada Obi', email: 'ada@example.org', phone: null, country: null, avatar: null, preferences: {} };
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.endsWith('/auth/v1/token')) {
      const b = body();
      if (b.password === 'goodpass') { calls.push({ n: 'reauth_ok' }); return json(route, { access_token: 'fresh.jwt.token', refresh_token: 'r2', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: UID, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } }); }
      calls.push({ n: 'reauth_bad' }); return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }, 400);
    }
    if (p.includes('/auth/v1/logout')) return json(route, {}, 204);
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body();
      calls.push({ n: name, b, auth: req.headers()['authorization'] });
      if (name === 'my_account_status') return json(route, acct);
      if (name === 'export_my_data') { acct.last_export_at = new Date().toISOString(); return json(route, { generated_at: new Date().toISOString(), profile: { email: 'ada@example.org' }, notes: [], tasks: [] }); }
      if (name === 'deactivate_my_account') { acct = { ...acct, status: 'deactivated', deactivated_at: new Date().toISOString() }; return json(route, null); }
      if (name === 'request_account_deletion') { acct = { ...acct, status: 'deletion_pending', deletion_due_at: '2027-01-20T10:00:00Z' }; return json(route, '2027-01-20T10:00:00Z'); }
      if (name === 'reactivate_my_account' || name === 'cancel_account_deletion') { acct = { ...base }; return json(route, null); }
      if (name === 'register_device') return json(route, { status: 'ok' });
      if (name === 'my_profile') return json(route, prof);
      if (name === 'my_devices') return json(route, []);
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      if (name === 'my_notification_settings') return json(route, { email_frequency: 'immediate', quiet_start: null, quiet_end: null, tz: 'UTC', channels: [], policy: { email_enabled: true, push_enabled: true, critical_categories: [] }, push_devices: 0 });
      return json(route, null);
    }
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: corp });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: prof.name, email: 'ada@example.org', phone: null, country: null, avatar: null });
    if (p.endsWith('/rest/v1/roles')) return json(route, [{ key: 'staff', name: 'Staff' }]);
    if (p.endsWith('/rest/v1/memberships')) {
      const row = { org_id: ORG.id, user_id: UID, title: 'Managing Director', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: ORG.role }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
        organisations: { id: ORG.id, name: ORG.name, org_type: 'Corporate', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: null, ref_prefix: 'HTL' } };
      return json(route, [row]);
    }
    return json(route, []);
  });
  await ctx.addInitScript(([uid]) => {
    const s = { access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } };
    localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
  }, [UID]);
  const open = async (path = '/') => {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
  };
  const boot = async () => { await open(); await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 })); };
  const toTab = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('button', { name: 'Profile & security' }).click();
    await page.locator('main').getByRole('button', { name: 'Your data & account', exact: true }).click();
    await page.waitForSelector('text=1. Back up your data', { timeout: 8000 });
  };

  // A. active person: backup, wrong password, deactivate
  await boot(); await toTab();
  ok(await page.locator('text=You have not made a backup yet').count() >= 1, 'the tab says no backup exists yet');
  ok(await page.locator('text=2 open tasks').count() === 1, 'open items are listed before the person decides');
  ok(await page.locator('text=How deactivating, backing up and deleting work').count() === 1, 'the explanation is on the same page');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const d = await dl;
  ok(/^CORTEXA-my-data-\d{4}-\d{2}-\d{2}\.json$/.test(d.suggestedFilename()), 'the backup downloads as a dated JSON file');
  ok(calls.some((c) => c.n === 'export_my_data'), 'the backup comes from the server');
  await page.waitForSelector('text=Last backup:', { timeout: 5000 });
  ok(true, 'the page shows when the last backup was made');

  await page.getByRole('button', { name: 'Deactivate my account' }).click();
  const confirm = page.getByRole('button', { name: 'Deactivate', exact: true });
  ok(await confirm.isDisabled(), 'deactivate is disabled until the password is typed');
  await page.locator('input[autocomplete="current-password"]').fill('wrong');
  await confirm.click();
  await page.waitForSelector('text=Incorrect email or password', { timeout: 5000 });
  ok(!calls.some((c) => c.n === 'deactivate_my_account'), 'a wrong password never reaches the deactivate call');
  await page.locator('input[autocomplete="current-password"]').fill('goodpass');
  await confirm.click();
  await page.waitForSelector('text=Sign in again whenever you want to reactivate it', { timeout: 8000 });
  const dc = calls.find((c) => c.n === 'deactivate_my_account');
  ok(!!dc && dc.auth === 'Bearer fresh.jwt.token', 'deactivation runs with the fresh sign-in, not the old session');
  ok(true, 'the person is told the account is deactivated and how to come back');

  // B. reload: deactivated person gets the hold screen, not a workspace
  await open();
  await page.waitForSelector('text=Your account is deactivated.', { timeout: 10000 });
  ok(await page.locator(`text=${ORG.name}`).count() === 0, 'a deactivated person sees no workspace');
  ok(await page.getByRole('button', { name: 'Reactivate my account' }).count() === 1, 'a Reactivate button is offered');
  await page.getByRole('button', { name: 'Reactivate my account' }).click();
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  ok(calls.some((c) => c.n === 'reactivate_my_account'), 'reactivating calls the server and the workspace opens');

  // C. delete needs the typed word
  await toTab();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const sched = page.getByRole('button', { name: 'Schedule deletion' });
  await page.locator('input[autocomplete="current-password"]').fill('goodpass');
  ok(await sched.isDisabled(), 'delete stays disabled until DELETE is typed');
  await page.locator('input[autocomplete="off"]').fill('delete');
  ok(await sched.isDisabled(), 'the confirmation word is case sensitive');
  await page.locator('input[autocomplete="off"]').fill('DELETE');
  await sched.click();
  await page.waitForSelector('text=Deletion is scheduled for 30 days', { timeout: 8000 });
  ok(calls.some((c) => c.n === 'request_account_deletion' && c.auth === 'Bearer fresh.jwt.token'), 'deletion runs with the fresh sign-in');
  await open();
  await page.waitForSelector('text=Your account is scheduled for deletion.', { timeout: 10000 });
  ok(await page.locator('text=20 January 2027').count() >= 1 || await page.locator('text=2027').count() >= 1, 'the screen shows when the deletion will happen');
  ok(await page.getByRole('button', { name: 'Cancel deletion and restore my account' }).count() === 1, 'a Cancel deletion button is offered');
  await page.getByRole('button', { name: 'Cancel deletion and restore my account' }).click();
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  ok(calls.some((c) => c.n === 'cancel_account_deletion'), 'cancelling calls the server and the workspace opens');

  // D. the only administrator is blocked and told why
  acct = { ...base, blockers: [{ org_id: ORG.id, org_name: ORG.name }] };
  await open(); await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  await toTab();
  ok(await page.locator('text=only owner or administrator of').count() >= 1, 'the blocker names the organisation');
  ok(await page.getByRole('button', { name: 'Deactivate my account' }).isDisabled() && await page.getByRole('button', { name: 'Delete my account' }).isDisabled(), 'both buttons are disabled for the only administrator');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})();
