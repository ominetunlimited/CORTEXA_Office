// Mock-backend end-to-end test for server-backed documents (Stage 3B).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-documents.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');
const { PDFDocument } = require('pdf-lib');
let REPORT;

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4181, UID = '11111111-1111-4111-8111-111111111111';
const ORG = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Harbour Trading Ltd', role: 'Managing Director' };
const DOC_ID = 'd0000000-0000-4000-8000-0000000000d1', VER_ID = 'e0000000-0000-4000-8000-0000000000e1';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const made = await PDFDocument.create();
  for (let i = 1; i <= 3; i++) made.addPage([595, 842]).drawText(`Page ${i} of the framework`, { x: 60, y: 760 });
  REPORT = Buffer.from(await made.save());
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
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p.includes('/storage/v1/object/sign/')) {
      if (req.method() === 'GET') return route.fulfill({ status: 200, headers: { ...H, 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="framework.pdf"' }, body: REPORT });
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
      if (name === 'lock_document') return json(route, '2026-12-06T10:00:00Z');
      if (name === 'document_download_path') return json(route, [{ storage_path: `${ORG.id}/${DOC_ID}/${VER_ID}`, file_name: 'framework.pdf', mime: 'application/pdf', sha256: 'a'.repeat(64) }]);
      return json(route, null);
    }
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
  await page.locator('nav').getByText('Documents', { exact: true }).first().click();
  await page.waitForSelector('text=HTL/FIN/2026/0001', { timeout: 10000 });
  ok(true, 'the register shows the document the server returned, with its server file number');
  ok((await page.locator('body').innerText()).includes('Supplier framework agreement'), 'the title from the server is shown');

  await page.getByText('Supplier framework agreement').first().click();
  await page.waitForSelector('text=Minutes and instructions', { timeout: 8000 });
  ok(await page.getByRole('button', { name: /Compress file/ }).count() === 0, 'the compress button is not offered against real storage');
  ok(await page.locator('#mn-files').count() === 0, 'minute attachments are not offered until the server supports them');

  const preview = page.getByRole('region', { name: 'Preview' });
  await preview.locator('canvas').nth(2).waitFor({ timeout: 15000 }).catch(() => {});
  ok(await preview.locator('canvas').count() === 3, `the record previews the stored PDF, every page (${await preview.locator('canvas').count()})`);
  await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(800);
  const sheet = preview.locator('canvas').first(), narrow = (await sheet.boundingBox()).width;
  ok(narrow > 200 && narrow <= 390, `fitted to a phone (${Math.round(narrow)}px)`);
  await sheet.evaluate((c) => c.parentElement.parentElement.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, bubbles: true, cancelable: true, clientX: 190, clientY: 400 })));
  await page.waitForTimeout(500);
  ok((await sheet.boundingBox()).width > narrow * 1.2, 'and zooms on its own');
  await page.setViewportSize({ width: 1360, height: 900 }); await page.waitForTimeout(500);

  // lock
  await page.getByRole('button', { name: /Lock for editing/ }).click();
  await page.waitForTimeout(600);
  ok(calls.some((c) => c.n === 'lock_document' && c.b.p_doc === DOC_ID), 'locking calls the server');

  // minute
  await page.locator('textarea').first().fill('Noted. Proceed with legal review.');
  await page.getByRole('button', { name: /Record minute|Save minute|Add minute|Minute/ }).last().click().catch(() => {});
  await page.waitForTimeout(800);
  const mc = calls.find((c) => c.n === 'minute_document');
  ok(!!mc && mc.b.p_doc === DOC_ID && mc.b.p_kind === 'Minute' && mc.b.p_text === 'Noted. Proceed with legal review.', 'a minute is sent to the server with its document, kind and text');

  // download
  await page.getByRole('button', { name: /^Download/ }).click();
  await page.waitForTimeout(800);
  ok(calls.some((c) => c.n === 'document_download_path' && c.b.p_version === VER_ID), 'a download asks the server first, so it is audited');
  ok(calls.some((c) => c.n === 'sign'), 'then a short-lived signed link is requested from storage');
  // upload with a real file: bytes go to storage at the server-minted path, then the server confirms size and checksum
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  if (process.env.DEBUG_DOC) console.log((await page.locator('body').innerText()).slice(0, 700));
  await page.locator('nav').getByText('Documents', { exact: true }).first().click();
  await page.getByText('Upload document', { exact: false }).first().click();
  const bytes = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('cortexa test document body '.repeat(40))]);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'board-paper.pdf', mimeType: 'application/pdf', buffer: bytes });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Upload & register' }).click();
  await page.waitForTimeout(1500);
  const cd = calls.find((c) => c.n === 'create_document');
  ok(!!cd && cd.b.p_has_file === true && cd.b.p_size === bytes.length && cd.b.p_mime === 'application/pdf' && cd.b.p_org === ORG.id, 'creating a document sends the real file size and type to the server');
  const up = calls.find((c) => c.n === 'storage_upload');
  ok(!!up && up.path === `${ORG.id}/x/y` && up.bytes >= bytes.length, 'the file bytes are uploaded to the path the server minted');
  const cf = calls.find((c) => c.n === 'confirm_document_version');
  const want = crypto.createHash('sha256').update(bytes).digest('hex');
  ok(!!cf && cf.b.p_size === bytes.length && cf.b.p_sha256 === want, 'the upload is confirmed with the correct size and SHA-256 checksum');
  ok(calls.findIndex((c) => c.n === 'create_document') < calls.findIndex((c) => c.n === 'storage_upload') && calls.findIndex((c) => c.n === 'storage_upload') < calls.findIndex((c) => c.n === 'confirm_document_version'), 'the order is register, upload, confirm');
  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
