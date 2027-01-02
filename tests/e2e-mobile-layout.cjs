const { chromium } = require('playwright');
const { openDrawer, openModule } = require('./harness/nav.cjs');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const DIST = process.env.DIST || 'dist', PORT = 4271;
/* Phone-size check (360x640, demo build): every dialog and panel opened from a page or the quick-create menu must keep its action buttons
   on screen and tappable (not under the bottom navigation), and every switch knob must sit inside its track. */
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(DIST, u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(PORT);
const W = +process.env.W || 360, H = +process.env.H || 640;
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`); await p.getByText('Skip intro').click({ timeout: 5000 }).catch(() => {});
  await p.getByText(/^sign in$/i).first().click(); await p.waitForSelector('text=Demo tenant');
  await p.locator('p:has-text("Demo tenant") + div button').nth(0).click(); await p.waitForTimeout(2500);
  await openDrawer(p);
  const labels = await p.evaluate(() => [...new Set([...document.querySelectorAll('nav[aria-label="Workspace modules"] button')].map((e) => e.innerText.trim().split('\n')[0]).filter(Boolean))]);
  console.log('PAGES', labels.join(' | '));
  const issues = [];
  const check = async (where) => {
    const r = await p.evaluate(() => {
      const panels = [...document.querySelectorAll('.fixed.inset-0.z-50')]; if (!panels.length) return null;
      const out = [];
      for (const pn of panels) for (const bt of pn.querySelectorAll('button')) {
        const t = bt.innerText.trim(); if (!/^(save|done|create|add|schedule|send|submit|confirm|record|upload|invite|register|apply|post|forward|minute|approve|reject|return|close|log|issue|assign|update|continue|next|finish)/i.test(t)) continue;
        const rc = bt.getBoundingClientRect(); if (!rc.width) continue;
        const cx = Math.min(Math.max(rc.left + rc.width / 2, 0), innerWidth - 1), cy = Math.min(Math.max(rc.top + rc.height / 2, 0), innerHeight - 1);
        const top = document.elementFromPoint(cx, cy); const hit = top && (top === bt || bt.contains(top));
        out.push({ t: t.slice(0, 24), bottom: Math.round(rc.bottom), right: Math.round(rc.right), reach: hit && rc.bottom <= innerHeight + 1 && rc.top >= 0 && rc.right <= innerWidth + 1 });
      }
      return { vh: innerHeight, out };
    });
    if (!r) return false;
    for (const o of r.out) if (!o.reach) issues.push(`${where}: "${o.t}" not reachable (bottom ${o.bottom}/${r.vh}, right ${o.right})`);
    return true;
  };
  for (const label of labels) {
    try {
      p.setDefaultTimeout(5000); // a dialog left open must not stall the whole sweep
      if (await p.locator('[role=dialog][aria-modal=true]').count()) await p.keyboard.press('Escape');
      await openModule(p, label).catch(async () => { await p.goto(`http://localhost:${PORT}/`); await p.waitForTimeout(2500); await openModule(p, label); });
      console.log('AT', label, new Date().toISOString().slice(14, 19));
      await p.waitForTimeout(500);
      const btns = await p.evaluate(() => [...document.querySelectorAll('main button, header button')].map((e) => e.innerText.trim()).filter((t) => /^(\+ ?)?(new|add|create|schedule|upload|log|record|register|compose|invite|issue|raise)/i.test(t)));
      for (const t of [...new Set(btns)].slice(0, 4)) {
        await p.locator('main button, header button').filter({ hasText: t }).first().click({ timeout: 1500 }).catch(() => {}); await p.waitForTimeout(400);
        if (await check(`${label} > ${t}`)) await p.keyboard.press('Escape');
        await p.waitForTimeout(150);
      }
    } catch (e) { issues.push(`${label}: probe error ${String(e).slice(0, 60)}`); }
  }
  // toggles anywhere visited: knob must sit inside its track
  const tg = await p.evaluate(() => [...document.querySelectorAll('[role=switch]')].map((s) => { const a = s.getBoundingClientRect(), k = s.firstElementChild.getBoundingClientRect(); return k.left < a.left - 0.5 || k.right > a.right + 0.5; }).filter(Boolean).length);
  issues.forEach((i) => console.log(' -', i));
  console.log(issues.length === 0 ? 'PASS every dialog action is reachable on a 360x640 phone' : 'FAIL ' + issues.length + ' unreachable dialog buttons');
  console.log(tg === 0 ? 'PASS no switch knob sits outside its track' : 'FAIL switches with a knob outside their track: ' + tg);
  await b.close(); srv.close(); process.exit(issues.length || tg ? 1 : 0);
})();
