// Mock-backend end-to-end test: the two-device limit (chooser at sign-in, Devices tab, signed-out device).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-notifications.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4210, UID = '11111111-1111-4111-8111-111111111111';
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
  let regMode = 'limit';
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
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: corp });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: 'Ada Obi', email: 'ada@example.org' });
    if (p.endsWith('/rest/v1/roles')) return json(route, [{ key: 'staff', name: 'Staff' }]);
    if (p.endsWith('/rest/v1/memberships')) {
      const row = { org_id: ORG.id, user_id: UID, title: 'Managing Director', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: ORG.role }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
        organisations: { id: ORG.id, name: ORG.name, org_type: 'Corporate', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: null, ref_prefix: 'HTL' } };
      return json(route, [row]);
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


  // 1. a third device is held at the chooser
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
  await page.waitForSelector('text=signed in on 2 devices already', { timeout: 15000 });
  ok(await page.getByText('Chrome · Windows').isVisible() && await page.getByText('Safari · iOS').isVisible(), 'both existing devices are listed');
  ok(!(await page.getByText(ORG.name).count()), 'no organisation content is shown while at the limit');
  ok(await page.getByRole('button', { name: 'Cancel and sign out here' }).isVisible(), 'the person can back out');

  // 2. choosing one admits this device
  await page.getByRole('button', { name: 'Sign out Chrome · Windows' }).click();
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  const rep = calls.find((c) => c.n === 'replace_device');
  ok(rep && rep.b.p_revoke === 'dddddddd-0000-4000-8000-000000000001' && /\S/.test(rep.b.p_label), 'the chosen device is sent to the server with this device\'s label');
  ok(calls.filter((c) => c.n === 'register_device').length >= 2, 'the workspace opens only after the server admits this device');

  // 3. the Devices tab
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Profile & security' }).click();
  await page.locator('main').getByRole('button', { name: 'Devices', exact: true }).click();
  await page.waitForSelector('text=Devices signed in to your account', { timeout: 8000 });
  await page.waitForSelector('text=Safari · iOS', { timeout: 8000 });
  ok(await page.getByText('This device', { exact: true }).isVisible(), 'this device is marked');
  ok(await page.getByRole('button', { name: 'Sign out Chrome · Linux' }).count() === 0, 'this device has no sign-out button here');
  await page.getByRole('button', { name: 'Sign out Safari · iOS' }).click();
  await page.waitForSelector('text=Safari · iOS was signed out', { timeout: 6000 });
  ok(calls.some((c) => c.n === 'revoke_device' && c.b.p_device === 'dddddddd-0000-4000-8000-000000000002'), 'signing out another device calls the server for that device');

  // 4. a device that was signed out elsewhere is turned away
  regMode = 'revoked';
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
  await page.waitForFunction(() => /sign in/i.test(document.body.innerText), null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  ok(!(await page.getByText(ORG.name).count()), 'a signed-out device does not open the workspace');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors[0] : ''}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
