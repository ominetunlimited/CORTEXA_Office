// Mock-backend end-to-end test for asset loans and custody (Stage 6A addendum).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-ops.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4189, UID = '11111111-1111-4111-8111-111111111111';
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
  const LID = 'l1000000-0000-4000-8000-0000000000a1';
  const loan = { id: LID, org_id: ORG.id, loan_ref: 'HTL/GEN/2026/0020', asset_id: null, item_name: 'Extension cables', serial: null, quantity: 10, returned_quantity: 0, purpose: 'Workshop', destination: 'Kano',
    borrower_id: UID, requested_by: UID, hand_off_date: '2026-12-01', expected_return: '2026-12-05', returned_on: null, condition_out: 'New', condition_in: null, status: 'Out', decided_by: null,
    decision_note: null, handed_over_by: UID, received_by: null, return_notes: null, row_version: 5, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };
  const loan2 = { ...loan, id: 'l1000000-0000-4000-8000-0000000000a2', loan_ref: 'HTL/GEN/2026/0021', item_name: 'Projector', serial: 'PJ-9', quantity: 1, status: 'Requested', hand_off_date: null, expected_return: null, row_version: 2 };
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
      if (name === 'list_loanable_assets') return json(route, [{ asset_id: asset.id, asset_code: asset.asset_code, name: 'Dell laptop', category: 'Computer', serial: 'SN1', condition: 'New', location: 'Head office' }]);
      if (name === 'request_asset_loan') return json(route, [{ loan_id: 'l1000000-0000-4000-8000-0000000000a3', loan_ref: 'HTL/GEN/2026/0022' }]);
      if (['decide_asset_loan', 'hand_over_asset_loan', 'return_asset_loan', 'mark_asset_loan_lost', 'cancel_asset_loan', 'edit_asset_loan'].includes(name)) return json(route, 6);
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
    if (p.endsWith('/rest/v1/asset_loans')) return json(route, [loan, loan2]);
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

  await openModule(page, 'Assets');
  await page.getByRole('button', { name: /Loans and custody/ }).click();
  await page.getByRole('button', { name: /Out now/ }).click();
  await page.waitForSelector('text=Extension cables', { timeout: 10000 });
  ok(true, 'the loans tab shows the loans the server returned');
  const body0 = await page.locator('body').innerText();
  ok(/Overdue/.test(body0) && /1 overdue/.test(body0), 'a loan past its return date is flagged overdue');
  ok(/HTL\/GEN\/2026\/0020/.test(body0) && /Kano/.test(body0) && /Condition out/.test(body0), 'reference, destination and condition are shown');

  // approver queue holds the requested loan
  await page.getByRole('button', { name: /To action/ }).click();
  await page.waitForSelector('text=Projector', { timeout: 5000 });
  await page.locator('[data-loan="HTL/GEN/2026/0021"]').getByRole('button', { name: 'Approve' }).click();
  await page.waitForTimeout(800);
  const dec = calls.find((c) => c.n === 'decide_asset_loan');
  ok(!!dec && dec.b.p_id === loan2.id && dec.b.p_expected === 2 && dec.b.p_approve === true, 'approving sends the loan and the version it was loaded at');

  // decline needs a reason
  await page.locator('[data-loan="HTL/GEN/2026/0021"]').getByRole('button', { name: 'Decline' }).click();
  await page.locator('.fixed').getByRole('button', { name: 'Decline', exact: true }).click();
  await page.waitForTimeout(600);
  ok(!calls.some((c) => c.n === 'decide_asset_loan' && c.b.p_approve === false), 'declining without a reason is not sent');
  await page.locator('.fixed textarea').fill('Not available this week');
  await page.locator('.fixed').getByRole('button', { name: 'Decline', exact: true }).click();
  await page.waitForTimeout(800);
  const dec2 = calls.find((c) => c.n === 'decide_asset_loan' && c.b.p_approve === false);
  ok(!!dec2 && dec2.b.p_note === 'Not available this week', 'declining sends the reason');

  // hand over
  await page.locator('[data-loan="HTL/GEN/2026/0021"]').getByRole('button', { name: 'Hand over' }).first().click().catch(() => {});
  // return with condition
  await page.getByRole('button', { name: /Out now/ }).click();
  await page.locator('[data-loan="HTL/GEN/2026/0020"]').getByRole('button', { name: 'Record return' }).click();
  await page.locator('.fixed').getByRole('button', { name: 'Confirm' }).click();
  await page.waitForTimeout(500);
  ok(!calls.some((c) => c.n === 'return_asset_loan'), 'a return without a condition is not sent');
  await page.locator('.fixed select').first().selectOption('Good');
  await page.locator('.fixed input[type=number]').fill('6');
  await page.locator('.fixed').getByRole('button', { name: 'Confirm' }).click();
  await page.waitForTimeout(900);
  const rt = calls.find((c) => c.n === 'return_asset_loan');
  ok(!!rt && rt.b.p_id === LID && rt.b.p_expected === 5 && rt.b.p_condition_in === 'Good' && rt.b.p_returned_quantity === 6 && rt.b.p_needs_repair === false, 'a partial return sends the condition and quantity');

  // lost needs an explanation
  await page.locator('[data-loan="HTL/GEN/2026/0020"]').getByRole('button', { name: 'Mark lost' }).click();
  await page.locator('.fixed textarea').fill('Stolen on site');
  await page.locator('.fixed').getByRole('button', { name: 'Mark lost' }).click();
  await page.waitForTimeout(800);
  ok(calls.some((c) => c.n === 'mark_asset_loan_lost' && c.b.p_note === 'Stolen on site'), 'marking lost sends the explanation');

  // edit
  await page.locator('[data-loan="HTL/GEN/2026/0020"]').getByRole('button', { name: 'Edit' }).click();
  await page.locator('.fixed input[type=date]').nth(1).fill('2026-12-20');
  await page.locator('.fixed').getByRole('button', { name: 'Save changes' }).click();
  await page.waitForTimeout(800);
  const ed = calls.find((c) => c.n === 'edit_asset_loan');
  ok(!!ed && ed.b.p_expected_return === '2026-12-20' && ed.b.p_quantity === 10 && ed.b.p_item === 'Extension cables', 'editing sends the corrected return date');

  // request, picking from the register
  await page.getByRole('button', { name: /Request to take out/ }).click();
  await page.locator('.fixed select').first().selectOption({ label: 'Dell laptop (HTL/FIN/2026/0001)' });
  await page.locator('.fixed textarea').fill('Working from home');
  await page.locator('.fixed input[type=date]').nth(0).fill('2026-12-10');
  await page.locator('.fixed input[type=date]').nth(1).fill('2026-12-01');
  await page.locator('.fixed').getByRole('button', { name: 'Send request' }).click();
  await page.waitForTimeout(500);
  ok(!calls.some((c) => c.n === 'request_asset_loan'), 'a return date before the hand-off date is not sent');
  await page.locator('.fixed input[type=date]').nth(1).fill('2026-12-14');
  await page.locator('.fixed').getByRole('button', { name: 'Send request' }).click();
  await page.waitForTimeout(900);
  const rq = calls.find((c) => c.n === 'request_asset_loan');
  ok(!!rq && rq.b.p_org === ORG.id && rq.b.p_asset === asset.id && rq.b.p_item === 'Dell laptop' && rq.b.p_serial === 'SN1' && rq.b.p_quantity === 1 && rq.b.p_hand_off === '2026-12-10' && rq.b.p_expected_return === '2026-12-14' && rq.b.p_purpose === 'Working from home', 'a request carries item, serial, purpose and both dates');
  ok(await page.getByRole('button', { name: 'Send request' }).count() === 0, 'the form closes after a successful request');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
