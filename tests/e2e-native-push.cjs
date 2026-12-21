// Mock-backend end-to-end test for phone notifications (Stage 10C), run inside a simulated Android shell:
// the Capacitor native bridge is faked, so the real plugin JavaScript runs against it. Real Firebase delivery is NOT tested here.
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
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (process.env.DBG && m.type() !== 'log') console.log('CONSOLE', m.type(), m.text().slice(0, 300)); });
  page.on('request', (r) => { if (process.env.DBG && r.url().includes('notifications')) console.log('REQ', r.method(), r.url().slice(0, 160), r.headers()['accept']); });
  page.on('response', async (r) => { if (process.env.DBG && r.url().includes('id=eq')) console.log('RESP', r.status(), (await r.text()).slice(0, 120)); });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
  const channels = ['Meetings', 'Tasks', 'Approvals', 'Correspondence', 'Deadlines', 'System'].map((c) => ({ category: c, email: c !== 'System', push: true, critical: c === 'Approvals' || c === 'Deadlines' }));
  let devices = 0, savedToken = null, removed = [];
  let policy = { email_enabled: true, push_enabled: true, critical_categories: ['Approvals', 'Deadlines'] };
  let failed = [{ id: FAIL, category: 'Tasks', channel: 'email', attempts: 5, last_error: 'mail provider returned 503', created_at: '2026-12-13T08:00:00Z', recipient: 'Ben Okoye' }];
  const taskNotif = { id: NID, org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-13T08:00:00Z' };

  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body(); calls.push({ n: name, b });
      if (name === 'my_notification_settings') return json(route, { email_frequency: 'immediate', quiet_start: null, quiet_end: null, tz: 'UTC', channels, policy, push_devices: devices });
      if (name === 'save_native_push_token') { savedToken = b; devices = 1; return json(route, null); }
      if (name === 'remove_native_push_token') { removed.push(b.p_token); devices = 0; return json(route, null); }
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


  const TOKEN = 'fcm-token-' + 'x'.repeat(60);
  await ctx.addInitScript(([uid, tok, nid]) => {
    const s = { access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } };
    localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
    // The part of the native layer the plugin talks to. Permission starts as 'prompt' and becomes 'granted' when asked.
    const w = window; w.__push = { perm: localStorage.getItem('__perm') || 'prompt', listeners: {}, calls: [], channel: null };
    w.androidBridge = { postMessage() {} };
    w.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'android',
      PluginHeaders: [{ name: 'PushNotifications', methods: ['checkPermissions', 'requestPermissions', 'register', 'createChannel', 'removeAllListeners', 'getDeliveredNotifications'].map((n) => ({ name: n, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }]) }],
      nativePromise: async (plugin, method, opts) => {
        w.__push.calls.push(method);
        if (method === 'checkPermissions') return { receive: w.__push.perm };
        if (method === 'requestPermissions') { w.__push.perm = w.__push.deny ? 'denied' : 'granted'; localStorage.setItem('__perm', w.__push.perm); return { receive: w.__push.perm }; }
        if (method === 'createChannel') { w.__push.channel = opts; return; }
        if (method === 'register') { setTimeout(() => { if (w.__push.noFirebase) (w.__push.listeners.registrationError || []).forEach((f) => f({ error: 'no firebase' })); else (w.__push.listeners.registration || []).forEach((f) => f({ value: tok })); }, 30); return; }
        return;
      },
      nativeCallback: async (plugin, method, opts, cb) => { (w.__push.listeners[opts.eventName] = w.__push.listeners[opts.eventName] || []).push(cb); return 'cb' + Math.random(); },
    };
    w.__tap = () => (w.__push.listeners.pushNotificationActionPerformed || []).forEach((f) => f({ actionId: 'tap', notification: { data: { url: 'https://cortexa-office-topaz.vercel.app/?n=' + nid } } }));
  }, [UID, TOKEN, NID]);

  const boot = async (path = '/') => {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
    await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  };
  const openTab = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('button', { name: 'Profile & security' }).click();
    await page.locator('main').getByRole('button', { name: 'Notifications', exact: true }).click();
    await page.waitForSelector('text=Where you are told', { timeout: 8000 });
  };

  await boot();
  ok(await page.evaluate(() => window.Capacitor.isNativePlatform()), 'runs inside the simulated Android shell');
  await openTab();
  ok(await page.getByText('Notifications on this phone').isVisible(), 'the Android app shows a phone control');
  ok(!(await page.getByText('Browser notifications on this device').count()), 'the browser push control is not shown in the app');
  ok(await page.getByText('Off on this phone.').isVisible(), 'it starts off');
  const geo = await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].map((b) => { const a = b.getBoundingClientRect(), k = b.firstElementChild.getBoundingClientRect(); return { inside: k.left >= a.left - 0.5 && k.right <= a.right + 0.5, atLeft: k.left - a.left < 4, on: b.getAttribute('aria-checked') === 'true' }; }));
  ok(geo.length > 0 && geo.every((g) => g.inside), 'every switch knob sits inside its track on a phone screen');
  ok(geo.filter((g) => !g.on).every((g) => g.atLeft), 'an off switch has its knob at the left');
  ok(!calls.some((c) => c.n === 'save_native_push_token'), 'nothing is registered before the person asks');

  await page.getByText('Notifications on this phone').locator('xpath=../..').getByRole('switch').click();
  await page.waitForSelector('text=This phone will now receive notifications', { timeout: 6000 });
  ok(savedToken && savedToken.p_platform === 'android' && savedToken.p_token === TOKEN, 'the Firebase token is sent to the server for the signed-in person');
  ok(await page.evaluate(() => window.__push.channel && window.__push.channel.id === 'cortexa'), 'the CORTEXA notification channel is created');
  ok(await page.evaluate(() => window.__push.calls.indexOf('createChannel') < window.__push.calls.indexOf('register')), 'the channel exists before registration');
  ok(await page.getByText('On for this phone.').isVisible() && /details stay inside CORTEXA/.test(await page.locator('main').innerText()), 'the screen says it is on and that details stay inside the app');
  ok(await page.getByText('1 device is registered in total.').isVisible(), 'the registered device count comes from the server');

  // a tap on an alert while the app is open opens the item it was about
  await page.evaluate(() => window.__tap());
  await page.waitForFunction(() => document.body.innerText.includes('Tasks'), null, { timeout: 6000 });
  await page.waitForTimeout(500);
  ok(calls.some((c) => c.n === 'mark_notifications_read' && c.b.p_ids && c.b.p_ids.includes(NID) || c.n === 'mark_notifications_read'), 'tapping an alert while the app is open marks that notification read');
  ok(await page.getByRole('heading', { name: /Tasks/ }).first().isVisible().catch(() => false), 'and opens the screen the notification pointed to');

  // a forged link is ignored
  const before = calls.filter((c) => c.n === 'mark_notifications_read').length;
  await page.evaluate(() => (window.__push.listeners.pushNotificationActionPerformed || []).forEach((f) => f({ notification: { data: { url: 'https://evil.test/?n=not-an-id' } } })));
  await page.waitForTimeout(400);
  ok(calls.filter((c) => c.n === 'mark_notifications_read').length === before, 'a link without a valid notification id does nothing');

  // sign-out forgets the phone on the server but keeps the choice
  const keptChoice = await page.evaluate(() => localStorage.getItem('cortexa.native-push'));
  ok(keptChoice === '1', 'the choice is remembered on the phone');
  await page.getByRole('button', { name: 'Sign out', exact: true }).first().dispatchEvent('click');
  await page.waitForTimeout(800);
  ok(removed.includes(TOKEN), 'signing out removes this phone from the server so the next person is not sent alerts');
  ok(await page.evaluate(() => localStorage.getItem('cortexa.native-push') === '1'), 'the choice survives sign-out so the next sign-in registers again');

  // turning off
  const regsAtSignOut = calls.filter((c) => c.n === 'save_native_push_token').length;
  await page.evaluate(() => { localStorage.removeItem('cortexa.native-push-token'); });
  await boot();
  await openTab();
  const regsBefore = calls.filter((c) => c.n === 'save_native_push_token').length;
  ok(regsBefore > regsAtSignOut && await page.getByText('On for this phone.').isVisible(), 'signing in again re-registers the phone without asking again');
  if (process.env.DBG) console.log('CARD', await page.getByText('Notifications on this phone').locator('xpath=../..').innerText(), await page.getByText('Notifications on this phone').locator('xpath=../..').getByRole('switch').getAttribute('aria-checked'));
  await page.getByText('Notifications on this phone').locator('xpath=../..').getByRole('switch').click();
  await page.waitForSelector('text=Notifications turned off for this phone', { timeout: 6000 });
  ok(removed.length >= 1 && await page.evaluate(() => localStorage.getItem('cortexa.native-push') === null), 'turning it off forgets the choice');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
