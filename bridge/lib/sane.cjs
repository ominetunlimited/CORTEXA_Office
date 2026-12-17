'use strict';
/* SANE (Linux, and macOS with sane-backends): drives the scanimage command. Arguments are passed as an array, never through a shell,
   and every value is checked against what the device reported. Temporary files live in a private folder and are deleted at once. */
const { spawn, execFile } = require('node:child_process'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');

const run = (args, { timeout = 30000, signal } = {}) => new Promise((resolve, reject) => {
  execFile('scanimage', args, { timeout, maxBuffer: 256 * 1024 * 1024, encoding: 'buffer', signal }, (err, out, errOut) => (err ? reject(Object.assign(err, { stderr: String(errOut || '') })) : resolve({ out, err: String(errOut || '') })));
});

async function available() { try { await run(['--version'], { timeout: 5000 }); return true; } catch { return false; } }

async function list() {
  try {
    const { out } = await run(['-f', '%d|%v|%m|%t%n'], { timeout: 15000 });
    return String(out).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [dev, vendor, model, type] = l.split('|'); return { dev, name: [vendor, model].filter((x) => x && x !== 'Noname').join(' ') || dev, type }; });
  } catch { return []; }
}

function parseHelp(text) {
  const opt = (name) => { const m = new RegExp(`--${name}\\s+([^\\[\\n]+?)\\s*(?:\\[|\\n)`).exec(text); return m ? m[1].trim() : null; };
  const sources = (opt('source') || '').split('|').map((s) => s.trim()).filter(Boolean);
  const modes = (opt('mode') || '').split('|').map((s) => s.trim()).filter(Boolean);
  const resText = opt('resolution') || ''; const res = new Set();
  const range = /^(\d+)\.\.(\d+)/.exec(resText);
  if (range) { for (const r of [75, 100, 150, 200, 300, 400, 600, 1200]) if (r >= +range[1] && r <= +range[2]) res.add(r); }
  else for (const r of resText.replace(/dpi/i, '').split('|')) if (Number(r)) res.add(Number(r));
  const feeder = sources.find((s) => /feeder|adf/i.test(s)); const flat = sources.find((s) => /flatbed|platen|glass/i.test(s)) || (sources.length ? null : 'default');
  const duplex = sources.find((s) => /duplex/i.test(s));
  const colorModes = []; const lm = (re) => modes.find((m) => re.test(m));
  if (lm(/colou?r/i)) colorModes.push('color'); if (lm(/gr[ae]y/i)) colorModes.push('gray'); if (lm(/lineart|binary|black/i)) colorModes.push('bw');
  const map = { color: lm(/colou?r/i), gray: lm(/gr[ae]y/i), bw: lm(/lineart|binary|black/i) };
  const srcs = []; if (flat) srcs.push('flatbed'); if (feeder || duplex) srcs.push('feeder');
  return { sources: srcs, duplex: !!duplex, colorModes, resolutions: [...res].sort((a, b) => a - b), formats: ['image/jpeg'], saneModes: map, saneSources: { flatbed: flat && flat !== 'default' ? flat : null, feeder: feeder || null, duplex: duplex || null } };
}

async function capabilities(dev) { const { out } = await run(['-d', dev, '--help'], { timeout: 20000 }); return parseHelp(String(out)); }

const jpegOrPng = (buf) => (buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : 'application/octet-stream');

async function scan(dev, o, onPage, signal) {
  const caps = o.caps || await capabilities(dev);
  const args = ['-d', dev, '--format=jpeg'];
  if (caps.resolutions.length) args.push('--resolution', String(o.dpi));
  const m = caps.saneModes[o.color]; if (m) args.push('--mode', m);
  const src = o.source === 'feeder' ? (o.duplex && caps.saneSources.duplex ? caps.saneSources.duplex : caps.saneSources.feeder) : caps.saneSources.flatbed;
  if (src) args.push('--source', src);
  if (o.source !== 'feeder') {
    let r; try { r = await run(args, { timeout: 180000, signal }); } catch (e) { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'ABORT' }); throw Object.assign(new Error(`The scanner reported a problem. ${(e.stderr || '').split('\n')[0] || ''}`.trim()), { code: 'scanner' }); }
    onPage(r.out, jpegOrPng(r.out)); return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-')); fs.chmodSync(dir, 0o700);
  try {
    await new Promise((resolve) => {
      const p = spawn('scanimage', [...args, `--batch=${path.join(dir, 'p%03d.jpg')}`, '--batch-start=1'], { stdio: ['ignore', 'ignore', 'pipe'] });
      const stop = () => p.kill('SIGTERM'); signal?.addEventListener('abort', stop, { once: true });
      p.on('close', resolve); p.on('error', resolve);
    }); // a feeder that runs out of paper ends the batch with a non-zero code, which is normal
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'ABORT' });
    const files = fs.readdirSync(dir).filter((f) => /^p\d+\.jpg$/.test(f)).sort();
    for (const f of files) { const b = fs.readFileSync(path.join(dir, f)); if (b.length) onPage(b, jpegOrPng(b)); }
    if (!files.length) throw Object.assign(new Error('No paper was found in the feeder. Load the pages and try again.'), { code: 'empty' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
module.exports = { available, list, capabilities, scan, parseHelp };
