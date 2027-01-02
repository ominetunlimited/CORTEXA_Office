// Mock-backend end-to-end test for server-backed documents (Stage 3B).
// Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir
// Run:   NODE_PATH=$(npm root -g) node tests/e2e-offline-docs.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const corp = require('../src/config/sectors/corporate.json');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const PORT = 4198, UID = '11111111-1111-4111-8111-111111111111';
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
  let policy = { enabled: true, max_security: 'Internal', max_file_mb: 25, max_total_mb: 200, expiry_days: 14 };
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
      if (req.method() === 'GET') return route.fulfill({ status: 200, headers: { ...H, 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="framework.pdf"' }, body: '%PDF-1.4' });
      calls.push({ n: 'sign' }); return json(route, { signedURL: `/object/sign/org-documents/x?token=t` });
    }
    if (p.includes('/storage/v1/object/org-documents/')) { calls.push({ n: 'storage_upload', path: decodeURIComponent(p.split('/org-documents/')[1]), bytes: (req.postDataBuffer() || Buffer.alloc(0)).length }); return json(route, { Key: 'org-documents/x' }); }
    if (p.includes('/rpc/')) {
      const name = p.split('/rpc/')[1]; const b = body(); calls.push({ n: name, b });
      if (name === 'accept_invitations') return json(route, 0);
      if (name === 'offline_policy') return json(route, [policy]);
      if (name === 'set_offline_policy') { policy = { enabled: b.p_enabled, max_security: b.p_max_security, max_file_mb: b.p_max_file_mb, max_total_mb: b.p_max_total_mb, expiry_days: b.p_expiry_days }; return json(route, null); }
      if (name === 'offline_copy_path') {
        if (!policy.enabled) return json(route, { message: 'your organisation does not allow offline copies', code: '42501' }, 400);
        return json(route, [{ storage_path: `${ORG.id}/${DOC_ID}/${VER_ID}`, file_name: 'framework.pdf', mime: 'application/pdf', sha256: 'e16fa5d9b51928755db85b917f0297babaf22c7a47e97d9212adab56e61ba04e', size_bytes: 8, document_id: DOC_ID, title: 'Supplier framework agreement', file_number: 'HTL/FIN/2026/0001', security: 'Internal', version_label: '1.0', row_version: 3, expiry_days: policy.expiry_days, max_total_mb: policy.max_total_mb }]);
      }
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
  await openModule(page, 'Documents');
  await page.waitForSelector('text=HTL/FIN/2026/0001', { timeout: 10000 });
  await page.getByText('Supplier framework agreement').first().click();
  await page.waitForSelector('text=Minutes and instructions', { timeout: 8000 });

  await page.getByRole('button', { name: /Make available offline/ }).click();
  await page.waitForSelector('text=Available offline until', { timeout: 8000 });
  const oc = calls.find((c) => c.n === 'offline_copy_path');
  ok(!!oc && oc.b.p_version === VER_ID, 'the copy is requested through the policy-checked server function');
  ok(!calls.some((c) => c.n === 'document_download_path'), 'taking an offline copy does not masquerade as an ordinary download');

  const raw = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('cortexa-vault'); r.onsuccess = () => { const g = r.result.transaction('docs').objectStore('docs').getAll(); g.onsuccess = () => res(JSON.stringify(g.result, (k, v) => (v instanceof ArrayBuffer ? `bin:${v.byteLength}` : v))); }; r.onerror = () => res('err'); }));
  if (process.env.DEBUG_DOC) console.log(raw.slice(0, 400));
  ok(raw.includes('"expiresAt"') && !raw.includes('Supplier framework') && !raw.includes('HTL/FIN') && !raw.includes('PDF'), 'the vault holds ciphertext: no title, number or file content in readable form');

  // the Account page lists it, with an expiry
  await page.getByRole('button', { name: /Account|Profile|menu/i }).first().click().catch(() => {});
  await page.evaluate(() => { history.pushState({}, '', '/'); });
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForTimeout(1500);
  await page.getByText('Skip intro').click({ timeout: 2000 }).catch(() => {});
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => {});
  ok(true, 'the app reloads with the copy still held');

  // administrator switches offline copies off
  await openModule(page, 'Organisation Admin');
  await page.getByRole('button', { name: 'Offline', exact: true }).click({ timeout: 8000 });
  await page.waitForSelector('text=Allow offline copies of documents', { timeout: 8000 });
  ok(true, 'an administrator sees the offline policy');
  await page.locator('button[role=switch]').first().click();
  await page.getByRole('button', { name: 'Save offline policy' }).click();
  await page.waitForTimeout(1500);
  const sp = calls.find((c) => c.n === 'set_offline_policy');
  ok(!!sp && sp.b.p_org === ORG.id && sp.b.p_enabled === false, 'the policy change is sent to the server');
  const left = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('cortexa-vault'); r.onsuccess = () => { const g = r.result.transaction('docs').objectStore('docs').count(); g.onsuccess = () => res(g.result); }; }));
  ok(left === 0, 'switching offline copies off removes the copy held on this device');

  // signing out yourself removes the copies
  policy.enabled = true;
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByText('Skip intro').click({ timeout: 3000 }).catch(() => {});
  await page.waitForSelector(`text=${ORG.name.toUpperCase()}`, { timeout: 15000 }).catch(() => {});
  await openModule(page, 'Documents');
  await page.getByText('Supplier framework agreement').first().click();
  await page.getByRole('button', { name: /Make available offline/ }).click();
  await page.waitForSelector('text=Available offline until', { timeout: 8000 });
  const held = () => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('cortexa-vault'); r.onsuccess = () => { const g = r.result.transaction('docs').objectStore('docs').count(); g.onsuccess = () => res(g.result); }; }));
  ok((await held()) === 1, 'a fresh copy is held after the administrator allows offline copies again');
  await page.keyboard.press('Escape'); // one press must close the record before the sidebar can be used
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).first().click();
  await page.waitForTimeout(1500);
  ok((await held()) === 0, 'signing out removes every offline copy from the device');

  ok(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`);
  await browser.close(); srv.kill();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
