'use strict';
/* Pairing and tokens.
   - A six digit pairing code is shown only to the person at this computer (console and a local page that web pages cannot read).
   - The web app sends the code once and receives a token that is tied to that site's origin.
   - Only a hash of each token is kept. Tokens expire. Wrong codes are rate limited. */
const crypto = require('node:crypto'); const fs = require('node:fs'); const path = require('node:path');

const CODE_TTL_MS = 5 * 60 * 1000; const MAX_FAILS = 5; const LOCK_MS = 60 * 1000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

class Auth {
  constructor({ tokenHours = 8, stateFile = null, now = () => Date.now() } = {}) {
    this.tokenMs = tokenHours * 3600 * 1000; this.stateFile = stateFile; this.now = now;
    this.sessions = new Map(); this.fails = 0; this.lockedUntil = 0; this.code = null;
    if (stateFile) { try { for (const [h, s] of Object.entries(JSON.parse(fs.readFileSync(stateFile, 'utf8')))) this.sessions.set(h, s); } catch { /* first run */ } }
    this.sweep();
  }
  currentCode() {
    if (!this.code || this.code.exp <= this.now()) this.code = { value: String(crypto.randomInt(0, 1000000)).padStart(6, '0'), exp: this.now() + CODE_TTL_MS };
    return this.code;
  }
  pair(origin, code, name) {
    if (!origin) return { ok: false, status: 400, error: 'origin_required', message: 'Pairing must come from the CORTEXA web app.' };
    if (this.now() < this.lockedUntil) return { ok: false, status: 429, error: 'locked', message: `Too many wrong codes. Wait ${Math.ceil((this.lockedUntil - this.now()) / 1000)} seconds, then try again.`, retryAfter: Math.ceil((this.lockedUntil - this.now()) / 1000) };
    const cur = this.currentCode(); const a = Buffer.from(String(code || '').replace(/\s+/g, '')); const b = Buffer.from(cur.value);
    const good = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!good) {
      this.fails++;
      if (this.fails >= MAX_FAILS) { this.fails = 0; this.lockedUntil = this.now() + LOCK_MS; this.code = null; }
      return { ok: false, status: 403, error: 'wrong_code', message: 'That code is not right. Read the current code from the bridge on this computer and try again.' };
    }
    this.fails = 0; this.code = null; // a code works once
    const token = crypto.randomBytes(32).toString('base64url'); const exp = this.now() + this.tokenMs;
    this.sessions.set(sha(token), { origin, name: String(name || 'Browser').slice(0, 60), exp, created: this.now() });
    this.save();
    return { ok: true, token, expiresAt: new Date(exp).toISOString() };
  }
  verify(header, origin) {
    const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header || ''); if (!m) return null;
    const h = sha(m[1]); const s = this.sessions.get(h); if (!s) return null;
    if (s.exp <= this.now()) { this.sessions.delete(h); this.save(); return null; }
    if (origin && s.origin !== origin) return null; // a token only works for the site it was issued to
    return { hash: h, ...s };
  }
  revoke(hash) { this.sessions.delete(hash); this.save(); }
  sweep() { let ch = false; for (const [h, s] of this.sessions) if (s.exp <= this.now()) { this.sessions.delete(h); ch = true; } if (ch) this.save(); }
  save() {
    if (!this.stateFile) return;
    try { fs.mkdirSync(path.dirname(this.stateFile), { recursive: true, mode: 0o700 }); fs.writeFileSync(this.stateFile, JSON.stringify(Object.fromEntries(this.sessions)), { mode: 0o600 }); } catch { /* pairing then lasts until restart */ }
  }
}
module.exports = { Auth, sha };
