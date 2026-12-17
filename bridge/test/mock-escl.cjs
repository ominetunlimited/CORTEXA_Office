'use strict';
/* A pretend network scanner that speaks eSCL, for tests. Usage: node mock-escl.cjs --port 8099 [--images a.jpg,b.jpg,c.jpg] */
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');

function start({ port = 0, images, feederPages, busyFirst = false, slow = 0, noPaper = false } = {}) {
  const dir = path.join(__dirname, 'fixtures');
  const imgs = (images || [1, 2, 3].map((i) => path.join(dir, `page${i}.jpg`))).map((f) => fs.readFileSync(f));
  const state = { jobs: new Map(), lastSettings: null, deleted: [], posts: 0 };
  const caps = `<?xml version="1.0"?><scan:ScannerCapabilities xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm"><pwg:Version>2.6</pwg:Version><pwg:MakeAndModel>Mock AirScan 3000</pwg:MakeAndModel>
<scan:Platen><scan:PlatenInputCaps><pwg:MaxWidth>2550</pwg:MaxWidth><pwg:MaxHeight>3507</pwg:MaxHeight><scan:SettingProfiles><scan:SettingProfile><scan:ColorModes><scan:ColorMode>RGB24</scan:ColorMode><scan:ColorMode>Grayscale8</scan:ColorMode></scan:ColorModes><scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat></scan:DocumentFormats><scan:SupportedResolutions><scan:DiscreteResolutions><scan:DiscreteResolution><scan:XResolution>150</scan:XResolution><scan:YResolution>150</scan:YResolution></scan:DiscreteResolution><scan:DiscreteResolution><scan:XResolution>300</scan:XResolution><scan:YResolution>300</scan:YResolution></scan:DiscreteResolution><scan:DiscreteResolution><scan:XResolution>600</scan:XResolution><scan:YResolution>600</scan:YResolution></scan:DiscreteResolution></scan:DiscreteResolutions></scan:SupportedResolutions></scan:SettingProfile></scan:SettingProfiles></scan:PlatenInputCaps></scan:Platen>
<scan:Adf><scan:AdfSimplexInputCaps><pwg:MaxWidth>2550</pwg:MaxWidth><pwg:MaxHeight>4200</pwg:MaxHeight><scan:SettingProfiles><scan:SettingProfile><scan:ColorModes><scan:ColorMode>RGB24</scan:ColorMode><scan:ColorMode>Grayscale8</scan:ColorMode><scan:ColorMode>BlackAndWhite1</scan:ColorMode></scan:ColorModes><scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat></scan:DocumentFormats><scan:SupportedResolutions><scan:DiscreteResolutions><scan:DiscreteResolution><scan:XResolution>150</scan:XResolution><scan:YResolution>150</scan:YResolution></scan:DiscreteResolution><scan:DiscreteResolution><scan:XResolution>300</scan:XResolution><scan:YResolution>300</scan:YResolution></scan:DiscreteResolution></scan:DiscreteResolutions></scan:SupportedResolutions></scan:SettingProfile></scan:SettingProfiles></scan:AdfSimplexInputCaps><scan:AdfDuplexInputCaps><pwg:MaxWidth>2550</pwg:MaxWidth><pwg:MaxHeight>4200</pwg:MaxHeight></scan:AdfDuplexInputCaps></scan:Adf></scan:ScannerCapabilities>`;
  let busyLeft = busyFirst ? 1 : 0;
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8'); const u = req.url;
      if (req.method === 'GET' && u === '/eSCL/ScannerCapabilities') { res.writeHead(200, { 'Content-Type': 'text/xml' }); return res.end(caps); }
      if (req.method === 'POST' && u === '/eSCL/ScanJobs') {
        state.posts++; state.lastSettings = body; const feeder = /<pwg:InputSource>Feeder/.test(body);
        if (feeder && noPaper) { res.writeHead(201, { Location: '/eSCL/ScanJobs/empty' }); state.jobs.set('empty', { pages: [], next: 0 }); return res.end(); }
        const id = 'j' + state.posts; const count = feeder ? (feederPages || imgs.length) : 1;
        state.jobs.set(id, { pages: Array.from({ length: count }, (_, i) => imgs[i % imgs.length]), next: 0 }); res.writeHead(201, { Location: `/eSCL/ScanJobs/${id}` }); return res.end();
      }
      let m = /^\/eSCL\/ScanJobs\/([^/]+)\/NextDocument$/.exec(u);
      if (req.method === 'GET' && m) {
        const j = state.jobs.get(m[1]); if (!j) { res.writeHead(404); return res.end(); }
        if (busyLeft > 0) { busyLeft--; res.writeHead(503); return res.end(); }
        const send = () => { if (j.next >= j.pages.length) { res.writeHead(404); return res.end(); } const b = j.pages[j.next++]; res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length }); res.end(b); };
        return slow ? setTimeout(send, slow) : send();
      }
      m = /^\/eSCL\/ScanJobs\/([^/]+)$/.exec(u);
      if (req.method === 'DELETE' && m) { state.deleted.push(m[1]); state.jobs.delete(m[1]); res.writeHead(200); return res.end(); }
      res.writeHead(404); res.end();
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, state, port: server.address().port, url: `http://127.0.0.1:${server.address().port}/eSCL`, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) })));
}
module.exports = { start };
if (require.main === module) {
  const a = process.argv.slice(2); const get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  start({ port: Number(get('--port') || 8099), images: get('--images') ? get('--images').split(',') : undefined }).then((s) => console.log('mock eSCL scanner on', s.url));
}
