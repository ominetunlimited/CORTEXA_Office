'use strict';
/* Windows Image Acquisition (USB scanners with a Windows driver). UNTESTED: written from the WIA documentation and not yet run on a Windows computer.
   The property numbers below must be confirmed on real devices before this backend is relied on. Inputs travel in environment variables, never in the script text. */
const { execFile } = require('node:child_process'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');

const PS = (script, env, opts = {}) => new Promise((resolve, reject) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, timeout: opts.timeout || 60000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, signal: opts.signal }, (e, out, err) => (e ? reject(Object.assign(e, { stderr: String(err || '') })) : resolve(String(out))));
});

const LIST = `$dm = New-Object -ComObject WIA.DeviceManager; foreach ($d in $dm.DeviceInfos) { if ($d.Type -eq 1) { '{0}|{1}' -f $d.DeviceID, $d.Properties.Item('Name').Value } }`;

const SCAN = `
$ErrorActionPreference = 'Stop'
$dm = New-Object -ComObject WIA.DeviceManager
$info = $null; foreach ($d in $dm.DeviceInfos) { if ($d.DeviceID -eq $env:CSB_DEV) { $info = $d } }
if (-not $info) { throw 'device not found' }
$dev = $info.Connect(); $item = $dev.Items.Item(1)
function SetProp($o, $id, $v) { foreach ($p in $o.Properties) { if ($p.PropertyID -eq $id) { try { $p.Value = $v } catch {} } } }
$dpi = [int]$env:CSB_DPI
$intent = @{ color = 1; gray = 2; bw = 4 }[$env:CSB_COLOR]
SetProp $item 6146 $intent            # current intent
SetProp $item 6147 $dpi; SetProp $item 6148 $dpi   # horizontal and vertical resolution
SetProp $item 6149 0; SetProp $item 6150 0         # start of the area: top left, so nothing is cropped
$bw = 8.5; $bh = 11.7
foreach ($p in $dev.Properties) { if ($p.PropertyID -eq 3074) { $bw = $p.Value / 1000.0 }; if ($p.PropertyID -eq 3075) { $bh = $p.Value / 1000.0 } }  # bed size in 1/1000 inch
SetProp $item 6151 ([int]($bw * $dpi)); SetProp $item 6152 ([int]($bh * $dpi))
$feeder = ($env:CSB_SOURCE -eq 'feeder')
SetProp $dev 3088 ($(if ($feeder) { 1 } else { 2 }))   # document handling select: feeder or flatbed
if ($feeder -and $env:CSB_DUPLEX -eq '1') { SetProp $dev 3088 (1 -bor 4) }
$n = 0
while ($true) {
  try { $img = $item.Transfer('{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}') } catch { break }   # JPEG
  $n++; $img.SaveFile((Join-Path $env:CSB_OUT ('p{0:D3}.jpg' -f $n)))
  if (-not $feeder) { break }
}
if ($n -eq 0) { exit 7 }
`;

async function available() { return process.platform === 'win32'; }
async function list() { if (process.platform !== 'win32') return []; try { return (await PS(LIST, {})).split(/\r?\n/).filter(Boolean).map((l) => { const [dev, name] = l.split('|'); return { dev, name }; }); } catch { return []; } }
async function capabilities() { return { sources: ['flatbed', 'feeder'], duplex: true, colorModes: ['color', 'gray', 'bw'], resolutions: [100, 150, 200, 300, 600], formats: ['image/jpeg'], note: 'Reported capabilities are the common set. They are not read from the device yet.' }; }

async function scan(dev, o, onPage, signal) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csb-'));
  try {
    try { await PS(SCAN, { CSB_DEV: dev, CSB_DPI: String(o.dpi), CSB_COLOR: o.color, CSB_SOURCE: o.source, CSB_DUPLEX: o.duplex ? '1' : '0', CSB_OUT: dir }, { timeout: 300000, signal }); }
    catch (e) { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'ABORT' }); if (e.code === 7) throw Object.assign(new Error('No paper was found. Load the pages and try again.'), { code: 'empty' }); throw Object.assign(new Error('The scanner reported a problem. Check the cable, the cover and the paper.'), { code: 'scanner' }); }
    for (const f of fs.readdirSync(dir).filter((x) => /^p\d+\.jpg$/.test(x)).sort()) onPage(fs.readFileSync(path.join(dir, f)), 'image/jpeg');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
module.exports = { available, list, capabilities, scan, SCAN };
