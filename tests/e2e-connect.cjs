// Browser test of CORTEXA Connect against the REAL database functions: the mock Supabase forwards every Connect call
// to an in-process Postgres loaded with all the migrations, so screen and database are checked against each other.
// Run: DIST=<mock backend build> NODE_PATH=$(npm root -g) node tests/e2e-connect.cjs
const { chromium } = require('playwright');
const { openModule } = require('./harness/nav.cjs');
const { spawn } = require('node:child_process');
const { readFileSync, readdirSync, mkdirSync } = require('node:fs');
const path = require('node:path');

const DIST = process.env.DIST || '/tmp/work/dist-backend';
const SHOTS = process.env.SHOTS || '';
const PORT = 4225;
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); };

(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(readFileSync(path.join(ROOT, 'supabase/tests/prelude.sql'), 'utf8'));
  for (const f of readdirSync(path.join(ROOT, 'supabase/migrations')).sort()) await db.exec(readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8'));
  /* one database, several signed-in people: run requests one at a time */
  let queue = Promise.resolve();
  const as = (uid, fn) => {
    const run = queue.then(async () => {
      await db.exec('reset role');
      if (!uid) return fn();
      await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false)`); await db.exec('set role authenticated');
      try { return await fn(); } finally { await db.exec('reset role'); }
    });
    queue = run.catch(() => {});
    return run;
  };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const mk = (email, name) => as(null, async () => (await q(`insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2) returning id`, [email, { full_name: name }]))[0].id);

  const ada = await mk('ada@hipcity.test', 'Ada Obi'), eva = await mk('eva@donor.test', 'Eva Braun'), chi = await mk('chi@freelance.test', 'Chi Eze');
  const HIP = await as(ada, async () => (await q(`select public.create_organisation('HipCity Initiative','ngo') id`))[0].id);
  const DON = await as(eva, async () => (await q(`select public.create_organisation('Donor Foundation','ngo') id`))[0].id);
  await as(ada, () => q(`select public.start_trial($1,'professional')`, [HIP]));
  const people = {
    ada: { id: ada, email: 'ada@hipcity.test', name: 'Ada Obi', org: { id: HIP, name: 'HipCity Initiative' } },
    eva: { id: eva, email: 'eva@donor.test', name: 'Eva Braun', org: { id: DON, name: 'Donor Foundation' } },
    chi: { id: chi, email: 'chi@freelance.test', name: 'Chi Eze', org: null },
  };

  const srv = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const errors = [];
  const files = new Map();
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const pdf = async (line) => {
    const d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.Helvetica);
    for (let n = 1; n <= 2; n++) d.addPage([595, 842]).drawText(n === 2 ? line : 'Cover page', { x: 60, y: 742, size: 18, font });
    return Buffer.concat([Buffer.from(await d.save({ useObjectStreams: false })), Buffer.from('\n')]);
  };
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(body) });

  async function session(person, viewport = { width: 1360, height: 900 }) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const user = { id: person.id, aud: 'authenticated', email: person.email, email_confirmed_at: '2026-01-01T00:00:00Z', identities: [], app_metadata: {}, user_metadata: {} };
    await page.route('https://mock.supabase.co/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const p = u.pathname;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
      if (p.endsWith('/auth/v1/user')) return json(route, user);
      if (p.includes('/storage/v1/object/sign/connect-files/')) {
        const name = decodeURIComponent(p.split('/connect-files/')[1]);
        const can = await as(person.id, async () => (await q(`select private.connect_can_read($1) v`, [name]))[0].v);
        return can ? json(route, { signedURL: `/object/sign/connect-files/${name}?token=t` }) : json(route, { message: 'not found' }, 400);
      }
      if (p.includes('/storage/v1/object/connect-files/') && req.method() === 'GET') {
        const name = decodeURIComponent(p.split('/connect-files/')[1]);
        const can = await as(person.id, async () => (await q(`select private.connect_can_read($1) v`, [name]))[0].v);
        return can && files.has(name) ? route.fulfill({ status: 200, headers: H, contentType: 'application/octet-stream', body: files.get(name) }) : json(route, { message: 'not found' }, 400);
      }
      if (p.includes('/storage/v1/object/connect-files/') && req.method() === 'POST') {
        const name = decodeURIComponent(p.split('/connect-files/')[1]);
        const can = await as(person.id, async () => (await q(`select private.connect_can_write($1) v`, [name]))[0].v);
        if (!can) return json(route, { message: 'denied' }, 403);
        const rows = await as(null, () => q(`select size_bytes s from public.connect_versions where storage_path=$1`, [name]));
        const size = Number(rows[0].s);
        /* the browser sends the file as one part of a form: keep its bytes so it can be read back */
        const sent = req.postDataBuffer();
        const named = sent.indexOf('filename='), from = sent.indexOf('\r\n\r\n', named) + 4;
        const to = sent.indexOf('\r\n--' + req.headers()['content-type'].split('boundary=')[1], from);
        files.set(name, sent.subarray(from, to));
        await as(null, () => q(`insert into storage.objects (bucket_id,name,metadata) values ('connect-files',$1,$2::jsonb)`, [name, JSON.stringify({ size })]));
        return json(route, { Key: name });
      }
      const rpc = p.match(/\/rpc\/(connect_[a-z_]+)$/);
      if (rpc) {
        const args = req.postDataJSON() || {};
        const keys = Object.keys(args);
        const list = keys.map((k, i) => `${k} := $${i + 1}`).join(', ');
        try {
          const out = await as(person.id, async () => rpc[1] === 'connect_new_version'
            ? q(`select * from public.${rpc[1]}(${list})`, keys.map((k) => args[k]))
            : (await q(`select public.${rpc[1]}(${list}) as r`, keys.map((k) => args[k])))[0].r);
          return json(route, out);
        } catch (e) { return json(route, { message: e.message, code: e.code }, 400); }
      }
      if (p.includes('/rpc/register_device')) return json(route, { status: 'ok' });
      if (p.includes('/rpc/accept_invitations')) return json(route, 0);
      if (p.includes('/rpc/my_modules')) return json(route, [{ module_key: 'dashboard', name: 'Dashboard', state: 'active' }]);
      if (p.includes('/rpc/')) return json(route, null);
      if (p.endsWith('/rest/v1/memberships')) return json(route, !person.org ? [] : [{ org_id: person.org.id, user_id: person.id, title: 'Owner', department_id: null, status: 'active', created_at: '2026-01-01', roles: { key: 'owner', name: 'Owner' }, profiles: { full_name: person.name, email: person.email },
        organisations: { id: person.org.id, name: person.org.name, org_type: 'NGO', country: 'NG', currency: 'NGN', timezone: 'Africa/Lagos', created_at: '2026-01-01', status: 'active', address: '1 Test Road, Abuja', official_email: person.email, phone: '+2348031234567', logo_initials: 'OR', ref_prefix: 'ORG' } }]);
      if (p.endsWith('/rest/v1/profiles')) return json(route, { full_name: person.name, email: person.email, phone: null, country: null, avatar: null });
      if (p.endsWith('/rest/v1/org_config')) return json(route, { sector_key: 'ngo', template_version: 1, config: require('../src/config/sectors/ngo.json') });
      if (p.endsWith('/rest/v1/departments')) return json(route, [{ id: 'd0000000-0000-4000-8000-000000000009', name: 'Programmes', code: 'PRG' }]);
      return json(route, []);
    });
    await ctx.addInitScript(([uid, email]) => {
      localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'mock.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: uid, aud: 'authenticated', email, email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {} } }));
    }, [person.id, person.email]);
    await page.goto(`http://localhost:${PORT}/`);
    await page.getByText('Skip intro').click({ timeout: 1500 }).catch(() => {});
    return { page, ctx };
  }
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const shot = (page, n) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const openConnect = async (page) => { await openModule(page, 'CORTEXA Connect'); await page.getByRole('heading', { name: 'CORTEXA Connect' }).waitFor({ timeout: 10000 }); };
  const see = async (page, text, t = 8000) => page.getByText(text).first().waitFor({ timeout: t }).then(() => true, () => false);

  // ---- the lead organisation opens a workspace and invites ----
  const { page: a } = await session(people.ada);
  await openConnect(a);
  await a.getByRole('button', { name: 'New workspace' }).click();
  await a.getByRole('dialog').getByRole('textbox').first().fill('GBV project reporting');
  await a.getByRole('button', { name: 'Open workspace' }).click();
  ok(await see(a, /ORG\/CXN\/\d{4}\/0001/) || await see(a, /\/CXN\/\d{4}\/0001/, 500), 'a workspace opens with a server reference');
  await a.locator('main').getByRole('button', { name: /^Participants/ }).click();
  const invite = async (kind, name, email) => {
    const f = a.getByRole('form', { name: 'Invite a participant' });
    await f.locator('select').first().selectOption(kind);
    await f.locator('input').nth(0).fill(name);
    await f.locator('input[type=email]').fill(email);
    await f.getByRole('button', { name: 'Invite' }).click();
    await a.getByText(email).first().waitFor({ timeout: 8000 });
  };
  await invite('organisation', 'Donor Foundation', 'eva@donor.test');
  await invite('individual', 'Chi Eze', 'chi@freelance.test');
  ok(true, 'an organisation and an individual are invited to the same workspace');
  ok(await see(a, 'Email waiting to be sent'), 'the lead sees that the invitation email is queued');
  await a.getByRole('button', { name: 'Send again' }).first().click();
  ok(await see(a, 'wait an hour'), 'sending again within the hour is refused with the reason');
  await shot(a, '1-participants');

  // ---- partner organisation accepts ----
  const { page: e } = await session(people.eva);
  await openConnect(e);
  ok(await see(e, 'Invitation from HipCity Initiative'), 'the partner sees who invited them');
  await e.getByRole('button', { name: 'Accept' }).click();
  await e.getByRole('button', { name: /GBV project reporting/ }).waitFor({ timeout: 8000 });
  ok(true, 'the partner joins as their organisation');

  // ---- an individual with no organisation accepts ----
  const { page: c } = await session(people.chi);
  ok(await see(c, 'You are verified, but not in an organisation yet', 15000), 'the individual has no organisation');
  ok(await see(c, 'Invitation from HipCity Initiative'), 'and still sees their invitation');
  await c.getByRole('button', { name: 'Accept' }).click();
  await c.getByRole('button', { name: /GBV project reporting/ }).waitFor({ timeout: 8000 });
  ok(true, 'and joins personally');
  await shot(c, '2-guest');

  // ---- submit, review, revise ----
  await a.getByRole('button', { name: 'Refresh' }).click();
  const tab = (page, name) => page.locator('main').getByRole('button', { name }).first().click();
  await tab(a, /^Documents/);
  await a.getByRole('button', { name: 'Submit a document' }).click();
  await a.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'q3-report.pdf', mimeType: 'application/pdf', buffer: await pdf('Indicator two reached 40 percent') });
  await a.getByRole('button', { name: 'Share with participants' }).click();
  ok(await see(a, 'Version 1'), 'the file is uploaded and confirmed as version 1');

  await e.getByRole('button', { name: /GBV project reporting/ }).click();
  ok(await see(e, 'q3-report.pdf'), 'the partner sees the shared file');
  await e.getByRole('button', { name: 'Request changes' }).click();
  await e.getByRole('dialog').locator('textarea').fill('Indicator 2 has no evidence');
  await e.getByRole('button', { name: 'Record decision' }).click();
  ok(await see(e, /Indicator 2 has no evidence/), 'the request for changes is recorded with its reason');

  // ---- marking a place on a page, inside Connect ----
  await e.getByRole('button', { name: 'Open q3-report.pdf' }).click();
  const viewer = e.getByRole('dialog', { name: /version 1/ });
  await viewer.getByRole('group', { name: 'Page 2' }).waitFor({ timeout: 15000 });
  ok(true, 'the shared PDF opens inside Connect without a download');
  await viewer.getByRole('button', { name: 'Mark an area' }).click();
  await viewer.getByRole('group', { name: 'Page 2' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await e.waitForTimeout(400);
  const layer = await viewer.getByTestId('draw-2').boundingBox();
  const px = (x) => layer.x + layer.width * x, py = (y) => layer.y + layer.height * y;
  await e.mouse.move(px(0.08), py(0.09)); await e.mouse.down(); await e.mouse.move(px(0.8), py(0.13), { steps: 5 }); await e.mouse.up();
  const mf = viewer.getByRole('form', { name: 'Comment on the marked place' });
  await mf.locator('textarea').fill('Where is the evidence for this figure?');
  ok(await see(e, /Indicator two reached 40 percent/), 'the words under the mark are quoted');
  await mf.getByRole('button', { name: 'Add' }).click();
  ok(await viewer.getByRole('button', { name: 'Mark 1 on page 2' }).waitFor({ timeout: 8000 }).then(() => true, () => false), 'the mark appears on the page');
  await shot(e, '2b-marked');
  await viewer.getByRole('button', { name: '← Back' }).click();

  await a.getByRole('button', { name: 'Refresh' }).click();
  await tab(a, /^Discussion/);
  await a.getByRole('button', { name: 'Show on page 2' }).click();
  const av = a.getByRole('dialog', { name: /version 1/ });
  await av.getByRole('button', { name: 'Mark 1 on page 2' }).waitFor({ timeout: 15000 });
  ok(await av.getByRole('button', { name: 'Resolve' }).count() === 0, 'the lead sees the mark but cannot close the partner’s thread');
  await av.getByRole('button', { name: 'Reply', exact: true }).click();
  await av.getByRole('textbox', { name: 'Your reply' }).fill('It is in annex B');
  await av.getByRole('button', { name: 'Send' }).click();
  ok(await see(a, 'It is in annex B'), 'and replies beside the page');
  await av.getByRole('button', { name: '← Back' }).click();

  await e.getByRole('button', { name: 'Refresh' }).click();
  await e.getByRole('button', { name: 'Open q3-report.pdf' }).click();
  ok(await see(e, 'It is in annex B'), 'the partner reads the reply');
  await e.getByRole('button', { name: 'Resolve' }).click();
  ok(await e.getByRole('button', { name: 'Mark 1 on page 2, resolved' }).waitFor({ timeout: 8000 }).then(() => true, () => false), 'the side that raised it resolves the thread');
  await e.getByRole('button', { name: 'Reopen' }).click();
  ok(await see(e, 'Thread reopened.'), 'and can reopen it');
  await e.getByRole('button', { name: '← Back' }).click();

  // private note
  await tab(e, /^Discussion/);
  const form = e.getByRole('form', { name: 'Add to the discussion' });
  await form.locator('textarea').fill('INTERNAL: hold the second tranche');
  await form.locator('select').last().selectOption('own');
  await form.getByRole('button', { name: 'Add' }).click();
  ok(await see(e, 'INTERNAL: hold the second tranche'), 'the partner keeps a private note');
  // the form empties itself once the server has answered; typing before that would be wiped
  await e.waitForFunction(() => document.querySelector('form[aria-label="Add to the discussion"] textarea').value === '');
  await form.locator('textarea').fill('Please attach the attendance sheets');
  await form.locator('select').first().selectOption('correction');
  await form.locator('select').last().selectOption('everyone');
  await form.getByRole('button', { name: 'Add' }).click();
  await see(e, 'Please attach the attendance sheets');

  // action
  await tab(e, /^Actions/);
  const af = e.getByRole('form', { name: 'Raise an action' });
  await af.locator('textarea').fill('Send signed attendance sheets');
  await af.locator('select').first().selectOption({ label: 'HipCity Initiative' });
  await af.getByRole('button', { name: 'Raise action' }).click();
  ok(await see(e, 'Send signed attendance sheets'), 'an action is raised for the lead organisation');

  await a.getByRole('button', { name: 'Refresh' }).click();
  await tab(a, /^Discussion/);
  ok(await see(a, 'Please attach the attendance sheets') && (await a.getByText('INTERNAL: hold').count()) === 0, 'the lead sees the correction request and not the private note');
  await tab(a, /^Actions/);
  await a.getByRole('button', { name: 'Send response' }).click();
  await a.getByRole('dialog').locator('textarea').fill('Sheets attached to version 2');
  await a.getByRole('button', { name: 'Confirm' }).click();
  ok(await see(a, /Awaiting response/), 'the lead responds to the action');
  await tab(a, /^Documents/);
  await a.getByRole('button', { name: 'Upload revision' }).click();
  await a.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'q3-report-v2.pdf', mimeType: 'application/pdf', buffer: await pdf('Indicator two reached 55 percent') });
  await a.getByRole('button', { name: 'Share with participants' }).click();
  ok(await see(a, 'Version 2 (latest)') && await see(a, 'q3-report.pdf'), 'the revision sits beside the original');
  await a.getByRole('button', { name: 'Open q3-report-v2.pdf' }).click();
  const v2 = a.getByRole('dialog', { name: /version 2/ });
  await v2.getByRole('group', { name: 'Page 2' }).waitFor({ timeout: 15000 });
  ok(await v2.getByRole('button', { name: /^Mark 1 on page/ }).count() === 0, 'the old mark does not drift onto the new version');
  await v2.getByRole('button', { name: 'Version 1 (1)' }).click();
  ok(await a.getByRole('button', { name: 'Mark 1 on page 2' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'it stays on the version it was made on');
  await a.getByRole('button', { name: '← Back' }).click();
  await shot(a, '3-documents');

  await e.getByRole('button', { name: 'Refresh' }).click();
  await tab(e, /^Documents/);
  await e.getByRole('button', { name: 'Accept', exact: true }).click();
  await e.getByRole('button', { name: 'Record decision' }).click();
  ok(await see(e, /Accepted/), 'the partner accepts version 2');
  await tab(e, /^History/);
  ok(await see(e, /requested changes to/) && (await e.getByText('INTERNAL: hold').count()) === 0, 'the shared history records the steps without private content');

  // ---- a Word file and a plain text file open too ----
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Minutes of the partners meeting</w:t></w:r></w:p></w:body></w:document>');
  await tab(a, /^Documents/);
  const submit = async (file) => {
    await a.getByRole('button', { name: 'Submit a document' }).click();
    await a.getByRole('dialog').locator('input[type=file]').setInputFiles(file);
    await a.getByRole('button', { name: 'Share with participants' }).click();
    await a.getByRole('button', { name: `Open ${file.name}` }).click({ timeout: 10000 });
  };
  await submit({ name: 'minutes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
  ok(await see(a, 'Minutes of the partners meeting', 15000), 'a Word file opens inside Connect');
  await a.locator('details summary').click();
  const vf = a.getByRole('form', { name: 'Comment on this version' });
  await vf.locator('textarea').fill('Date is missing from the minutes');
  await vf.getByRole('button', { name: 'Add' }).click();
  ok(await see(a, 'Version 1: 1 comment'), 'and takes a comment tied to that version');
  /* select words the way a reader does */
  const select = (page, words) => page.locator('[role=dialog] section.docx').first().evaluate((el, w) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const i = walk.currentNode.data.indexOf(w);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(walk.currentNode, i); r.setEnd(walk.currentNode, i + w.length);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      return true;
    }
    return false;
  }, words);
  await select(a, 'partners meeting');
  await a.getByRole('button', { name: 'Comment on these words' }).click();
  const wf = a.getByRole('form', { name: 'Comment on the selected words' });
  await wf.locator('textarea').fill('Which partners attended?');
  await wf.getByRole('button', { name: 'Add' }).click();
  ok(await a.getByRole('button', { name: 'Mark 1: partners meeting' }).waitFor({ timeout: 8000 }).then(() => true, () => false), 'selected words in a Word file are highlighted with the comment');
  await shot(a, '2b-words');
  await a.getByRole('button', { name: '← Back' }).click();
  await e.getByRole('button', { name: 'Refresh' }).click();
  await tab(e, /^Discussion/);
  await e.getByRole('button', { name: 'Show the words' }).click();
  ok(await e.getByRole('button', { name: 'Mark 1: partners meeting' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'the partner opens the same words from the discussion');
  ok((await e.locator('[role=dialog] section.docx').first().innerText()).replace(/\s+/g, ' ').includes('Minutes of the 1partners meeting'), 'the text of the file is unchanged around the highlight');
  await e.getByRole('button', { name: '← Back' }).click();
  await tab(e, /^History/);
  await a.getByRole('button', { name: 'Open minutes.docx' }).waitFor();
  await submit({ name: 'figures.csv', mimeType: 'text/csv', buffer: Buffer.from('indicator,value\nreach,4210\n') });
  ok(await see(a, 'reach,4210'), 'a CSV file opens as text');
  await a.getByRole('button', { name: '← Back' }).click();

  // ---- removal ----
  await a.getByRole('button', { name: 'Refresh' }).click();
  await tab(a, /^Participants/);
  await a.getByText('Chi Eze').first().waitFor();
  await a.locator('div.card > div', { hasText: 'Chi Eze' }).getByRole('button', { name: 'Remove' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  ok(await see(a, 'Access removed.'), 'the lead removes the individual');
  await c.getByRole('button', { name: /GBV project reporting/ }).click();
  ok(await see(c, /workspace not found/i), 'and they can no longer open it');

  // ---- phone width ----
  const { page: m } = await session(people.eva, { width: 390, height: 844 });
  await openConnect(m);
  await m.getByRole('button', { name: /GBV project reporting/ }).click();
  await m.getByText('q3-report-v2.pdf').waitFor({ timeout: 8000 });
  const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(over <= 1, `no sideways scrolling on a phone (${over}px)`);
  await m.waitForTimeout(800);
  await shot(m, '4-phone');
  await m.getByRole('button', { name: 'Open q3-report.pdf' }).click();
  await m.getByRole('button', { name: 'Mark 1 on page 2' }).waitFor({ timeout: 15000 });
  const wide = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(wide <= 1, `the viewer fits a phone (${wide}px)`);
  await m.getByRole('button', { name: 'Mark 1 on page 2' }).scrollIntoViewIfNeeded();
  await m.waitForTimeout(600);
  await shot(m, '5-phone-viewer');

  ok(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 900)); process.exit(1); });
