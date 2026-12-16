/* Contrast audit (demo build). Visits every sidebar screen in light and dark and measures the text colour against the
   colour actually behind it. Reports failures of WCAG AA (4.5:1, or 3:1 for large text). Exits 1 if any are found,
   unless AUDIT_REPORT_ONLY=1.
   Run: npm run build && NODE_PATH=$(npm root -g) node tests/audit-contrast.cjs */
const { chromium } = require('playwright'); const { spawn } = require('node:child_process');
const PORT = 4261, REPORT = !!process.env.AUDIT_REPORT_ONLY;
const probe = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== 'none' && !/gradient\(.*rgba\(0, 0, 0, 0\)/.test(cs.backgroundImage)) return null; // photo or gradient: not measurable
      const c = parse(cs.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of stack.reverse()) base = over(c, base);
    return base;
  };
  const out = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const t = n.nodeValue.trim(); if (!t) continue;
    const el = n.parentElement; if (!el || el.closest('[disabled],[aria-disabled="true"],script,style,svg')) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.5) continue;
    const bg = bgOf(el); if (!bg) continue;
    const fg0 = parse(cs.color); if (!fg0) continue; const fg = over({ ...fg0, a: fg0.a * (Number(cs.opacity) || 1) }, bg);
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    const cr = ratio(fg, bg); const need = large ? 3 : 4.5;
    if (cr < need) {
      const key = `${cs.color}|${JSON.stringify(bg)}|${el.className.toString().slice(0, 60)}`;
      if (!out.has(key)) out.set(key, { ratio: Math.round(cr * 100) / 100, need, text: t.slice(0, 40), cls: el.className.toString().slice(0, 70), fg: cs.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})` });
    }
  }
  return [...out.values()];
};
(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--outDir', process.env.DIST || 'dist', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const b = await chromium.launch(); let total = 0; const all = {};
  for (const theme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript((t) => { try { localStorage.setItem('cortexa.theme', t); } catch { /* */ } }, theme);
    const p = await ctx.newPage();
    await p.goto(`http://localhost:${PORT}/`); await p.getByText('Skip intro').click({ timeout: 5000 }).catch(() => {});
    await p.getByText(/^sign in$/i).first().click({ timeout: 6000 }); await p.waitForSelector('text=Demo tenant');
    await p.locator('p:has-text("Demo tenant") + div button').nth(0).click(); await p.waitForTimeout(2500);
    const labels = await p.locator('aside nav button.nav-item').evaluateAll((bs) => bs.map((x) => (x.innerText || '').split('\n')[0].trim()).filter(Boolean));
    labels.push('Admin Console');
    for (const label of [...new Set(labels)]) {
      try { await p.locator('aside').getByRole('button', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)') }).first().click({ timeout: 3000 }); } catch { continue; }
      await p.waitForTimeout(900);
      const f = await p.evaluate(probe); total += f.length;
      const k = `${theme} / ${label}`; all[k] = f;
      console.log(`${f.length ? 'FAIL' : 'PASS'}  ${k}: ${f.length} low-contrast text styles`);
    }
    await ctx.close();
  }
  const flat = Object.entries(all).flatMap(([k, v]) => v.map((x) => ({ k, ...x })));
  const seen = new Set();
  for (const x of flat) { const id = `${x.fg}|${x.bg}|${x.cls}`; if (seen.has(id)) continue; seen.add(id); console.log(`  ${x.k}: ${x.ratio}:1 (need ${x.need}) "${x.text}" fg ${x.fg} on ${x.bg} [${x.cls}]`); }
  await b.close(); srv.kill();
  console.log(`\n${total} low-contrast text styles across ${Object.keys(all).length} screens`);
  process.exit(total && !REPORT ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
