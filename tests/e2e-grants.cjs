// Mock-backend end-to-end test: the two-device limit (chooser at sign-in, Devices tab, signed-out device).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-notifications.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4213, UID = '11111111-1111-4111-8111-111111111111';
const ORG = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Harbour Trading Ltd', role: 'Managing Director' };
const NID = '77777777-7777-4777-8777-777777777771', GONE = '77777777-7777-4777-8777-777777777999';
const FAIL = '88888888-8888-4888-8888-888888888881';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (process.env.DBG) console.log('CONSOLE', m.type(), m.text().slice(0, 200)); });
  page.on('request', (r) => { if (process.env.DBG && r.url().includes('notifications')) console.log('REQ', r.method(), r.url().slice(0, 160), r.headers()['accept']); });
  page.on('response', async (r) => { if (process.env.DBG && r.url().includes('id=eq')) console.log('RESP', r.status(), (await r.text()).slice(0, 120)); });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const BEN = '22222222-2222-4222-8222-222222222222'; let grants = []; let cfgLock = { mode: 'user' }; let regMode = 'ok'; let prof = { name: 'Ada Obi', email: 'ada@example.org', phone: null, country: null, avatar: null, preferences: {} };
  let devices = [{ id: 'dddddddd-0000-4000-8000-000000000001', label: 'Chrome · Windows', last_seen_at: '2026-12-14T10:00:00Z', created_at: '2026-12-10T08:00:00Z', current: false }, { id: 'dddddddd-0000-4000-8000-000000000002', label: 'Safari · iOS', last_seen_at: '2026-12-14T11:30:00Z', created_at: '2026-12-12T09:00:00Z', current: false }];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
  const channels = ['Meetings', 'Tasks', 'Approvals', 'Correspondence', 'Deadlines', 'System'].map((c) => ({ category: c, email: c !== 'System', push: true, critical: c === 'Approvals' || c === 'Deadlines' }));
  let policy = { email_enabled: true, push_enabled: true, critical_categories: ['Approvals', 'Deadlines'] };
  let failed = [{ id: FAIL, category: 'Tasks', channel: 'email', attempts: 5, last_error: 'mail provider returned 503', created_at: '2026-12-13T08:00:00Z', recipient: 'Ben Okoye' }];
  const taskNotif = { id: NID, org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-13T08:00:00Z' };

  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.endsWith('/auth/v1/token')) { const b = body(); if (b.password === 'goodpass') { calls.push({ n: 'unlock_ok' }); return json(route, { access_token: 'x.y.z', refresh_token: 'r2', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: UID, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } }); } calls.push({ n: 'unlock_bad' }); return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }, 400); }
    if (p.includes('/auth/v1/logout')) return json(route, {}, 204);
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body(); calls.push({ n: name, b });
      if (name === 'my_notification_settings') return json(route, { email_frequency: 'immediate', quiet_start: null, quiet_end: null, tz: 'UTC', channels, policy, push_devices: 0 });
      if (name === 'save_notification_settings') return json(route, null);
      if (name === 'set_notification_policy') { policy = { email_enabled: b.p_email, push_enabled: b.p_push, critical_categories: b.p_critical }; return json(route, null); }
      if (name === 'list_failed_deliveries') return json(route, failed);
      if (name === 'retry_delivery') { failed = []; return json(route, null); }
      if (name === 'mark_notifications_read') return json(route, 1);
      if (name === 'register_device') return json(route, regMode === 'limit' ? { status: 'limit', max: 2, devices } : regMode === 'revoked' ? { status: 'revoked' } : { status: 'ok' });
      if (name === 'replace_device') { regMode = 'ok'; devices = devices.filter((d) => d.id !== b.p_revoke).concat([{ id: 'dddddddd-0000-4000-8000-000000000003', label: 'Chrome · Linux', last_seen_at: new Date().toISOString(), created_at: new Date().toISOString(), current: true }]); return json(route, { status: 'ok' }); }
      if (name === 'issue_access_grant') { if (b.p_permission === 'finance.manage') return json(route, { message: 'you can only grant permissions you hold through your own role', code: '42501' }, 400); const id = 'cccccccc-0000-4000-8000-00000000000' + (grants.length + 1); grants.unshift({ id, org_id: ORG.id, user_id: b.p_user, permission: b.p_permission, purpose: b.p_purpose, issued_by: UID, starts_at: new Date(Date.now() - 1000).toISOString(), expires_at: new Date(Date.now() + b.p_minutes * 60000).toISOString(), single_use: b.p_single_use, used_at: null, revoked_at: null, created_at: new Date().toISOString() }); return json(route, id); }
      if (name === 'revoke_access_grant') { const g = grants.find((x) => x.id === b.p_grant); if (g) g.revoked_at = new Date().toISOString(); return json(route, null); }
      if (name === 'update_org_config') { if (b.p_section === 'lock_screen') cfgLock = b.p_value; return json(route, null); }
      if (name === 'my_profile') return json(route, prof);
      if (name === 'update_my_profile') { if (b.p_name) prof.name = b.p_name; if (b.p_phone !== null) prof.phone = b.p_phone || null; if (b.p_avatar !== null) prof.avatar = ['', 'remove'].includes(b.p_avatar) ? null : b.p_avatar; return json(route, null); }
      if (name === 'update_my_preferences') { prof.preferences = { ...prof.preferences, ...b.p_prefs }; return json(route, prof.preferences); }
      if (name === 'my_devices') return json(route, devices);
      if (name === 'revoke_device') { devices = devices.filter((d) => d.id !== b.p_device); return json(route, null); }
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      return json(route, null);
    }
    if (p.endsWith('/rest/v1/notifications')) {
      const want = url.searchParams.get('id');
      if (want) return json(route, want === 'eq.' + NID ? [taskNotif] : []);     /* a lookup by id: only the recipient's own row exists */
      return json(route, [taskNotif]);
    }
    if (p.endsWith('/rest/v1/invitations')) return json(route, [{ id: 'c0000000-0000-4000-8000-0000000000c1', email: 'new.hire@example.org', title: 'Staff', status: 'pending', expires_at: '2027-01-10T00:00:00Z', emailed_at: null, email_error: null, roles: { name: 'Staff' } }]);
    if (p.endsWith('/rest/v1/access_grants')) return json(route, grants);
    if (p.endsWith('/rest/v1/permissions')) return json(route, [{ key: 'finance.view', description: 'View financial records', sensitive: true }, { key: 'finance.manage', description: 'Create and change financial records', sensitive: true }, { key: 'users.manage', description: 'Invite, suspend, reactivate and remove staff', sensitive: true }, { key: 'documents.approve', description: 'Approve or reject documents', sensitive: false }]);
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: { ...corp, lock_screen: cfgLock } });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: prof.name, email: 'ada@example.org', phone: prof.phone, country: prof.country, avatar: prof.avatar });
    if (p.endsWith('/rest/v1/roles')) return json(route, [{ key: 'staff', name: 'Staff' }]);
    if (p.endsWith('/rest/v1/memberships')) {
      const row = { org_id: ORG.id, user_id: UID, title: 'Managing Director', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: ORG.role }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
        organisations: { id: ORG.id, name: ORG.name, org_type: 'Corporate', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: null, ref_prefix: 'HTL' } };
      return json(route, [row, { ...row, user_id: BEN, title: 'Finance Officer', roles: { key: 'staff', name: 'Staff' }, profiles: { full_name: 'Ben Okoye', email: 'ben@example.org' } }]);
    }
    return json(route, []);
  });

  // A simulated Realtime socket: it speaks enough of the Phoenix protocol for the client to join, then the test pushes one insert.
  let socket = null, joined = null;
  await page.routeWebSocket(/mock\.supabase\.co\/realtime/, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      const arr = Array.isArray(m);
      const [joinRef, ref, topic, event, payload] = arr ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload];
      const send = (e, pl, r = ref) => ws.send(JSON.stringify(arr ? [joinRef, r, topic, e, pl] : { join_ref: joinRef, ref: r, topic, event: e, payload: pl }));
      if (event === 'heartbeat') return ws.send(JSON.stringify(arr ? [null, ref, 'phoenix', 'phx_reply', { status: 'ok', response: {} }] : { ref, topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok', response: {} } }));
      if (event === 'phx_join') {
        const wanted = payload && payload.config && payload.config.postgres_changes || [];
        joined = { topic, wanted, joinRef, arr };
        send('phx_reply', { status: 'ok', response: { postgres_changes: wanted.map((w, i) => ({ id: i + 1, ...w })) } });
      }
    });
  });
  const pushInsert = (record) => {
    const pl = { ids: joined.wanted.map((_, i) => i + 1), data: { schema: 'public', table: 'notifications', type: 'INSERT', commit_timestamp: new Date().toISOString(), columns: [], record, old_record: {}, errors: null } };
    socket.send(JSON.stringify(joined.arr ? [null, null, joined.topic, 'postgres_changes', pl] : { topic: joined.topic, event: 'postgres_changes', payload: pl }));
  };

  await ctx.addInitScript(([uid]) => {
    const s = { access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } };
    localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
  }, [UID]);

  const boot = async (path = '/') => {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
    await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  };




  await boot();
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
  await page.waitForSelector('button[aria-label="Account menu"]', { timeout: 15000 });

  // open Admin, Temporary access
  await openModule(page, 'Organisation Admin');
  await page.getByRole('button', { name: 'Temporary access', exact: true }).click();
  await page.waitForSelector('text=Give temporary access', { timeout: 8000 });
  ok(await page.getByText('Nothing issued yet').isVisible(), 'an empty list says so plainly');
  const selects = page.locator('main select');
  // 1. validation: reason required
  await selects.nth(0).selectOption({ label: 'Ben Okoye, Finance Officer' });
  await selects.nth(1).selectOption({ label: 'View financial records (sensitive)' });
  await page.getByRole('button', { name: 'Issue access' }).click();
  ok(await page.getByText('Say briefly why this access is needed').isVisible(), 'a reason is required before access is issued');
  ok(!calls.some((c) => c.n === 'issue_access_grant'), 'nothing is sent to the server without a reason');
  // 2. server refusal surfaces in plain words
  await selects.nth(1).selectOption({ label: 'Create and change financial records (sensitive)' });
  await page.getByPlaceholder(/cover the finance desk/).fill('Month end close');
  await page.getByRole('button', { name: 'Issue access' }).click();
   await page.waitForSelector('text=You can only grant access that your own role already holds', { timeout: 6000 });
  ok(true, 'a refusal from the server is shown in plain words');
  // 3. issue
  await selects.nth(1).selectOption({ label: 'View financial records (sensitive)' });
  await selects.nth(2).selectOption('1440');
  await page.getByRole('button', { name: 'Issue access' }).click();
  await page.waitForSelector('text=Temporary access issued', { timeout: 6000 });
  const iss = calls.filter((c) => c.n === 'issue_access_grant').pop();
  ok(iss && iss.b.p_user === BEN && iss.b.p_permission === 'finance.view' && iss.b.p_minutes === 1440 && iss.b.p_purpose === 'Month end close', 'the right person, permission, duration and reason reach the server');
  await page.waitForSelector('td >> text=Ben Okoye', { timeout: 6000 });
  ok(await page.locator('td >> text=Active').count() === 1, 'the grant is listed as active');
  ok(!(await page.getByRole('option', { name: /Invite, suspend/ }).count()), 'administration permissions are not offered for lending');
  // 4. revoke
  await page.getByRole('button', { name: 'Revoke access for Ben Okoye' }).click();
  await page.getByRole('button', { name: 'Revoke', exact: true }).last().click();
  await page.waitForSelector('text=Access revoked', { timeout: 6000 });
  ok(calls.some((c) => c.n === 'revoke_access_grant'), 'revoking calls the server');
  await page.waitForSelector('td >> text=Revoked', { timeout: 6000 });
  ok(await page.getByRole('button', { name: 'Revoke access for Ben Okoye' }).count() === 0, 'a revoked grant has no revoke button');

  // 5. my own temporary access, and the client follows a live grant
  grants.unshift({ id: 'cccccccc-0000-4000-8000-0000000000aa', org_id: ORG.id, user_id: UID, permission: 'documents.approve', purpose: 'Cover for the Director', issued_by: BEN, starts_at: new Date(Date.now() - 1000).toISOString(), expires_at: new Date(Date.now() + 3600000).toISOString(), single_use: false, used_at: null, revoked_at: null, created_at: new Date().toISOString() });
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Profile & security' }).click();
  await page.locator('main').getByRole('button', { name: 'Temporary access', exact: true }).click();
  await page.waitForSelector('text=Cover for the Director', { timeout: 6000 });
  ok(await page.getByText('Approve or reject documents').isVisible(), 'the person sees what has been lent to them, with the reason and end time');

  // 6. organisation policy for the lock screen
  await openModule(page, 'Organisation Admin');
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.waitForSelector('text=Choose whether people may pick their own background', { timeout: 8000 });
  await page.getByLabel('The same background for everyone').check();
  await page.locator('main').getByRole('button', { name: 'Orbital Indigo' }).click();
  await page.getByRole('button', { name: 'Save lock screen setting' }).click();
  await page.waitForSelector('text=Lock screen setting saved', { timeout: 6000 });
  ok(calls.some((c) => c.n === 'update_org_config' && c.b.p_section === 'lock_screen' && c.b.p_value.mode === 'fixed' && c.b.p_value.background === 'navy'), 'the organisation policy is saved on the server');
  await page.keyboard.press('Control+Alt+l');
  await page.waitForSelector('[data-testid="lock-screen"]', { timeout: 6000 });
  ok(/-gradient/.test(await page.locator('[data-testid="lock-screen"] .cx-lock-kenburns').first().evaluate((e) => e.style.background)), 'a fixed organisation background overrides the personal choice');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})();
