// Mock-backend end-to-end test for server-backed approvals and delegation (Stage 4C).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-approvals.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4184, UID = '11111111-1111-4111-8111-111111111111';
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
  const corr = { id: 'c0000000-0000-4000-8000-0000000000c1', org_id: ORG.id, ref: 'HTL/GEN/2026/0003', direction: 'incoming', external_ref: 'FMW/22/118', date_received: '2026-12-03T09:00:00Z',
    date_of_letter: '2026-12-02T09:00:00Z', sender: 'Permanent Secretary', sender_org: 'Federal Ministry of Works', recipient: 'The Secretariat', recipient_org: null, subject: 'Request for site access permit',
    type: 'Request', department_id: null, assigned_to: null, route_to: null, priority: 'Important', security: 'Internal', response_required: false, response_deadline: null, response_status: null,
    status: 'Registered', notes: '', matter_id: null, dispatch_method: null, dispatch_date: null, delivery_status: null, author_id: UID, related_id: null, created_by: UID, archived: false, row_version: 2,
    created_at: '2026-12-03T09:00:00Z', updated_at: '2026-12-03T09:00:00Z' };
  let notifs = [{ id: 'x0000000-0000-4000-8000-0000000000c1', org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-05T08:00:00Z' }];
  const U2 = '22222222-2222-4222-8222-222222222222';
  const aprs = [{ id: 'ab000000-0000-4000-8000-0000000000a1', org_id: ORG.id, ref: 'HTL/GEN/2026/0010', document_id: 'd0000000-0000-4000-8000-0000000000d7', document_version: 2,
    title: 'Internal Memorandum: Vendor onboarding policy', requested_by: U2, status: 'Pending', current_step: 0, due_at: '2026-12-01T09:00:00Z', decided_at: null, row_version: 3, created_at: '2026-11-30T09:00:00Z',
    approval_steps: [{ step_no: 0, role_key: 'executive', state: 'Pending', decided_by: null, on_behalf_of: null, decided_at: null, comment: null }, { step_no: 1, role_key: 'admin', state: 'Pending', decided_by: null, on_behalf_of: null, decided_at: null, comment: null }] }];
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
      if (name === 'my_approval_roles') return json(route, [{ role_key: 'executive', on_behalf_of: UID }]);
      if (name === 'decide_approval') { aprs[0].status = b.p_decision; aprs[0].row_version += 1; return json(route, aprs[0].row_version); }
      if (name === 'request_approval') return json(route, [{ request_id: 'ab000000-0000-4000-8000-0000000000b9', ref: 'HTL/GEN/2026/0011' }]);
      if (name === 'create_approval_delegation') return json(route, 'de000000-0000-4000-8000-0000000000d9');
      if (name === 'cancel_approval') return json(route, null);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      if (name === 'register_correspondence') return json(route, [{ correspondence_id: 'c0000000-0000-4000-8000-0000000000c2', ref: 'HTL/GEN/2026/0004' }]);
      if (name === 'update_correspondence') return json(route, 3);
      if (name === 'respond_correspondence') return json(route, [{ correspondence_id: 'c0000000-0000-4000-8000-0000000000c3', ref: 'HTL/GEN/2026/0005' }]);
      if (name === 'archive_correspondence') return json(route, null);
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
    if (p.endsWith('/rest/v1/approval_requests')) return json(route, aprs);
    if (p.endsWith('/rest/v1/approval_delegations')) return json(route, []);
    if (p.endsWith('/rest/v1/correspondence')) return json(route, [corr]);
    if (p.endsWith('/rest/v1/correspondence_comments')) return json(route, []);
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
      return json(route, url.searchParams.get('user_id') ? [row] : [row, { ...row, user_id: U2, title: 'Procurement Officer', roles: { key: 'staff', name: 'Staff' }, profiles: { full_name: 'Tunde Bello', email: 'tunde@example.org' } }]);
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
  ok(true, 'signs in against the mocked backend');

  // badge on the sidebar comes from server-derived authority
  await page.waitForTimeout(600);
  const navText = await page.locator('nav').first().innerText();
  ok(/Approvals\s*\n?\s*1/.test(navText), 'the sidebar counts one approval waiting for me, from the server answer');
  await page.locator('nav').getByText('Approvals', { exact: true }).first().click();
  await page.waitForSelector('text=Vendor onboarding policy', { timeout: 10000 });
  const txt = await page.locator('body').innerText();
  ok(txt.includes('HTL/GEN/2026/0010') && txt.includes('version 2'), 'the approval shows its server reference and the document version it covers');
  ok(/overdue, due/.test(txt), 'an approval past its deadline is marked overdue');
  ok(txt.includes('Waiting for me (1)') && txt.includes('Executive'), 'it is listed under waiting for me, with the role named');
  ok((await page.getByRole('button', { name: /Delegate your approvals/ }).count()) === 1, 'the delegation entry point is offered');

  // reject needs a reason
  await page.getByRole('button', { name: 'Reject' }).first().click();
  await page.waitForSelector('text=Reason (required)');
  ok(await page.getByRole('button', { name: 'Record decision' }).isDisabled(), 'a rejection cannot be recorded without a reason');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // approve
  await page.getByRole('button', { name: 'Approve' }).first().click();
  await page.getByRole('button', { name: 'Record decision' }).click();
  await page.waitForTimeout(900);
  const dc = calls.find((c) => c.n === 'decide_approval');
  ok(!!dc && dc.b.p_request === aprs[0].id && dc.b.p_decision === 'Approved' && dc.b.p_expected === 3, 'approving sends the request, the decision and the version it was loaded at');
  ok(!!calls.find((c) => c.n === 'my_approval_roles') && calls.filter((c) => c.n === 'my_approval_roles').length >= 2, 'the list and the authority are read again after a decision');

  // delegation
  await page.getByRole('button', { name: /Delegate your approvals/ }).click();
  await page.waitForSelector('text=Delegate approval authority');
  await page.locator('select.input').filter({ has: page.locator('option', { hasText: 'Tunde Bello' }) }).selectOption({ label: 'Tunde Bello' });
  await page.locator('input[type=number]').fill('5');
  await page.getByRole('button', { name: 'Record delegation' }).click();
  await page.waitForTimeout(800);
  const cd = calls.find((c) => c.n === 'create_approval_delegation');
  ok(!!cd && cd.b.p_delegate === U2 && cd.b.p_days === 5 && cd.b.p_org === ORG.id, 'a delegation sends the delegate, the term and the organisation');
  await page.keyboard.press('Escape');

  // send a draft for approval
  await page.locator('nav').getByText('Documents', { exact: true }).first().click();
  await page.getByText('Supplier framework agreement').first().click();
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await page.waitForTimeout(800);
  const rq = calls.find((c) => c.n === 'request_approval');
  ok(!!rq && rq.b.p_doc === DOC_ID && rq.b.p_chain === null, 'sending a draft for approval asks the server to build the default chain');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | ').slice(0, 200));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})();
