// Mock-backend end-to-end test for notification delivery (Stage 8): preferences, organisation policy, failure queue,
// real-time inbox updates over a (simulated) Realtime socket, and links from emails.
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-notifications.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4208, UID = '11111111-1111-4111-8111-111111111111';
const ORG = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Harbour Trading Ltd', role: 'Managing Director' };
const NID = '77777777-7777-4777-8777-777777777771', GONE = '77777777-7777-4777-8777-777777777999';
const FAIL = '88888888-8888-4888-8888-888888888881';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (process.env.DBG) console.log('CONSOLE', m.type(), m.text().slice(0, 200)); });
  page.on('request', (r) => { if (process.env.DBG && r.url().includes('notifications')) console.log('REQ', r.method(), r.url().slice(0, 160), r.headers()['accept']); });
  page.on('response', async (r) => { if (process.env.DBG && r.url().includes('id=eq')) console.log('RESP', r.status(), (await r.text()).slice(0, 120)); });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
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
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      return json(route, null);
    }
    if (p.endsWith('/rest/v1/notifications')) {
      const want = url.searchParams.get('id');
      if (want) return json(route, want === 'eq.' + NID ? [taskNotif] : []);     /* a lookup by id: only the recipient's own row exists */
      return json(route, [taskNotif]);
    }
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

  // 1. preferences
  await boot();
  ok(true, 'signs in against the mocked backend');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Profile & security' }).click();
  await page.locator('main').getByRole('button', { name: 'Notifications', exact: true }).click();
  await page.waitForSelector('text=Where you are told', { timeout: 8000 }).catch(async (e) => { console.log('DEBUG', (await page.locator('main').innerText()).slice(0, 600), JSON.stringify(calls.slice(-5))); throw e; });
  ok(await page.getByText('Email frequency').isVisible(), 'the Notifications tab shows channels, frequency and quiet hours');
  const approvalsRow = page.locator('tr', { hasText: 'Approvals' });
  ok(await approvalsRow.getByText('Critical').isVisible() && await approvalsRow.getByRole('switch').first().isDisabled(), 'a critical category is labelled and cannot be switched off');
  ok(await page.getByText('Browser notifications have not been set up for this workspace yet').isVisible(), 'push says plainly that it has not been set up when no key is configured');
  await page.locator('tr', { hasText: 'Meetings' }).getByRole('switch').first().click();
  await page.getByLabel('Daily summary').check();
  await page.getByText('From').locator('input').fill('21:00');
  await page.getByText('Until').locator('input').fill('07:00');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await page.waitForSelector('text=Notification settings saved', { timeout: 6000 });
  const sv = calls.find((c) => c.n === 'save_notification_settings');
  ok(sv && sv.b.p_org === ORG.id && sv.b.p_frequency === 'daily' && sv.b.p_quiet_start === '21:00' && sv.b.p_quiet_end === '07:00', 'the saved frequency and quiet hours reach the database call');
  ok(sv && sv.b.p_channels.find((c) => c.category === 'Meetings').email === false && sv.b.p_channels.find((c) => c.category === 'Tasks').email === true, 'the category switches are sent as chosen');

  // 2. organisation policy and failure queue
  await page.getByRole('button', { name: 'Account menu' }).click().catch(() => {});
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Admin Console' }).first().click();
  await page.locator('main').getByRole('button', { name: 'Notifications', exact: true }).click();
  await page.waitForSelector('text=Delivery policy', { timeout: 8000 });
  await page.waitForSelector('text=mail provider returned 503', { timeout: 8000 });
  ok(await page.getByText('Ben Okoye').isVisible(), 'the failure queue lists the person and the reason');
  ok(!(await page.getByText('Reconcile October').count()), 'the failure queue shows no item content');
  await page.getByText('Send notification emails').locator('..').getByRole('switch').click();
  await page.waitForSelector('text=Delivery policy saved', { timeout: 6000 });
  const pol = calls.find((c) => c.n === 'set_notification_policy');
  ok(pol && pol.b.p_email === false && pol.b.p_push === true && pol.b.p_critical.join() === 'Approvals,Deadlines', 'switching email off sends the whole policy');
  await page.getByLabel('Meetings', { exact: true }).click();
  await page.waitForTimeout(800);
  ok(calls.filter((c) => c.n === 'set_notification_policy').pop().b.p_critical.includes('Meetings'), 'a category can be made critical');
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.waitForSelector('text=Nothing has failed', { timeout: 6000 });
  ok(calls.some((c) => c.n === 'retry_delivery' && c.b.p_id === FAIL && c.b.p_org === ORG.id), 'Retry sends that delivery back to the queue and the list clears');

  // 3. real-time
  ok(!!joined && joined.topic.includes('inbox'), 'the app opens a Realtime channel for the inbox');
  ok(joined.wanted.some((w) => w.table === 'notifications' && w.event === 'INSERT' && w.filter === `user_id=eq.${UID}`), 'filtered to my own notifications');
  pushInsert({ id: '77777777-7777-4777-8777-777777777772', org_id: ORG.id, user_id: UID, category: 'Approvals', title: 'Approval waiting for you', body: 'x', link: { name: 'approvals' }, read_at: null, created_at: new Date().toISOString() });
  await page.waitForSelector('text=Approval waiting for you', { timeout: 6000 });
  ok(true, 'a notification written on the server appears at once, without a refresh');

  // 4. links from emails
  await boot(`/?n=${NID}`);
  await page.waitForSelector('text=Tasks', { timeout: 8000 });
  await page.waitForFunction(() => !location.search.includes('n='), null, { timeout: 5000 });
  ok(true, 'the link is removed from the address bar');
  ok(calls.some((c) => c.n === 'mark_notifications_read' && c.b.p_id === NID), 'opening it marks that notification read');
  ok(await page.getByRole('heading', { name: /Tasks/i }).first().isVisible().catch(() => false), 'and takes the person to the item\'s screen');
  await page.goto(`http://localhost:${PORT}/?n=${GONE}`);
  await page.waitForSelector('text=That item is no longer available to you', { timeout: 8000 }).catch(async (e) => { console.log('DEBUG', page.url(), calls.filter((c) => c.n === 'mark_notifications_read').length, await page.evaluate(() => sessionStorage.getItem('cortexa.open-notification')), (await page.locator('body').innerText()).slice(0, 300)); throw e; });
  ok(true, 'a link to something the person cannot see says so plainly');
  await boot('/?n=not-a-valid-id');
  ok(!(await page.getByText('no longer available').count()), 'a malformed link is ignored');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors[0] : ''}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
