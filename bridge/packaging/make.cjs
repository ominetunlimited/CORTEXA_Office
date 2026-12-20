'use strict';
/* Builds the CORTEXA Scan Bridge as one self-contained program, with Node inside it, so nobody has to install Node.
   Builds for the computer it runs on: build on Windows for Windows, on a Mac for macOS, on Linux for Linux.
   Output: bridge/out/cortexa-scan-bridge(.exe) and a .sha256 file. Needs: npm install (inside bridge/). */
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto'); const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..'); const out = path.join(root, 'out'); const win = process.platform === 'win32'; const mac = process.platform === 'darwin';
const exe = path.join(out, 'cortexa-scan-bridge' + (win ? '.exe' : ''));
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

(async () => {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  // 1. one file with all the code
  require('esbuild').buildSync({ entryPoints: [path.join(root, 'cortexa-scan-bridge.cjs')], bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: path.join(out, 'bundle.cjs'), legalComments: 'none', logLevel: 'error' });
  // 2. the blob Node runs
  fs.writeFileSync(path.join(out, 'sea-config.json'), JSON.stringify({ main: path.join(out, 'bundle.cjs'), output: path.join(out, 'sea.blob'), disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(out, 'sea-config.json')], { stdio: 'inherit' });
  // 3. a copy of Node with the blob put inside
  fs.copyFileSync(process.execPath, exe); fs.chmodSync(exe, 0o755);
  if (mac) { try { execFileSync('codesign', ['--remove-signature', exe], { stdio: 'inherit' }); } catch { /* unsigned already */ } }
  const { inject } = require('postject');
  await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(out, 'sea.blob')), { sentinelFuse: FUSE, ...(mac ? { machoSegmentName: 'NODE_SEA' } : {}) });
  // 4. macOS will not run an unsigned program on Apple silicon. Sign with a certificate if one is given, otherwise ad hoc (fine for testing, not for distribution).
  if (mac) execFileSync('codesign', ['--sign', process.env.CSB_MAC_IDENTITY || '-', '--force', exe], { stdio: 'inherit' });
  // 5. Windows: sign with the organisation certificate when one is given (avoids SmartScreen warnings)
  if (win && process.env.CSB_WIN_PFX) execFileSync('signtool', ['sign', '/f', process.env.CSB_WIN_PFX, '/p', process.env.CSB_WIN_PFX_PASSWORD || '', '/fd', 'SHA256', '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256', exe], { stdio: 'inherit' });
  const sum = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  fs.writeFileSync(exe + '.sha256', `${sum}  ${path.basename(exe)}\n`);
  for (const f of ['bundle.cjs', 'sea-config.json', 'sea.blob']) fs.rmSync(path.join(out, f), { force: true });
  console.log(`Built ${path.relative(process.cwd(), exe)} (${(fs.statSync(exe).size / 1048576).toFixed(0)} MB)\nsha256 ${sum}`);
})().catch((e) => { console.error(e); process.exit(1); });
