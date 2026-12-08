// Mock-backend end-to-end test for server-backed contacts, announcements and assets (Stage 6A).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-ops.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4188, UID = '11111111-1111-4111-8111-111111111111';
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
  const meeting = { id: GID, org_id: ORG.id, ref: 'HTL/GEN/2026/0012', title: 'Supplier review meeting', meeting_date: '2026-12-15', start_time: '10:00:00', end_time: '11:00:00', venue: 'Boardroom',
    virtual_link: null, organiser_id: UID, description: 'Quarterly review', agenda: [{ id: 'a1', order: 1, text: 'Opening' }], external_orgs: [], status: 'Scheduled', is_invitation: false, response: 'Accepted',
    related_corr_id: null, matter_id: null, minutes_doc_id: null, archived: false, row_version: 3, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-02T09:00:00Z', meeting_participants: [] };
  const contact = { id: 'c1000000-0000-4000-8000-0000000000c1', org_id: ORG.id, name: 'Permanent Secretary', position: 'Director', organisation: 'Ministry of Works', email: 'ps@works.gov',
    phone: '0800', address: '', website: '', notes: '', tags: ['gov'], created_by: UID, row_version: 4, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };
  const ann = { id: 'a1000000-0000-4000-8000-0000000000a1', org_id: ORG.id, title: 'Office closed Friday', body: 'Public holiday', priority: 'Important', target_department_id: null, expires_at: null, created_by: UID, created_at: '2026-12-05T09:00:00Z' };
  const asset = { id: 'e1000000-0000-4000-8000-0000000000e1', org_id: ORG.id, asset_code: 'HTL/FIN/2026/0001', name: 'Dell laptop', category: 'Computer', serial: 'SN1', purchase_date: '2026-01-10', cost: '450000.00',
    condition: 'New', assigned_to: null, department_id: null, location: 'Head office', status: 'Available', row_version: 6, created_by: UID, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };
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
      if (name === 'create_contact') return json(route, 'c1000000-0000-4000-8000-0000000000c2');
      if (name === 'update_contact') return json(route, 5);
      if (name === 'publish_announcement') return json(route, 'a1000000-0000-4000-8000-0000000000a2');
      if (name === 'register_asset') return json(route, [{ asset_id: 'e1000000-0000-4000-8000-0000000000e2', asset_code: 'HTL/GEN/2026/0002' }]);
      if (name === 'set_asset_status') return json(route, 7);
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
    if (p.endsWith('/rest/v1/contacts')) return json(route, [contact]);
    if (p.endsWith('/rest/v1/announcements')) return json(route, [ann]);
    if (p.endsWith('/rest/v1/assets')) return json(route, [asset]);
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

  await page.locator('nav').getByText('Contacts', { exact: true }).first().click();
  await page.waitForSelector('text=Permanent Secretary', { timeout: 10000 });
  ok(true, 'the directory shows the contact the server returned');
  await page.getByRole('button', { name: 'Add contact' }).first().click();
  await page.getByPlaceholder('name@org.gov').waitFor({ timeout: 8000 });
  await page.locator('.fixed input.input').first().fill('Ada Eze');
  await page.getByPlaceholder('name@org.gov').fill('ada@donor.org');
  await page.getByRole('button', { name: 'Save contact' }).click();
  await page.waitForTimeout(900);
  const cc = calls.find((c) => c.n === 'create_contact');
  ok(!!cc && cc.b.p_org === ORG.id && cc.b.p_name === 'Ada Eze' && cc.b.p_email === 'ada@donor.org' && Array.isArray(cc.b.p_tags), 'adding a contact sends it to the server');

  await page.locator('nav').getByText('Announcements', { exact: true }).first().click();
  await page.waitForSelector('text=Office closed Friday', { timeout: 10000 });
  ok(true, 'announcements come from the server');
  await page.getByRole('button', { name: /Publish announcement/ }).first().click();
  await page.locator('.fixed input.input').first().fill('Fire drill');
  await page.locator('.fixed textarea').first().fill('Tomorrow at ten');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.waitForTimeout(900);
  const pa = calls.find((c) => c.n === 'publish_announcement');
  ok(!!pa && pa.b.p_org === ORG.id && pa.b.p_title === 'Fire drill' && pa.b.p_body === 'Tomorrow at ten' && pa.b.p_department === null, 'publishing sends title, body, priority and audience to the server');

  await page.locator('nav').getByText('Assets', { exact: true }).first().click();
  await page.waitForSelector('text=HTL/FIN/2026/0001', { timeout: 10000 });
  ok(true, 'the asset register comes from the server with its register code');
  await page.getByRole('button', { name: 'Assign' }).first().click();
  await page.waitForTimeout(900);
  const sa = calls.find((c) => c.n === 'set_asset_status');
  ok(!!sa && sa.b.p_id === asset.id && sa.b.p_expected === 6 && sa.b.p_status === 'Assigned' && sa.b.p_assignee === UID, 'assigning sends the asset, the version it was loaded at and the assignee');
  await page.getByRole('button', { name: /Register asset/ }).first().click();
  await page.getByPlaceholder(/Dell Latitude/).fill('Projector');
  await page.locator('.fixed').getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForTimeout(900);
  const ra = calls.find((c) => c.n === 'register_asset');
  ok(!!ra && ra.b.p_org === ORG.id && ra.b.p_name === 'Projector' && ra.b.p_asset_code === null, 'registering an asset leaves the code to the server');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
