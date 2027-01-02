// Mock-backend end-to-end test for workflow pipelines (Stage 7A).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-ops.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4203, UID = '11111111-1111-4111-8111-111111111111';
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
  const U2 = '22222222-2222-4222-8222-222222222222';
  const tx = (n, over) => ({ id: `f1000000-0000-4000-8000-00000000000${n}`, org_id: ORG.id, ref: `EXP/HTL/GEN/2026/000${n}`, kind: 'expenditure', txn_date: '2026-12-02', party: `Payee ${n}`, description: `Item ${n}`,
    amount: 50000, currency: 'NGN', department_id: null, category: 'Office Supplies', budget_id: null, payment_method: null, status: 'Submitted', requested_by: U2, approved_by: null, paid_by: null,
    decision_note: null, notes: null, row_version: 3, created_at: '2026-12-02T09:00:00Z', updated_at: '2026-12-02T09:00:00Z', ...over });
  const txns = [tx(1, {}), tx(2, { requested_by: UID }), tx(3, { status: 'Approved', approved_by: UID, requested_by: U2 }), tx(4, { status: 'Approved', approved_by: U2, requested_by: UID })];
  const vendorRow = { id: 'f2000000-0000-4000-8000-000000000001', org_id: ORG.id, name: 'Acme Supplies', contact_person: 'Ada', email: 'a@acme.test', phone: '0800', address: null, category: 'Stationery', status: 'Active', notes: null, row_version: 2, created_at: '2026-12-01T09:00:00Z' };
  const inv = (n, over) => ({ id: `f3000000-0000-4000-8000-00000000000${n}`, org_id: ORG.id, ref: `INV/HTL/GEN/2026/000${n}`, vendor_id: vendorRow.id, invoice_date: '2026-12-01', due_date: '2026-12-31', amount: 75000,
    currency: 'NGN', status: 'Received', expense_id: null, registered_by: U2, approved_by: null, paid_by: null, row_version: 2, created_at: '2026-12-01T09:00:00Z', ...over });
  const invoices = [inv(1, {}), inv(2, { status: 'Approved', approved_by: UID })];
  const budgetRow = { id: 'f4000000-0000-4000-8000-000000000001', org_id: ORG.id, year: 2026, department_id: null, category: 'Travel', allocated: 500000, row_version: 1 };
  const dec = (n, over) => ({ id: `f6000000-0000-4000-8000-00000000000${n}`, org_id: ORG.id, ref: `DEC/HTL/GEN/2026/000${n}`, decided_on: '2026-12-05', decision: `Decision text ${n}`, decided_by: U2,
    responsible_id: UID, deadline: '2026-12-01', matter_id: null, task_id: null, status: 'Pending', outcome_note: null, row_version: 4, created_at: '2026-12-05T09:00:00Z', updated_at: '2026-12-05T09:00:00Z', ...over });
  const decisions = [dec(1, {}), dec(2, { decided_by: UID, responsible_id: U2, status: 'In Progress', deadline: '2026-12-30' }), dec(3, { status: 'Completed', outcome_note: 'Done and filed', deadline: null })];
  const officeRow = { id: 'f7000000-0000-4000-8000-000000000001', org_id: ORG.id, code: 'DIR', name: 'Office of the Director', office_type: 'Executive', description: null, parent_id: null, head_user_id: UID, status: 'Active', row_version: 2, created_at: '2026-12-01T09:00:00Z' };
  const mat = { id: 'f8000000-0000-4000-8000-000000000001' };
  const rep = (n, over) => ({ id: `f9000000-0000-4000-8000-00000000000${n}`, org_id: ORG.id, ref: `REP/HTL/GEN/2026/000${n}`, title: `Report ${n}`, period_kind: 'Quarterly', period_from: '2026-10-01', period_to: '2026-12-31', period_label: 'Q4 2026',
    status: 'Draft', sections: [{ key: 'highlights', label: 'Highlights and commentary', body: '' }, { key: 'tasks', label: 'Tasks', body: '5 tasks were created and 3 were completed.' }], counts: {}, compiled_at: '2026-12-09T09:00:00Z', created_by: U2, approved_by: null, approved_at: null, snapshot: null, row_version: 3, created_at: '2026-12-09T09:00:00Z', updated_at: '2026-12-09T09:00:00Z', ...over });
  const reportsRows = [rep(1, {}), rep(2, { created_by: UID }), rep(3, { status: 'Approved', approved_by: UID, approved_at: '2026-12-09T10:00:00Z', snapshot: { compiled_at: '2026-12-09T09:00:00Z', approved_at: '2026-12-09T10:00:00Z', approved_by: UID, counts: {} } })];
  const LID = 'l1000000-0000-4000-8000-0000000000a1';
  const loan = { id: LID, org_id: ORG.id, loan_ref: 'HTL/GEN/2026/0020', asset_id: null, item_name: 'Extension cables', serial: null, quantity: 10, returned_quantity: 0, purpose: 'Workshop', destination: 'Kano',
    borrower_id: UID, requested_by: UID, hand_off_date: '2026-12-01', expected_return: '2026-12-05', returned_on: null, condition_out: 'New', condition_in: null, status: 'Out', decided_by: null,
    decision_note: null, handed_over_by: UID, received_by: null, return_notes: null, row_version: 5, created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' };
  const loan2 = { ...loan, id: 'l1000000-0000-4000-8000-0000000000a2', loan_ref: 'HTL/GEN/2026/0021', item_name: 'Projector', serial: 'PJ-9', quantity: 1, status: 'Requested', hand_off_date: null, expected_return: null, row_version: 2 };
  const extraMatters = [], extraMeetings = [];
  let notifs = [{ id: 'x0000000-0000-4000-8000-0000000000c1', org_id: ORG.id, user_id: UID, category: 'Tasks', title: 'Task assigned to you', body: 'Reconcile October supplier invoices', link: { name: 'tasks' }, read_at: null, created_at: '2026-12-05T08:00:00Z' }];
  const U2b = '22222222-2222-4222-8222-222222222222';
  const WI = 'w2000000-0000-4000-8000-000000000001', WT = 'w4000000-0000-4000-8000-000000000002', WD = 'w1000000-0000-4000-8000-000000000001';
  const WDEFS = [{ id: WD, org_id: ORG.id, name: 'Outgoing letter', description: 'Registry then executive', status: 'Active', row_version: 2, created_by: UID }, { id: 'w1000000-0000-4000-8000-000000000002', org_id: ORG.id, name: 'Draft design', description: null, status: 'Draft', row_version: 1, created_by: UID }];
  const WSTEPS = [{ definition_id: WD, step_no: 1, name: 'Registry check', kind: 'Review', assignee_kind: 'role', assignee_role: 'registry', assignee_office_id: null, assignee_user_id: null, sla_days: 2 }, { definition_id: WD, step_no: 2, name: 'Executive sign-off', kind: 'Sign-off', assignee_kind: 'role', assignee_role: 'executive', assignee_office_id: null, assignee_user_id: null, sla_days: null }];
  const WINST = [{ id: WI, org_id: ORG.id, ref: 'HTL/GEN/2026/0031', definition_id: WD, definition_name: 'Outgoing letter', document_id: DOC_ID, title: 'Supplier framework agreement', started_by: '22222222-2222-4222-8222-222222222222', status: 'Running', current_step: 2, due_at: null, row_version: 4, started_at: '2026-12-10T09:00:00Z', completed_at: null }];
  const WTASKS = [{ id: 'w4000000-0000-4000-8000-000000000001', org_id: ORG.id, instance_id: WI, step_no: 1, name: 'Registry check', kind: 'Review', assignee_kind: 'role', assignee_role: 'registry', state: 'Completed', due_at: null, decided_by: U2b, decided_at: '2026-12-10T10:00:00Z', comment: 'Registered' }, { id: WT, org_id: ORG.id, instance_id: WI, step_no: 2, name: 'Executive sign-off', kind: 'Sign-off', assignee_kind: 'role', assignee_role: 'executive', state: 'Pending', due_at: null, decided_by: null, decided_at: null, comment: null }];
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
      if (name === 'my_workflow_tasks') return json(route, [{ task_id: WT, instance_id: WI, ref: 'HTL/GEN/2026/0031', title: 'Supplier framework agreement', step_no: 2, step_name: 'Executive sign-off', kind: 'Sign-off', due_at: null, started_by: U2, document_id: DOC_ID, pipeline: 'Outgoing letter', row_version: 4 }]);
      if (name === 'act_workflow_task') return json(route, 5);
      if (name === 'start_workflow') return json(route, [{ instance_id: 'w3000000-0000-4000-8000-0000000000a9', ref: 'HTL/GEN/2026/0032' }]);
      if (name === 'save_workflow_definition') return json(route, 'w1000000-0000-4000-8000-0000000000a9');
      if (name === 'set_workflow_status') return json(route, 3);
      if (name === 'cancel_workflow') return json(route, null);
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'my_modules') return json(route, [...new Set(['dashboard', 'documents', 'correspondence', 'approvals', 'tasks', 'calendar', 'notes', 'departments', 'contacts', 'announcements', ...corp.modules.recommended])].map((k) => ({ module_key: k, name: k, pillar: 'operations', is_core: false, state: 'active' })));
      if (name === 'compile_exec_report') return json(route, [{ report_id: 'f9000000-0000-4000-8000-0000000000a9', report_ref: 'REP/HTL/GEN/2026/0009' }]);
      if (['update_exec_report', 'approve_exec_report', 'archive_exec_report', 'update_office'].includes(name)) return json(route, 7);
      if (name === 'create_office') return json(route, 'f7000000-0000-4000-8000-0000000000a9');
      if (['set_office_member', 'remove_office_member'].includes(name)) return json(route, null);
      if (name === 'record_exec_decision') return json(route, [{ decision_id: 'f6000000-0000-4000-8000-0000000000a9', decision_ref: 'DEC/HTL/GEN/2026/0009' }]);
      if (name === 'set_exec_decision_status') return json(route, 5);
      if (name === 'record_finance_txn') return json(route, [{ txn_id: 'f1000000-0000-4000-8000-0000000000a9', txn_ref: 'EXP/HTL/GEN/2026/0009' }]);
      if (name === 'register_invoice') return json(route, [{ invoice_id: 'f3000000-0000-4000-8000-0000000000a9', invoice_ref: 'INV/HTL/GEN/2026/0009' }]);
      if (['set_finance_status', 'set_invoice_status', 'update_vendor'].includes(name)) return json(route, 6);
      if (['create_budget_line', 'create_vendor'].includes(name)) return json(route, 'f5000000-0000-4000-8000-000000000001');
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
    if (p.endsWith('/rest/v1/offices')) return json(route, [officeRow]);
    if (p.endsWith('/rest/v1/office_members')) return json(route, [{ office_id: officeRow.id, user_id: UID, office_role: 'Head' }]);
    if (p.endsWith('/rest/v1/exec_reports')) return json(route, reportsRows);
    if (p.endsWith('/rest/v1/exec_decisions')) return json(route, decisions);
    if (p.endsWith('/rest/v1/finance_txns')) return json(route, txns);
    if (p.endsWith('/rest/v1/budget_lines')) return json(route, [budgetRow]);
    if (p.endsWith('/rest/v1/vendors')) return json(route, [vendorRow]);
    if (p.endsWith('/rest/v1/invoices')) return json(route, invoices);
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
    if (p.endsWith('/rest/v1/roles')) return json(route, [{ key: 'executive', name: 'Executive' }, { key: 'registry', name: 'Registry Officer' }, { key: 'staff', name: 'Staff' }]);
    if (p.endsWith('/rest/v1/workflow_definitions')) return json(route, WDEFS);
    if (p.endsWith('/rest/v1/workflow_def_steps')) return json(route, WSTEPS);
    if (p.endsWith('/rest/v1/workflow_instances')) return json(route, WINST);
    if (p.endsWith('/rest/v1/workflow_tasks')) return json(route, WTASKS);
    if (p.endsWith('/rest/v1/workflow_events')) return json(route, [{ id: 'we1', instance_id: WI, step_no: null, actor_id: U2, action: 'Started', comment: 'Outgoing letter', at: '2026-12-10T09:00:00Z' }]);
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

  await openModule(page, 'Pipelines');
  await page.waitForSelector('[data-task="Executive sign-off"]', { timeout: 10000 });
  ok(true, 'Pipelines opens from the sidebar and lists the step waiting for me');
  ok(/Sign-off/.test(await page.locator('[data-task="Executive sign-off"]').innerText()), 'the waiting step shows its kind and pipeline');
  await page.locator('[data-task="Executive sign-off"]').getByRole('button', { name: 'Return' }).click();
  const dlg = page.locator('.fixed.inset-0');
  const retBtn = dlg.getByRole('button', { name: 'Return', exact: true });
  ok(await retBtn.isDisabled(), 'returning needs a reason');
  await dlg.locator('textarea').fill('Annex missing');
  await retBtn.click(); await page.waitForTimeout(600);
  ok(calls.some((c) => c.n === 'act_workflow_task' && c.b.p_task === WT && c.b.p_expected === 4 && c.b.p_outcome === 'Return' && c.b.p_comment === 'Annex missing'), 'return sends the task, version, outcome and reason');
  await page.locator('[data-task="Executive sign-off"]').getByRole('button', { name: 'Reject' }).click();
  ok(await page.locator('.fixed.inset-0').getByRole('button', { name: 'Reject', exact: true }).isDisabled(), 'rejecting needs a reason');
  await page.locator('.fixed.inset-0').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('[data-task="Executive sign-off"]').getByRole('button', { name: 'Sign off' }).click();
  await page.locator('.fixed.inset-0').getByRole('button', { name: 'Sign off', exact: true }).click(); await page.waitForTimeout(600);
  ok(calls.some((c) => c.n === 'act_workflow_task' && c.b.p_outcome === 'Complete' && !c.b.p_comment), 'signing off sends Complete');
  await page.locator('[data-task="Executive sign-off"]').getByRole('button', { name: 'History' }).click();
  await page.waitForSelector('text=Started', { timeout: 5000 });
  ok(true, 'history shows the recorded events');
  await page.locator('.fixed.inset-0').getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: /Running and history/ }).click();
  await page.waitForSelector('[data-instance="HTL/GEN/2026/0031"]');
  const steps = await page.locator('[data-instance="HTL/GEN/2026/0031"] li').allInnerTexts();
  ok(steps.length === 2 && /Completed/.test(steps[0]) && /Pending/.test(steps[1]), 'the running pipeline shows each step and its state');
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-instance="HTL/GEN/2026/0031"]').getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(600);
  ok(calls.some((c) => c.n === 'cancel_workflow' && c.b.p_instance === WI), 'an owner or administrator can cancel a running pipeline');

  await page.getByRole('button', { name: /Pipeline designs/ }).click();
  await page.waitForSelector('[data-pipeline="Outgoing letter"]');
  ok(/Registry check/.test(await page.locator('[data-pipeline="Outgoing letter"]').innerText()) && /role: Registry Officer/.test(await page.locator('[data-pipeline="Outgoing letter"]').innerText()), 'a design lists its steps and who acts');
  await page.locator('[data-pipeline="Draft design"]').getByRole('button', { name: 'Activate' }).click(); await page.waitForTimeout(500);
  ok(calls.some((c) => c.n === 'set_workflow_status' && c.b.p_status === 'Active' && c.b.p_expected === 1), 'activating sends the version');
  await page.getByRole('button', { name: /New pipeline/ }).click();
  const save = page.locator('.fixed.inset-0').getByRole('button', { name: 'Save pipeline' });
  ok(await save.isDisabled(), 'a pipeline needs a name and a named step');
  await page.locator('.fixed.inset-0 input.input').nth(0).fill('Leave request');
  await page.locator('.fixed.inset-0 [data-step="1"] input.input').first().fill('Line manager review');
  await page.locator('.fixed.inset-0').getByRole('button', { name: 'Add a step' }).click();
  await page.locator('.fixed.inset-0 [data-step="2"] input.input').first().fill('HR sign-off');
  await page.locator('.fixed.inset-0 [data-step="2"] select').nth(0).selectOption('Sign-off');
  await save.click(); await page.waitForTimeout(600);
  const sv = calls.find((c) => c.n === 'save_workflow_definition' && c.b.p_name === 'Leave request');
  ok(!!sv && sv.b.p_steps.length === 2 && sv.b.p_steps[1].kind === 'Sign-off' && sv.b.p_steps[0].assignee_kind === 'role', 'saving sends the ordered steps');
  await page.getByRole('button', { name: /Start a pipeline/ }).click();
  await page.locator('.fixed.inset-0 select').nth(1).selectOption({ index: 1 });
  await page.locator('.fixed.inset-0').getByRole('button', { name: 'Start', exact: true }).click(); await page.waitForTimeout(600);
  ok(calls.some((c) => c.n === 'start_workflow' && c.b.p_definition === WD && c.b.p_doc === DOC_ID), 'starting sends the pipeline and document');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
