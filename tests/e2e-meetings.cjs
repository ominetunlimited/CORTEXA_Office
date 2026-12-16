// Mock-backend end-to-end test for server-backed meetings and matters (Stage 5B).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-meetings.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4187, UID = '11111111-1111-4111-8111-111111111111';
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
  const MID = 'b0000000-0000-4000-8000-0000000000b1', GID = 'g0000000-0000-4000-8000-0000000000a1';
  const matter = { id: MID, org_id: ORG.id, file_number: 'HTL/GEN/2026/0011', title: 'Site access negotiations', description: 'Permit and access', category: 'Legal', department_id: null,
    owner_id: UID, status: 'Active', security: 'Internal', retention: 'Active', archived: false, row_version: 2, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-02T09:00:00Z',
    matter_events: [{ id: 'ev1', kind: 'note', text: 'Matter opened', created_at: '2026-12-01T09:00:00Z' }] };
  const meeting = { id: GID, org_id: ORG.id, ref: 'HTL/GEN/2026/0012', title: 'Supplier review meeting', meeting_date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), start_time: '10:00:00', end_time: '11:00:00', venue: 'Boardroom',
    virtual_link: null, organiser_id: UID, description: 'Quarterly review', agenda: [{ id: 'a1', order: 1, text: 'Opening' }], external_orgs: [], status: 'Scheduled', is_invitation: false, response: 'Accepted',
    related_corr_id: null, matter_id: null, minutes_doc_id: null, archived: false, row_version: 3, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-02T09:00:00Z', meeting_participants: [] };
  const extraMatters = [], extraMeetings = [];
  let notifs = [{ id: 'x0000000-0000-4000-8000-0000000000c1', org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-05T08:00:00Z' }];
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
      if (name === 'create_matter') { extraMatters.push({ ...matter, id: 'b0000000-0000-4000-8000-0000000000b2', file_number: 'HTL/GEN/2026/0013', title: b.p_title, matter_events: [] }); return json(route, [{ matter_id: 'b0000000-0000-4000-8000-0000000000b2', file_number: 'HTL/GEN/2026/0013' }]); }
      if (name === 'create_meeting') { extraMeetings.push({ ...meeting, id: 'g0000000-0000-4000-8000-0000000000a2', ref: 'HTL/GEN/2026/0014', title: b.p_title }); return json(route, [{ meeting_id: 'g0000000-0000-4000-8000-0000000000a2', ref: 'HTL/GEN/2026/0014' }]); }
      if (name === 'update_meeting') return json(route, 4);
      if (name === 'update_matter') return json(route, 3);
      if (name === 'respond_meeting' || name === 'add_matter_note' || name === 'link_to_matter') return json(route, null);
      if (name === 'complete_meeting') return json(route, 'd0000000-0000-4000-8000-0000000000d9');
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
    if (p.endsWith('/rest/v1/correspondence')) return json(route, [corr]);
    if (p.endsWith('/rest/v1/matters')) return json(route, [matter, ...extraMatters]);
    if (p.endsWith('/rest/v1/meetings')) return json(route, [meeting, ...extraMeetings]);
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
  ok(true, 'signs in against the mocked backend');

  await page.locator('nav').getByText('Meetings', { exact: true }).first().click();
  await page.waitForSelector('text=Supplier review meeting', { timeout: 10000 });
  ok(true, 'the meeting list shows the meeting the server returned');
  await page.getByText('Supplier review meeting').first().click();
  await page.waitForSelector('text=HTL/GEN/2026/0012', { timeout: 8000 });
  ok(true, 'the meeting opens with its server reference');
  await page.locator('select.input').filter({ has: page.locator('option', { hasText: 'Rescheduled' }) }).first().selectOption('Confirmed');
  await page.waitForTimeout(800);
  const um = calls.find((c) => c.n === 'update_meeting');
  ok(!!um && um.b.p_id === GID && um.b.p_expected === 3 && um.b.p_status === 'Confirmed', 'a status change sends the meeting, the new status and the version it was loaded at');
  ok(um && um.b.p_title === null && um.b.p_date === null && um.b.p_participants === null, 'a status change touches nothing else');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Quick actions' }).click();
  await page.getByText('Create Meeting', { exact: true }).click();
  await page.waitForSelector('text=Participants are notified', { timeout: 8000 });
  await page.getByPlaceholder(/Grant due-diligence war room/).fill('Tender evaluation');
  await page.getByPlaceholder('Boardroom / Virtual / City').fill('Room 2');
  await page.getByRole('button', { name: 'Schedule meeting' }).last().click();
  await page.waitForTimeout(1200);
  const cm = calls.find((c) => c.n === 'create_meeting');
  ok(!!cm && cm.b.p_org === ORG.id && cm.b.p_title === 'Tender evaluation' && cm.b.p_venue === 'Room 2' && /^\d{2}:\d{2}/.test(cm.b.p_start), 'scheduling sends the organisation, title, venue and wall-clock times');
  ok(cm && Array.isArray(cm.b.p_participants) && Array.isArray(cm.b.p_agenda), 'participants and agenda are sent as lists');

  await page.locator('nav').getByText('Matters', { exact: true }).first().click();
  await page.waitForSelector('text=Site access negotiations', { timeout: 10000 });
  ok(true, 'the matter list shows the matter the server returned');
  await page.getByText('Site access negotiations').first().click();
  await page.waitForSelector('text=HTL/GEN/2026/0011', { timeout: 8000 });
  await page.getByPlaceholder(/Add a note to the matter history/).fill('Spoke to the ministry');
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.waitForTimeout(800);
  const an = calls.find((c) => c.n === 'add_matter_note');
  ok(!!an && an.b.p_matter === MID && an.b.p_text === 'Spoke to the ministry', 'a matter note goes to the server, not into local state');
  await page.locator('select.input').filter({ has: page.locator('option', { hasText: 'Closed' }) }).first().selectOption('Closed');
  await page.waitForTimeout(800);
  const um2 = calls.find((c) => c.n === 'update_matter');
  ok(!!um2 && um2.b.p_id === MID && um2.b.p_expected === 2 && um2.b.p_status === 'Closed', 'closing a matter sends the status and the version it was loaded at');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Quick actions' }).click();
  await page.getByText('Create Matter', { exact: true }).click();
  await page.getByPlaceholder(/Abuja Housing Policy Engagement/).fill('Staff housing scheme');
  await page.getByRole('button', { name: 'Open matter' }).click();
  await page.waitForTimeout(1000);
  const cx = calls.find((c) => c.n === 'create_matter');
  ok(!!cx && cx.b.p_org === ORG.id && cx.b.p_title === 'Staff housing scheme' && cx.b.p_security === 'Internal', 'opening a matter sends the title and the default security level');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
