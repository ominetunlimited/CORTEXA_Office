// Mock-backend end-to-end test: configuration history, rollback preview and restore (Stage 2B).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-config-history.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4221, UID = '11111111-1111-4111-8111-111111111111';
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
  let revs = [
    { revision: 3, template_version: 1, reason: 'edit', sections: ['terminology'], actor_name: 'Ada Obi', created_at: '2026-12-15T10:00:00Z', is_current: true },
    { revision: 2, template_version: 1, reason: 'edit', sections: ['departments'], actor_name: 'Ada Obi', created_at: '2026-12-14T10:00:00Z', is_current: false },
    { revision: 1, template_version: 1, reason: 'created', sections: ['terminology', 'departments'], actor_name: 'Ada Obi', created_at: '2026-12-13T10:00:00Z', is_current: false } ];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });
  let diffRows = [{ section: 'departments', change: 'changed', added: [], removed: ['procurement'] }, { section: 'privacy', change: 'changed', added: [], removed: [] }];
  let rollFail = false;
  let regMode = 'ok'; let prof = { name: 'Ada Obi', email: 'ada@example.org', phone: null, country: null, avatar: null, preferences: {} };
  let devices = [];
  const channels = [], failed = []; let policy = { email_enabled: true, push_enabled: true, critical_categories: [] };
  const taskNotif = { id: 'n1', org_id: ORG.id, user_id: UID, category: 'Tasks', title: 't', body: 'b', link: {}, read_at: null, created_at: '2026-12-13T08:00:00Z' }; const NID = 'n1';
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.endsWith('/auth/v1/token')) { const b = body(); if (b.password === 'goodpass') { calls.push({ n: 'unlock_ok' }); return json(route, { access_token: 'x.y.z', refresh_token: 'r2', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: UID, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } }); } calls.push({ n: 'unlock_bad' }); return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }, 400); }
    if (p.includes('/auth/v1/logout')) return json(route, {}, 204);
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body(); calls.push({ n: name, b });
      if (name === 'config_revisions') return json(route, revs);
      if (name === 'config_revision_diff') return json(route, diffRows);
      if (name === 'rollback_org_config') { if (rollFail) return json(route, { code: '22023', message: 'the configuration already matches this revision' }, 400); revs = [{ revision: 4, template_version: 1, reason: 'rollback to revision ' + b.p_revision, sections: ['departments'], actor_name: 'Ada Obi', created_at: '2026-12-16T10:00:00Z', is_current: true }, ...revs.map((r) => ({ ...r, is_current: false }))]; return json(route, 4); }
      if (name === 'template_upgrade_status') return json(route, [{ sector_key: 'corporate', current_version: 1, latest_version: 1, upgrade_available: false, additions: [] }]);
      if (name === 'my_notification_settings') return json(route, { email_frequency: 'immediate', quiet_start: null, quiet_end: null, tz: 'UTC', channels, policy, push_devices: 0 });
      if (name === 'save_notification_settings') return json(route, null);
      if (name === 'set_notification_policy') { policy = { email_enabled: b.p_email, push_enabled: b.p_push, critical_categories: b.p_critical }; return json(route, null); }
      if (name === 'list_failed_deliveries') return json(route, failed);
      if (name === 'retry_delivery') { failed = []; return json(route, null); }
      if (name === 'mark_notifications_read') return json(route, 1);
      if (name === 'register_device') return json(route, regMode === 'limit' ? { status: 'limit', max: 2, devices } : regMode === 'revoked' ? { status: 'revoked' } : { status: 'ok' });
      if (name === 'replace_device') { regMode = 'ok'; devices = devices.filter((d) => d.id !== b.p_revoke).concat([{ id: 'dddddddd-0000-4000-8000-000000000003', label: 'Chrome · Linux', last_seen_at: new Date().toISOString(), created_at: new Date().toISOString(), current: true }]); return json(route, { status: 'ok' }); }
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
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: corp });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: prof.name, email: 'ada@example.org', phone: prof.phone, country: prof.country, avatar: prof.avatar });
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

  const boot = async (path = '/') => {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
    await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  };



  await boot();
  await openModule(page, 'Organisation Admin');
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.waitForSelector('text=Configuration history', { timeout: 8000 });
  ok(await page.locator('text=Revision 3 (current)').count() === 1, 'the history lists the current revision');
  ok(await page.locator('text=Revision 1: Workspace created').count() === 1, 'the first revision reads in plain words');
  ok(await page.getByRole('button', { name: 'Preview' }).count() === 2, 'only earlier revisions offer a preview');
  await page.getByRole('button', { name: 'Preview' }).nth(1).click();
  await page.waitForSelector('text=Going back to revision 1', { timeout: 5000 });
  ok(calls.some((c) => c.n === 'config_revision_diff' && c.b.p_revision === 1), 'previewing asks the server for the diff');
  await page.waitForSelector('text=Gone: procurement', { timeout: 5000 }).catch(() => {});
  ok(await page.locator('text=Gone: procurement').count() === 1, 'the preview names what would disappear');
  ok(await page.locator('text=Privacy safeguards would').count() === 0, 'privacy is never offered as something that will change');
  ok(!calls.some((c) => c.n === 'rollback_org_config'), 'previewing restores nothing');
  await page.getByRole('button', { name: 'Restore this revision' }).click();
  await page.waitForFunction(() => /Restored revision 1/.test(document.body.innerText), null, { timeout: 6000 });
  ok(calls.some((c) => c.n === 'rollback_org_config' && c.b.p_revision === 1), 'restoring calls the rollback with that revision');
  await page.waitForSelector('text=Revision 4 (current): Restored revision 1', { timeout: 5000 });
  ok(true, 'the history shows the restore as a new revision');
  // refused rollback shows the server's reason
  rollFail = true;
  await page.getByRole('button', { name: 'Preview' }).nth(0).click();
  await page.getByRole('button', { name: 'Restore this revision' }).click();
  await page.waitForFunction(() => /nothing to restore/.test(document.body.innerText), null, { timeout: 6000 });
  ok(true, 'a refused rollback is explained, not swallowed');
  // nothing to change
  diffRows = [{ section: 'privacy', change: 'changed', added: [], removed: [] }];
  await page.getByRole('button', { name: 'Cancel' }).click().catch(() => {});
  await page.getByRole('button', { name: 'Preview' }).nth(0).click();
  await page.waitForSelector('text=Nothing would change', { timeout: 5000 });
  ok(await page.getByRole('button', { name: 'Restore this revision' }).isDisabled(), 'restore is disabled when nothing would change');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})();
