#!/usr/bin/env node
'use strict';
/* CORTEXA Scan Bridge.
   cortexa-scan-bridge [run]            start the bridge (the default)
   cortexa-scan-bridge pair             show the pairing code and open the pairing page in the browser
   cortexa-scan-bridge --version | --help
   Options for run:  --origin <url> (repeat)  --escl <url> (repeat)  --port <n>  --dev   (the same can be set with CSB_ORIGINS, CSB_ESCL, CSB_PORT, CSB_DEV) */
const { spawn } = require('node:child_process');
const { load, saveConfig, DEFAULT_PORT, PORT_SPAN } = require('./lib/config.cjs'); const { create, VERSION } = require('./lib/server.cjs');

const HELP = `CORTEXA Scan Bridge ${VERSION}
Lets CORTEXA Scan in your browser use scanners and printers connected to this computer or your office network.

  cortexa-scan-bridge            Start the bridge
  cortexa-scan-bridge pair       Show the pairing code and open the pairing page
  cortexa-scan-bridge configure  Save allowed websites and scanners (--origin, --escl) for next time
  cortexa-scan-bridge --version

Options for start:
  --origin <url>   Website allowed to use the bridge, for example https://office.example.org (repeat for more)
  --escl <url>     Network scanner address to add (repeat for more)
  --port <n>       First port to listen on (default ${DEFAULT_PORT})
  --dev            Allow any localhost website, for testing only
`;

function args() {
  let a = process.argv.slice(2);
  try { if (require('node:sea').isSea()) a = process.argv.slice(process.argv[1] && /^[-a-z]/i.test(process.argv[1]) && !/[\\/]/.test(process.argv[1]) ? 1 : 2); } catch { /* not a packaged build */ }
  return a;
}
function parse(argv) {
  const o = { cmd: 'run', origins: [], escl: [], port: undefined, dev: false, noOpen: false, help: false, version: false, bad: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]; const val = () => { const v = argv[++i]; if (!v || v.startsWith('--')) o.bad = `${x} needs a value.`; return v; };
    if (x === 'run' || x === 'pair' || x === 'configure') o.cmd = x; else if (x === '--origin') { const v = val(); if (v) o.origins.push(v); } else if (x === '--escl') { const v = val(); if (v) o.escl.push({ url: v }); }
    else if (x === '--port') { const v = Number(val()); if (!Number.isInteger(v) || v < 1 || v > 65530) o.bad = '--port needs a number between 1 and 65530.'; else o.port = v; }
    else if (x === '--dev') o.dev = true; else if (x === '--no-open') o.noOpen = true; else if (x === '--help' || x === '-h') o.help = true; else if (x === '--version' || x === '-v') o.version = true; else o.bad = `Unknown option ${x}. Try --help.`;
  }
  return o;
}

function openUrl(url) {
  try {
    const [cmd, a] = process.platform === 'win32' ? ['cmd.exe', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    const p = spawn(cmd, a, { stdio: 'ignore', detached: true, windowsHide: true }); p.on('error', () => undefined); p.unref(); return true;
  } catch { return false; }
}

async function pair(o) {
  const first = o.port || DEFAULT_PORT;
  for (let p = first; p < first + PORT_SPAN; p++) {
    const base = `http://127.0.0.1:${p}`;
    try {
      const h = await fetch(`${base}/v1/health`, { signal: AbortSignal.timeout(1500) }); const j = await h.json(); if (!j.ok) continue;
      const page = await (await fetch(`${base}/pair`, { headers: { 'Sec-Fetch-Site': 'none' }, signal: AbortSignal.timeout(2000) })).text(); // this program runs on the same computer, so it may read the code
      const m = /(\d{3}) (\d{3})/.exec(page); if (!m) throw new Error('no code');
      console.log(`Pairing code: ${m[1]} ${m[2]}   (works once, valid for five minutes)`);
      if (!o.noOpen) { console.log('Opening the pairing page in your browser. Enter the code in CORTEXA Scan.'); openUrl(`${base}/pair`); }
      return 0;
    } catch { /* try the next port */ }
  }
  console.error('The CORTEXA Scan Bridge is not running on this computer. Start it, or sign out and sign in again, then try again.');
  return 1;
}

function run(o) {
  let cfg; try { cfg = load(process.env, { origins: o.origins, escl: o.escl, ...(o.port ? { port: o.port } : {}), ...(o.dev ? { dev: true } : {}) }); } catch (e) { console.error(e.message); return 2; }
  if (!cfg.origins.length && !cfg.dev) { console.error('No websites are allowed yet. Start with --origin https://your-cortexa-address (or set CSB_ORIGINS). For local testing only, use --dev.'); return 2; }
  const bridge = create(cfg, { log: (ev, extra) => console.log(new Date().toISOString(), ev, extra || '') }); // events only, never document content
  bridge.listen().then((port) => {
    const c = bridge.auth.currentCode().value;
    console.log(`CORTEXA Scan Bridge ${VERSION} listening on http://127.0.0.1:${port}`);
    console.log(`Allowed sites: ${cfg.origins.join(', ') || '(any localhost, dev mode)'}`);
    console.log(`Pairing code: ${c.slice(0, 3)} ${c.slice(3)}   (works once, valid for five minutes; run "cortexa-scan-bridge pair" for a fresh one)`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => bridge.close().then(() => process.exit(0)));
  return null;
}

const o = parse(args());
if (o.bad) { console.error(o.bad); process.exit(2); }
if (o.help) { console.log(HELP); process.exit(0); }
if (o.version) { console.log(VERSION); process.exit(0); }
if (o.cmd === 'configure') { try { console.log('Saved to ' + saveConfig(process.env, { origins: o.origins, escl: o.escl })); process.exit(0); } catch (e) { console.error(e.message); process.exit(2); } }
if (o.cmd === 'pair') pair(o).then((c) => process.exit(c)); else { const c = run(o); if (c !== null) process.exit(c); }
