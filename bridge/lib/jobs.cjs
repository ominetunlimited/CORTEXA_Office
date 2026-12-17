'use strict';
/* Scan jobs. Pages stay in memory only. A page is handed over once and then deleted. Idle jobs are wiped. */
const crypto = require('node:crypto');
const TTL_MS = 10 * 60 * 1000; const MAX_PAGES = 200; const MAX_BYTES = 600 * 1024 * 1024;

class Jobs {
  constructor({ now = () => Date.now(), ttl = TTL_MS } = {}) { this.jobs = new Map(); this.now = now; this.ttl = ttl; this.timer = setInterval(() => this.sweep(), 30000); this.timer.unref(); }
  busy(deviceId) { for (const j of this.jobs.values()) if (j.deviceId === deviceId && j.state === 'scanning') return true; return false; }
  start({ deviceId, ownerHash, opts, backend }) {
    const job = { id: crypto.randomUUID(), deviceId, ownerHash, state: 'scanning', pages: [], served: 0, bytes: 0, error: null, ac: new AbortController(), touched: this.now() };
    this.jobs.set(job.id, job);
    backend.scan(opts, (buf, mime) => {
      if (job.pages.length >= MAX_PAGES || job.bytes + buf.length > MAX_BYTES) { job.ac.abort(); job.error = { code: 'too_large', message: 'The scan got too large. Scan fewer pages at a time or use a lower resolution.' }; return; }
      job.bytes += buf.length; job.pages.push({ n: job.pages.length + 1, mime, buf, bytes: buf.length }); job.touched = this.now();
    }, job.ac.signal).then(() => { if (job.state === 'scanning') job.state = job.error ? 'error' : 'done'; })
      .catch((e) => { if (job.state !== 'scanning') return; if (e && e.code === 'ABORT') job.state = job.error ? 'error' : 'cancelled'; else { job.state = 'error'; job.error = { code: e.code || 'scanner', message: e.message || 'The scan failed.' }; } })
      .finally(() => { job.touched = this.now(); });
    return job;
  }
  get(id, ownerHash) { const j = this.jobs.get(id); return j && j.ownerHash === ownerHash ? j : null; }
  view(j) { j.touched = this.now(); return { id: j.id, state: j.state, error: j.error, pages: j.pages.filter((p) => p.buf).map((p) => ({ n: p.n, mime: p.mime, bytes: p.bytes })), servedPages: j.served }; }
  /** One-time download: the page bytes are dropped as soon as they are sent. */
  take(j, n) { const p = j.pages.find((x) => x.n === n && x.buf); if (!p) return null; const buf = p.buf; p.buf = null; j.bytes -= buf.length; j.served++; j.touched = this.now(); return { buf, mime: p.mime }; }
  cancel(j) { if (j.state === 'scanning') { j.state = 'cancelled'; j.ac.abort(); } this.purge(j); }
  purge(j) { for (const p of j.pages) p.buf = null; this.jobs.delete(j.id); }
  purgeOwner(hash) { for (const j of [...this.jobs.values()]) if (j.ownerHash === hash) { if (j.state === 'scanning') j.ac.abort(); this.purge(j); } }
  sweep() { for (const j of [...this.jobs.values()]) if (this.now() - j.touched > this.ttl && j.state !== 'scanning') this.purge(j); }
  close() { clearInterval(this.timer); for (const j of [...this.jobs.values()]) { if (j.state === 'scanning') j.ac.abort(); this.purge(j); } }
}
module.exports = { Jobs };
