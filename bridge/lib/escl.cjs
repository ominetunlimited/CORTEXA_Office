'use strict';
/* eSCL (AirScan / Mopria Scan): the open protocol most current network and wireless scanners speak over plain HTTP.
   Works on Windows, Mac and Linux with no driver. The scan always covers the whole glass or sheet: nothing is cropped. */
const http = require('node:http'); const https = require('node:https'); const crypto = require('node:crypto');

const tag = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml); return m ? m[1].trim() : null; };
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map((m) => m[1].trim());

const isPrivateHost = (h) => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /\.local$/i.test(h) || h === 'localhost';

function request(urlStr, { method = 'GET', body = null, headers = {}, timeout = 20000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr); const lib = u.protocol === 'https:' ? https : http;
    if (!/^https?:$/.test(u.protocol)) return reject(new Error('Scanner address must start with http:// or https://'));
    // Scanners with self-signed certificates are accepted only on the local network.
    const opts = { method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) }, timeout, rejectUnauthorized: !(u.protocol === 'https:' && isPrivateHost(u.hostname)), signal };
    const req = lib.request(u, opts, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); });
    req.on('timeout', () => req.destroy(Object.assign(new Error('The scanner did not answer in time.'), { code: 'ETIMEDOUT' })));
    req.on('error', reject); if (body) req.write(body); req.end();
  });
}

function baseOf(url) { const u = new URL(url); u.hash = ''; u.search = ''; if (!/\/escl\/?$/i.test(u.pathname)) u.pathname = (u.pathname.replace(/\/$/, '') + '/eSCL'); return u.toString().replace(/\/$/, ''); }

const COLOR_OUT = { RGB24: 'color', Grayscale8: 'gray', BlackAndWhite1: 'bw' };
const COLOR_IN = { color: 'RGB24', gray: 'Grayscale8', bw: 'BlackAndWhite1' };

function parseCaps(xml) {
  const platen = tag(xml, 'Platen'); const adf = tag(xml, 'Adf'); const sources = [];
  if (platen) sources.push('flatbed'); if (adf) sources.push('feeder');
  const sec = (s) => s || '';
  const colors = new Set(); for (const s of [platen, adf]) for (const c of tags(sec(s), 'ColorMode')) if (COLOR_OUT[c]) colors.add(COLOR_OUT[c]);
  const res = new Set(); let min = 0, max = 0;
  for (const s of [platen, adf]) {
    for (const d of tags(sec(s), 'DiscreteResolution')) { const x = Number(tag(d, 'XResolution')); if (x) res.add(x); }
    const rr = tag(sec(s), 'XResolutionRange'); if (rr) { min = Number(tag(rr, 'Min')) || min; max = Number(tag(rr, 'Max')) || max; }
  }
  if (!res.size && max) for (const r of [75, 100, 150, 200, 300, 400, 600, 1200]) if (r >= min && r <= max) res.add(r);
  const area = (s) => ({ w: Number(tag(sec(s), 'MaxWidth')) || 2550, h: Number(tag(sec(s), 'MaxHeight')) || 3508 }); // 1/300 inch
  const fmts = new Set(); for (const f of tags(xml, 'DocumentFormat')) fmts.add(f);
  return {
    sources, duplex: !!(adf && tag(adf, 'AdfDuplexInputCaps')), colorModes: [...colors], resolutions: [...res].sort((a, b) => a - b),
    formats: [...fmts], maxArea: { flatbed: area(platen), feeder: area(adf) },
    name: tag(xml, 'MakeAndModel') || null,
  };
}

function settingsXml({ source, duplex, color, dpi, area, format = 'image/jpeg' }) {
  const n = (v) => String(Math.round(Number(v)));
  return `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm" xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03">
<pwg:Version>2.6</pwg:Version>
<pwg:ScanRegions><pwg:ScanRegion><pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits><pwg:XOffset>0</pwg:XOffset><pwg:YOffset>0</pwg:YOffset><pwg:Width>${n(area.w)}</pwg:Width><pwg:Height>${n(area.h)}</pwg:Height></pwg:ScanRegion></pwg:ScanRegions>
<pwg:InputSource>${source === 'feeder' ? 'Feeder' : 'Platen'}</pwg:InputSource>
<scan:ColorMode>${COLOR_IN[color] || 'RGB24'}</scan:ColorMode>
<scan:XResolution>${n(dpi)}</scan:XResolution><scan:YResolution>${n(dpi)}</scan:YResolution>
<pwg:DocumentFormat>${format}</pwg:DocumentFormat>${source === 'feeder' && duplex ? '\n<scan:Duplex>true</scan:Duplex>' : ''}
</scan:ScanSettings>`;
}

async function capabilities(url) {
  const r = await request(baseOf(url) + '/ScannerCapabilities');
  if (r.status !== 200) throw new Error(`The scanner answered with status ${r.status}. Check the address and that the scanner is switched on.`);
  return parseCaps(r.body.toString('utf8'));
}

const sleep = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Cancelled'), { code: 'ABORT' })); }, { once: true }); });

async function scan(url, o, onPage, signal) {
  const base = baseOf(url); const caps = o.caps || await capabilities(url);
  const area = caps.maxArea[o.source] || caps.maxArea.flatbed;
  const fmt = caps.formats.includes('image/jpeg') ? 'image/jpeg' : caps.formats[0] || 'image/jpeg';
  const post = await request(base + '/ScanJobs', { method: 'POST', body: settingsXml({ ...o, area, format: fmt }), headers: { 'Content-Type': 'text/xml' }, signal });
  if (post.status === 503) throw Object.assign(new Error('The scanner is busy. Wait a moment and try again.'), { code: 'busy' });
  if (post.status !== 201 || !post.headers.location) throw Object.assign(new Error(`The scanner refused the settings (status ${post.status}). Try a lower resolution or another source.`), { code: 'refused' });
  const job = new URL(post.headers.location, base + '/').toString().replace(/\/$/, '');
  let pages = 0;
  try {
    for (;;) {
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'ABORT' });
      const r = await request(job + '/NextDocument', { signal, timeout: 120000 });
      if (r.status === 200) { pages++; onPage(r.body, r.headers['content-type'] || fmt); if (o.source !== 'feeder') break; continue; }
      if (r.status === 404 || r.status === 410) break;                     // no more pages
      if (r.status === 503) { await sleep(600, signal); continue; }         // still scanning
      throw new Error(`The scanner stopped with status ${r.status}. Check for a paper jam or an open cover.`);
    }
  } finally { request(job, { method: 'DELETE', timeout: 5000 }).catch(() => undefined); }
  if (!pages) throw Object.assign(new Error(o.source === 'feeder' ? 'No paper was found in the feeder. Load the pages and try again.' : 'The scanner returned no image.'), { code: 'empty' });
}

const idFor = (url) => 'escl:' + crypto.createHash('sha1').update(baseOf(url)).digest('hex').slice(0, 10);
module.exports = { capabilities, scan, parseCaps, settingsXml, baseOf, idFor, request, tag, tags };
