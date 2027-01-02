// Mock-backend end-to-end test for server-backed tasks, notes and notifications (Stage 4A).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-offline.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4199, UID = '11111111-1111-4111-8111-111111111111';
const ORG = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Harbour Trading Ltd', role: 'Managing Director' };
const DOC_ID = 'd0000000-0000-4000-8000-0000000000d1', VER_ID = 'e0000000-0000-4000-8000-0000000000e1';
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
  const doc = { id: DOC_ID, org_id: ORG.id, file_number: 'HTL/FIN/2026/0001', title: 'Supplier framework agreement', category: 'Contract', department_id: null,
    owner_id: UID, created_by: UID, security: 'Internal', status: 'Draft', retention: 'Active', legal_hold: false, tags: ['supplier'], body_text: 'Framework terms for supplier onboarding',
    ocr: false, route_to: null, current_version: 1, row_version: 3, locked_by: null, lock_expires_at: null, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-02T09:00:00Z',
    document_versions: [{ id: VER_ID, version_no: 1, label: '1.0', state: 'stored', storage_path: `${ORG.id}/${DOC_ID}/${VER_ID}`, file_name: 'framework.pdf', mime: 'application/pdf', size_bytes: 20480, note: 'Created', author_id: UID, created_at: '2026-12-01T09:00:00Z' }],
    document_minutes: [], document_shares: [] };
  const task = { id: 't0000000-0000-4000-8000-0000000000a1', org_id: ORG.id, ref: 'HTL/GEN/2026/0007', title: 'Reconcile October supplier invoices', description: '', assignee_id: UID,
    created_by: UID, department_id: null, priority: 'Important', due_date: '2026-12-10T17:00:00Z', status: 'Not Started', related_type: null, related_id: null, completed_at: null,
    archived: false, row_version: 4, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-02T09:00:00Z' };
  const note = { id: 'n0000000-0000-4000-8000-0000000000b1', org_id: ORG.id, author_id: UID, title: 'Board pack reminders', body: 'Chase the auditors', visibility: 'Private', department_id: null,
    pinned: false, remind_at: null, reminded: false, done: false, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };
  let mode = 'applied'; let seen = new Set(); let notifs = [{ id: 'x0000000-0000-4000-8000-0000000000c1', org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-05T08:00:00Z' }];
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.includes('/storage/v1/object/sign/')) {
      if (req.method() === 'GET') return route.fulfill({ status: 200, headers: { ...H, 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="framework.pdf"' }, body: '%PDF-1.4' });
      calls.push({ n: 'sign' }); return json(route, { signedURL: `/object/sign/org-documents/x?token=t` });
    }
    if (p.includes('/storage/v1/object/org-documents/')) { calls.push({ n: 'storage_upload', path: decodeURIComponent(p.split('/org-documents/')[1]), bytes: (req.postDataBuffer() || Buffer.alloc(0)).length }); return json(route, { Key: 'org-documents/x' }); }
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body(); calls.push({ n: name, b });
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      if (name === 'sync_apply') {
        const k = b.p_kind;
        if (mode === 'conflict' && k === 'task.update') return json(route, { status: 'conflict', replayed: false, result: { error: 'conflict', current: { ...task, status: 'In Progress', title: 'Reconcile October supplier invoices', row_version: 9 } } });
        if (mode === 'rejected' && k === 'task.create') return json(route, { status: 'rejected', replayed: false, result: { error: 'no_permission' } });
        if (k === 'task.create') return json(route, { status: 'applied', replayed: false, result: { id: 't0000000-0000-4000-8000-0000000000a2', ref: 'HTL/GEN/2026/0008', row_version: 1 } });
        if (k === 'task.update') return json(route, { status: 'applied', replayed: false, result: { row_version: 5 } });
        if (k === 'note.save') return json(route, { status: 'applied', replayed: false, result: { id: 'n0000000-0000-4000-8000-0000000000b2', updated_at: '2026-12-06T08:00:00Z' } });
        return json(route, { status: 'applied', replayed: false, result: {} });
      }
      if (name === 'create_task') return json(route, [{ task_id: 't0000000-0000-4000-8000-0000000000a2', ref: 'HTL/GEN/2026/0008' }]);
      if (name === 'update_task') return json(route, 5);
      if (name === 'save_note') return json(route, 'n0000000-0000-4000-8000-0000000000b2');
      if (name === 'mark_notifications_read') { notifs = notifs.map((n) => ({ ...n, read_at: '2026-12-06T08:00:00Z' })); return json(route, 1); }
      if (name === 'create_document') return json(route, [{ document_id: DOC_ID.replace(/1$/, '2'), version_id: VER_ID.replace(/1$/, '2'), file_number: 'HTL/GEN/2026/0002', storage_path: b.p_has_file ? `${ORG.id}/x/y` : null, row_version: 1 }]);
      if (name === 'confirm_document_version') return json(route, [{ document_id: DOC_ID, version_no: 1, row_version: 2 }]);
      if (name === 'minute_document') return json(route, 'f0000000-0000-4000-8000-0000000000f1');
      if (name === 'lock_document') return json(route, '2026-12-06T10:00:00Z');
      if (name === 'document_download_path') return json(route, [{ storage_path: `${ORG.id}/${DOC_ID}/${VER_ID}`, file_name: 'framework.pdf', mime: 'application/pdf', sha256: 'a'.repeat(64) }]);
      return json(route, null);
    }
    if (p.endsWith('/rest/v1/tasks')) return json(route, [task]);
    if (p.endsWith('/rest/v1/task_comments')) return json(route, []);
    if (p.endsWith('/rest/v1/notes')) return json(route, [note]);
    if (p.endsWith('/rest/v1/notifications')) return json(route, notifs);
    if (p.endsWith('/rest/v1/documents')) return json(route, [doc]);
    if (p.endsWith('/rest/v1/document_comments')) return json(route, []);
    if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'corporate', template_version: 1, config: corp });
    if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Finance', code: 'FIN' }]);
    if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: 'Ada Obi', email: 'ada@example.org' });
    if (p.endsWith('/rest/v1/memberships')) {
      const row = { org_id: ORG.id, user_id: UID, title: 'Managing Director', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: ORG.role }, profiles: { full_name: 'Ada Obi', email: 'ada@example.org' },
        organisations: { id: ORG.id, name: ORG.name, org_type: 'Corporate', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '', official_email: '', phone: '', logo_initials: null, ref_prefix: 'HTL' } };
      return json(route, url.searchParams.get('org_id') ? [row] : [row]);
    }
    return json(route, []);
  });
  await ctx.addInitScript(([uid]) => {
    const s = { access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, aud: 'authenticated', email: 'ada@example.org', email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } };
    localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
  }, [UID]);


  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  await openModule(page, 'Tasks');
  await page.waitForSelector('text=Reconcile October supplier invoices', { timeout: 10000 });
  const pill = () => page.locator('header button, header [role=button]').filter({ hasText: /Online|Offline|Sending|pending|failed|decision|attention/ }).first();
  ok(await page.getByText(/Online/).first().isVisible().catch(() => false), 'the top bar reports Online while connected');

  // go offline and create a task
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.waitForTimeout(500);
  const before = calls.filter((c) => c.n === 'sync_apply').length;
  await page.getByRole('button', { name: /Create task/ }).first().click();
  await page.getByPlaceholder(/Prepare briefing note/).fill('Count the generators offline');
  await page.getByRole('button', { name: /Create & assign/ }).click();
  await page.waitForTimeout(1200);
  ok(await page.getByText('Count the generators offline').first().isVisible(), 'a task created offline appears straight away');
  ok(await page.getByText(/Waiting to sync/).first().isVisible(), 'it is marked "Waiting to sync", not shown as saved');
  ok(await page.getByText(/Offline/).first().isVisible(), 'the top bar says Offline');
  ok(calls.filter((c) => c.n === 'sync_apply').length === before && !calls.some((c) => c.n === 'sync_apply' && c.b.p_args && c.b.p_args.title === 'Count the generators offline'), 'nothing reached the server while offline');

  // the outbox is encrypted at rest
  const raw = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('cortexa-outbox'); r.onsuccess = () => { const db = r.result; const g = db.transaction('ops').objectStore('ops').getAll(); g.onsuccess = () => res(JSON.stringify(g.result, (k, v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? 'bin' : v))); g.onerror = () => res('err'); }; r.onerror = () => res('err'); }));
  ok(raw.length > 10 && !raw.includes('Count the generators') && raw.includes('iv'), 'the queued change is stored encrypted, not as readable text');

  // back online: it is sent exactly once
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(3500);
  const sent = calls.filter((c) => c.n === 'sync_apply' && c.b.p_kind === 'task.create' && c.b.p_args.title === 'Count the generators offline');
  ok(sent.length === 1, `the change is sent once when connection returns (${sent.length})`);
  ok(!(await page.getByText(/Waiting to sync/).first().isVisible().catch(() => false)), 'the "Waiting to sync" mark clears after the server confirms');

  // conflict
  mode = 'conflict';
  await page.getByRole('checkbox', { name: 'Complete Reconcile October supplier invoices' }).click();
  await page.waitForTimeout(1500);
  ok(await page.getByText(/Someone else changed this/).first().isVisible().catch(() => false), 'an online edit that clashes with a newer server version is refused with a clear message, not silently overwritten');

  // an offline edit that clashes is held for the person's decision
  await page.waitForTimeout(4500);
  await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.waitForTimeout(400);
  await page.getByRole('checkbox', { name: /Reconcile October supplier invoices/ }).click();
  await page.waitForTimeout(800);
  await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(3500);
  ok(await page.getByText(/Needs your decision/).first().isVisible().catch(() => false), 'an offline edit that clashes is held as "Needs your decision"');
  await page.getByRole('button', { name: /Synchronisation:/ }).click();
  await page.getByRole('button', { name: 'Review' }).first().click();
  ok(await page.getByRole('button', { name: /Keep my change/ }).first().isVisible().catch(() => false), 'the person can choose to keep their change or the server copy');
  mode = 'applied';
  await page.getByRole('button', { name: 'Keep my change' }).first().click();
  await page.waitForTimeout(3500);
  const kept = calls.filter((c) => c.n === 'sync_apply' && c.b.p_kind === 'task.update');
  ok(kept.length >= 3 && kept[kept.length - 1].b.p_args.expected === 9, 'keeping the change re-sends it against the server\'s current version');
  await page.keyboard.press('Escape');

  // rejected
  mode = 'rejected';
  await page.getByRole('button', { name: /Create task/ }).first().click();
  await page.getByPlaceholder(/Prepare briefing note/).fill('Should be refused');
  await page.getByRole('button', { name: /Create & assign/ }).click();
  await page.waitForTimeout(1500);
  ok(!(await page.getByText('Should be refused').first().isVisible().catch(() => false)), 'a change the server refuses is not left looking saved');

  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
