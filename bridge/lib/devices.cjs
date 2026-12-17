'use strict';
/* One list of scanners from every backend, and one capability format for the web app. */
const escl = require('./escl.cjs'); const sane = require('./sane.cjs'); const wia = require('./wia.cjs');
const STD_DPI = [100, 150, 200, 300, 600];

class Devices {
  constructor(cfg) { this.cfg = cfg; this.byId = new Map(); }
  async refresh() {
    const out = [];
    for (const e of this.cfg.escl) { try { out.push({ id: escl.idFor(e.url), name: e.name || new URL(e.url).hostname, kind: 'escl', connection: 'network', url: e.url }); } catch { /* ignore a bad entry */ } }
    if (this.cfg.sane && await sane.available()) for (const d of await sane.list()) out.push({ id: 'sane:' + encodeURIComponent(d.dev), name: d.name, kind: 'sane', connection: 'local', dev: d.dev });
    if (this.cfg.wia && await wia.available()) for (const d of await wia.list()) out.push({ id: 'wia:' + encodeURIComponent(d.dev), name: d.name, kind: 'wia', connection: 'usb', dev: d.dev });
    this.byId = new Map(out.map((d) => [d.id, d])); return out.map(({ id, name, kind, connection }) => ({ id, name, kind, connection }));
  }
  async get(id) { if (!this.byId.has(id)) await this.refresh(); return this.byId.get(id) || null; }
  async capabilities(dev) {
    let c;
    if (dev.kind === 'escl') c = await escl.capabilities(dev.url); else if (dev.kind === 'sane') c = await sane.capabilities(dev.dev); else c = await wia.capabilities(dev.dev);
    const resolutions = (c.resolutions.length ? c.resolutions : STD_DPI);
    const colorModes = c.colorModes.length ? c.colorModes : ['color', 'gray'];
    const sources = c.sources.length ? c.sources : ['flatbed'];
    dev.caps = c; // kept for the scan, never sent
    return { sources, duplex: !!c.duplex, colorModes, resolutions, formats: ['image/jpeg'], defaults: { dpi: resolutions.includes(300) ? 300 : resolutions[resolutions.length - 1], color: colorModes.includes('color') ? 'color' : colorModes[0], source: sources[0] } };
  }
  /** Checks a scan request against what the device reported. Returns clean options or an error message. */
  check(cap, body) {
    const dpi = Number(body.dpi ?? cap.defaults.dpi); const color = String(body.color ?? cap.defaults.color); const source = String(body.source ?? cap.defaults.source); const duplex = !!body.duplex;
    if (!Number.isInteger(dpi) || !cap.resolutions.includes(dpi)) return { error: `This scanner supports ${cap.resolutions.join(', ')} dpi. Choose one of those.` };
    if (!cap.colorModes.includes(color)) return { error: `This scanner supports these colour modes: ${cap.colorModes.join(', ')}.` };
    if (!cap.sources.includes(source)) return { error: `This scanner has these paper sources: ${cap.sources.join(', ')}.` };
    if (duplex && !(source === 'feeder' && cap.duplex)) return { error: 'Two-sided scanning needs a document feeder that supports it.' };
    return { opts: { dpi, color, source, duplex } };
  }
  backendFor(dev) { return dev.kind === 'escl' ? { scan: (o, on, sig) => escl.scan(dev.url, o, on, sig) } : dev.kind === 'sane' ? { scan: (o, on, sig) => sane.scan(dev.dev, o, on, sig) } : { scan: (o, on, sig) => wia.scan(dev.dev, o, on, sig) }; }
}
module.exports = { Devices };
