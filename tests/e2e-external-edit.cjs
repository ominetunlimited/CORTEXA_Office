// Mock-backend end-to-end test for editing in the user's own application (Stage 5A).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-external-edit.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4185, UID = '11111111-1111-4111-8111-111111111111';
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
  const aprs = [];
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
      if (name === 'create_document') return json(route, [{ document_id: DOC_ID.replace(/1$/, '2'), version_id: VER_ID.replace(/1$/, '2'), file_number: 'HTL/GEN/2026/0002', storage_path: b.p_has_file ? `${ORG.id}/x/y` : null, row_version: 1 }]);
      if (name === 'confirm_document_version') return json(route, [{ document_id: DOC_ID, version_no: 1, row_version: 2 }]);
      if (name === 'minute_document') return json(route, 'f0000000-0000-4000-8000-0000000000f1');
      if (name === 'lock_document') { doc.locked_by = UID; doc.lock_expires_at = '2099-01-01T00:00:00Z'; return json(route, '2099-01-01T00:00:00Z'); }
      if (name === 'unlock_document') { doc.locked_by = null; doc.lock_expires_at = null; return json(route, null); }
      if (name === 'add_document_version') return json(route, [{ version_id: VER_ID.replace(/1$/, '7'), version_no: 2, label: '1.1', storage_path: `${ORG.id}/${DOC_ID}/${VER_ID.replace(/1$/, '7')}`, row_version: 4 }]);
      if (name === 'document_download_path') return json(route, [{ storage_path: `${ORG.id}/${DOC_ID}/${VER_ID}`, file_name: 'framework.pdf', mime: 'application/pdf', sha256: 'a'.repeat(64) }]);
      return json(route, null);
    }
    if (p.endsWith('/rest/v1/approval_requests')) return json(route, aprs);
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

  await ctx.addInitScript(() => {
    window.__saved = null; window.__edited = null;
    window.showSaveFilePicker = async ({ suggestedName }) => {
      let content = null;
      return {
        name: suggestedName,
        createWritable: async () => ({ write: async (b) => { content = b; window.__saved = b; }, close: async () => {} }),
        getFile: async () => (window.__edited ? new File([window.__edited], suggestedName, { type: 'application/pdf' }) : new File([content], suggestedName, { type: 'application/pdf' })),
      };
    };
  });
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => page.waitForSelector(`text=${ORG.name}`, { timeout: 15000 }));
  ok(true, 'signs in against the mocked backend');
  await page.locator('nav').getByText('Documents', { exact: true }).first().click();
  await page.waitForSelector('text=HTL/FIN/2026/0001', { timeout: 10000 });
  ok(true, 'the register shows the document the server returned, with its server file number');
  ok((await page.locator('body').innerText()).includes('Supplier framework agreement'), 'the title from the server is shown');

  await page.getByText('Supplier framework agreement').first().click();
  await page.waitForSelector('text=Minutes and instructions', { timeout: 8000 });
  await page.getByRole('button', { name: /Edit in your own app/ }).click();
  await page.waitForSelector('text=Lock and save a copy to my device');
  await page.getByRole('button', { name: /Lock and save a copy/ }).click();
  await page.waitForSelector('text=is on your device and the document is locked to you', { timeout: 8000 });
  ok(calls.some((c) => c.n === 'lock_document' && c.b.p_doc === DOC_ID), 'checking out locks the document on the server');
  ok(calls.some((c) => c.n === 'document_download_path'), 'a short-lived download link is requested for the current version');
  ok(await page.evaluate(() => !!window.__saved), 'the file is written to the place the user chose');

  // unchanged file: nothing is uploaded
  await page.getByRole('button', { name: /I have finished/ }).click();
  await page.waitForSelector('text=nothing new to save', { timeout: 5000 });
  ok(!calls.some((c) => c.n === 'add_document_version'), 'an unchanged file does not create a new version');

  // changed file: becomes a new version, then the lock is released
  await page.evaluate(() => { window.__edited = new Blob(['%PDF-1.4 edited by the user'], { type: 'application/pdf' }); });
  await page.getByPlaceholder('e.g. Incorporated legal comments').fill('Legal comments added');
  await page.getByRole('button', { name: /I have finished/ }).click();
  await page.waitForTimeout(1200);
  const av = calls.find((c) => c.n === 'add_document_version');
  ok(!!av && av.b.p_doc === DOC_ID && av.b.p_has_file === true && av.b.p_note === 'Legal comments added' && av.b.p_expected === 3, 'the edited file is recorded as a new version with the note and the version it was based on');
  ok(calls.some((c) => c.n === 'storage_upload'), 'the file is uploaded to private storage');
  ok(calls.some((c) => c.n === 'confirm_document_version'), 'the upload is confirmed with its checksum');
  ok(calls.findIndex((c) => c.n === 'confirm_document_version') < calls.findIndex((c) => c.n === 'unlock_document'), 'the lock is released only after the version is safely stored');

  // cancelling releases the lock without a version
  const before = calls.filter((c) => c.n === 'add_document_version').length;
  await page.getByRole('button', { name: /Edit in your own app/ }).click();
  await page.getByRole('button', { name: /Lock and save a copy/ }).click();
  await page.waitForSelector('text=is on your device and the document is locked to you', { timeout: 8000 });
  const unlocksBefore = calls.filter((c) => c.n === 'unlock_document').length;
  await page.getByRole('button', { name: /Cancel editing and release the lock/ }).click();
  await page.waitForTimeout(800);
  ok(calls.filter((c) => c.n === 'unlock_document').length === unlocksBefore + 1 && calls.filter((c) => c.n === 'add_document_version').length === before, 'cancelling releases the lock and creates no version');

  // a document waiting for approval cannot be edited this way
  doc.status = 'In Review'; aprs.push({ id: 'ab000000-0000-4000-8000-0000000000a1', org_id: ORG.id, ref: 'HTL/GEN/2026/0010', document_id: DOC_ID, document_version: 1, title: 'x', requested_by: UID, status: 'Pending', current_step: 0, due_at: null, decided_at: null, row_version: 1, created_at: '2026-12-06T09:00:00Z', approval_steps: [{ step_no: 0, role_key: 'executive', state: 'Pending', decided_by: null, on_behalf_of: null, decided_at: null, comment: null }] });
  await page.reload();
  await page.getByText('Skip intro').click({ timeout: 4000 }).catch(() => {});
  await page.locator('nav').getByText('Documents', { exact: true }).first().click();
  await page.getByText('Supplier framework agreement').first().click();
  await page.waitForSelector('text=Minutes and instructions', { timeout: 8000 });
  ok((await page.getByRole('button', { name: /Edit in your own app/ }).count()) === 0, 'editing in your own app is not offered while the document waits for approval');
  ok(await page.getByRole('button', { name: /New version/ }).isDisabled(), 'recording a new version is disabled while the document waits for approval');

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | ').slice(0, 200));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})();
