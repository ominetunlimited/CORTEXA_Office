'use strict';
/* Bridge configuration. Sources, in order: built-in defaults, config file, environment.
   Allowed web origins are listed exactly. There are no wildcards. */
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');

const DEFAULT_PORT = 47631; const PORT_SPAN = 5; // the web app tries 47631 to 47635

function stateDir(env) {
  if (env.CSB_STATE_DIR) return env.CSB_STATE_DIR;
  if (process.platform === 'win32') return path.join(env.APPDATA || os.homedir(), 'CORTEXA Scan Bridge');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'CORTEXA Scan Bridge');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'cortexa-scan-bridge');
}

const ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;
function cleanOrigin(o) {
  const s = String(o || '').trim().replace(/\/+$/, '');
  if (!ORIGIN_RE.test(s)) throw new Error(`"${o}" is not a valid web origin. Use the form https://office.example.org with no path and no wildcard.`);
  return s.toLowerCase();
}

function load(env = process.env, overrides = {}) {
  const dir = stateDir(env); let file = {};
  try { file = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')); } catch { /* no config file yet */ }
  const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  const origins = [...(file.origins || []), ...list(env.CSB_ORIGINS), ...(overrides.origins || [])].map(cleanOrigin);
  const escl = [...(file.escl || []), ...list(env.CSB_ESCL).map((u) => ({ url: u })), ...(overrides.escl || [])];
  return {
    stateDir: dir,
    persist: !!(overrides.persist ?? !env.CSB_NO_PERSIST),
    port: Number(overrides.port ?? env.CSB_PORT ?? file.port ?? DEFAULT_PORT),
    portSpan: overrides.portSpan ?? PORT_SPAN,
    origins: [...new Set(origins)],
    dev: !!(overrides.dev ?? (env.CSB_DEV === '1' || file.dev)),     // dev accepts any localhost origin
    tokenHours: Number(overrides.tokenHours ?? env.CSB_TOKEN_HOURS ?? file.tokenHours ?? 8),
    escl,                                                              // manually added network scanners
    sane: overrides.sane ?? (env.CSB_SANE !== '0'),
    wia: overrides.wia ?? (env.CSB_WIA !== '0'),
  };
}
/** Adds sites and scanners to config.json without losing what is already there. Used by the installers. */
function saveConfig(env = process.env, patch = {}) {
  const dir = stateDir(env); const file = path.join(dir, 'config.json'); let cur = {};
  try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new file */ }
  cur.origins = [...new Set([...(cur.origins || []), ...(patch.origins || []).map(cleanOrigin)])];
  const have = new Set((cur.escl || []).map((e) => e.url)); cur.escl = [...(cur.escl || []), ...(patch.escl || []).filter((e) => !have.has(e.url))];
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(file + '.tmp', JSON.stringify(cur, null, 2), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
  return file;
}
module.exports = { load, saveConfig, cleanOrigin, DEFAULT_PORT, PORT_SPAN };
