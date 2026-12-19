/* Device check: measures, on the real device, the things the native shells depend on. Pure logic with every browser
   capability injected, so it is unit tested here and run for real by DeviceCheck.tsx.
   Nothing in this file talks to a workspace or sends data anywhere. */
import type { PlatformInfo } from './detect';

export type CheckStatus = 'pass' | 'fail' | 'unsupported' | 'info' | 'manual';
export interface CheckResult { id: string; label: string; status: CheckStatus; detail: string }

export interface KV {
  put(key: string, value: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | undefined>;
  keys(): Promise<string[]>;
  remove(key: string): Promise<void>;
}

export interface CheckEnv {
  platform: PlatformInfo;
  userAgent: string;
  online: boolean;
  kv: KV | null;
  local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  storage?: { persisted?: () => Promise<boolean>; persist?: () => Promise<boolean>; estimate?: () => Promise<{ usage?: number; quota?: number }> };
  subtle?: SubtleCrypto;
  hasServiceWorker: boolean;
  swControlled: boolean;
  hasNotification: boolean;
  notificationPermission?: string;
  hasPushManager: boolean;
  hasWebAuthn: boolean;
  platformAuthenticator?: () => Promise<boolean>;
  hasGetUserMedia: boolean;
  enumerateDevices?: () => Promise<{ kind: string }[]>;
  /** Asks the configured Supabase project for its health. Absent when the build has no backend. */
  reachBackend?: () => Promise<{ ok: boolean; status: number }>;
  now: () => number;
}

export const DURABILITY_BYTES = 2 * 1024 * 1024;
const KEEP_RECORDS = 5;

/* A fixed, reproducible pattern, so a stored record can be re-checked without keeping a second copy. */
export function pattern(seed: number, length = DURABILITY_BYTES): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) & 255;
  return out;
}
export function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
const recordKey = (ts: number, seed: number, sum: string) => `durability:${ts}:${seed}:${sum}`;
const parseKey = (k: string) => { const m = /^durability:(\d+):(\d+):([0-9a-f]{8})$/.exec(k); return m ? { ts: Number(m[1]), seed: Number(m[2]), sum: m[3] } : null; };

const ok = (id: string, label: string, detail: string): CheckResult => ({ id, label, status: 'pass', detail });
const bad = (id: string, label: string, detail: string): CheckResult => ({ id, label, status: 'fail', detail });
const no = (id: string, label: string, detail: string): CheckResult => ({ id, label, status: 'unsupported', detail });
const info = (id: string, label: string, detail: string): CheckResult => ({ id, label, status: 'info', detail });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

export async function checkStorageDurability(env: CheckEnv): Promise<CheckResult[]> {
  const label = 'Saved data survives closing the app';
  if (!env.kv) return [no('idb', 'Local database (IndexedDB)', 'Not available in this environment.')];
  const out: CheckResult[] = [];
  try {
    const seed = env.now() % 251;
    const probe = pattern(seed, 64 * 1024);
    await env.kv.put('probe', probe);
    const back = await env.kv.get('probe');
    await env.kv.remove('probe');
    out.push(back && fnv1a(back) === fnv1a(probe) ? ok('idb', 'Local database (IndexedDB)', 'Wrote and read back 64 KB correctly.') : bad('idb', 'Local database (IndexedDB)', 'What was read back did not match what was written.'));
  } catch (e) { out.push(bad('idb', 'Local database (IndexedDB)', `Failed: ${msg(e)}`)); return out; }

  try {
    /* Records left by earlier launches: this is the real durability test. */
    const keys = (await env.kv.keys()).filter((k) => k.startsWith('durability:'));
    let intact = 0, lost = 0, oldest = Infinity;
    for (const k of keys) {
      const p = parseKey(k); if (!p) continue;
      const v = await env.kv.get(k);
      if (v && v.length === DURABILITY_BYTES && fnv1a(v) === p.sum && fnv1a(pattern(p.seed)) === p.sum) { intact++; oldest = Math.min(oldest, p.ts); } else lost++;
    }
    /* Write this launch's record, then trim old ones. */
    const ts = env.now(); const seed = ts % 251; const data = pattern(seed);
    await env.kv.put(recordKey(ts, seed, fnv1a(data)), data);
    const all = (await env.kv.keys()).filter((k) => k.startsWith('durability:')).sort();
    for (const k of all.slice(0, Math.max(0, all.length - KEEP_RECORDS))) await env.kv.remove(k);
    /* A launch counter kept in the small settings store tells "first launch" apart from "the database was emptied". */
    let before = 0;
    try { before = Number(env.local?.getItem('cortexa-check-launches') ?? 0) || 0; env.local?.setItem('cortexa-check-launches', String(before + 1)); } catch { /* counter is best effort */ }
    if (lost === 0 && intact === 0 && before > 0) out.push(bad('durability', label, `This is launch ${before + 1} on this device, but every earlier test record is gone. The local database was emptied between launches. Saved data is NOT reliable in this environment.`));
    else if (lost > 0) out.push(bad('durability', label, `${lost} of ${intact + lost} earlier test records were missing or damaged. Saved data is NOT reliable in this environment.`));
    else if (intact === 0) out.push(info('durability', label, 'First launch: a 2 MB test record was saved. Close the app completely, open it again, and run this check once more.'));
    else out.push(ok('durability', label, `${intact} earlier test record${intact === 1 ? '' : 's'} intact, the oldest from ${Math.round((env.now() - oldest) / 60000)} minutes ago.`));
  } catch (e) { out.push(bad('durability', label, `Failed: ${msg(e)}`)); }
  return out;
}

export async function runChecks(env: CheckEnv): Promise<CheckResult[]> {
  const r: CheckResult[] = [];
  r.push(info('platform', 'Platform', `${env.platform.shell} on ${env.platform.os}; ${env.platform.engine}`));
  r.push(info('online', 'Connection', env.online ? 'The device reports it is online.' : 'The device reports it is offline.'));

  r.push(...await checkStorageDurability(env));

  if (env.local) {
    try { env.local.setItem('cortexa-check', '1'); const v = env.local.getItem('cortexa-check'); env.local.removeItem('cortexa-check'); r.push(v === '1' ? ok('ls', 'Small settings storage (localStorage)', 'Works.') : bad('ls', 'Small settings storage (localStorage)', 'Read back a different value.')); }
    catch (e) { r.push(bad('ls', 'Small settings storage (localStorage)', `Failed: ${msg(e)}`)); }
  } else r.push(no('ls', 'Small settings storage (localStorage)', 'Not available.'));

  if (env.storage?.estimate) {
    try {
      const est = await env.storage.estimate();
      const persisted = env.storage.persisted ? await env.storage.persisted() : undefined;
      const asked = persisted === false && env.storage.persist ? await env.storage.persist() : persisted;
      const mb = (n?: number) => (n === undefined ? 'unknown' : `${Math.round(n / 1048576)} MB`);
      r.push(info('quota', 'Storage space', `Used ${mb(est.usage)} of about ${mb(est.quota)}. Protected from automatic clean-up: ${asked === undefined ? 'unknown' : asked ? 'yes' : 'no'}.`));
    } catch (e) { r.push(info('quota', 'Storage space', `Could not be read: ${msg(e)}`)); }
  } else r.push(no('quota', 'Storage space', 'The storage estimate is not available.'));

  if (env.subtle) {
    try {
      const key = await env.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const iv = new Uint8Array(12); const plain = new Uint8Array([1, 2, 3, 4, 5]);
      const enc = await env.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
      const dec = new Uint8Array(await env.subtle.decrypt({ name: 'AES-GCM', iv }, key, enc));
      r.push(dec.length === 5 && dec[4] === 5 ? ok('crypto', 'Encryption for the offline vault', 'AES-GCM encrypt and decrypt work.') : bad('crypto', 'Encryption for the offline vault', 'Decrypted data did not match.'));
    } catch (e) { r.push(bad('crypto', 'Encryption for the offline vault', `Failed: ${msg(e)}`)); }
  } else r.push(bad('crypto', 'Encryption for the offline vault', 'Web Crypto is not available, so the offline vault cannot work here.'));

  r.push(env.hasServiceWorker
    ? info('sw', 'Service worker', env.platform.isNative ? 'Supported, but the app does not use it inside a native shell (the files are inside the installer).' : `Supported. Controlling this page: ${env.swControlled ? 'yes' : 'no'}.`)
    : info('sw', 'Service worker', 'Not supported here. The app does not need it inside a native shell.'));

  if (env.hasWebAuthn) {
    try { const a = env.platformAuthenticator ? await env.platformAuthenticator() : false; r.push(info('webauthn', 'Fingerprint or face unlock (WebAuthn)', a ? 'A built-in authenticator is available.' : 'Supported, but no built-in authenticator was found.')); }
    catch (e) { r.push(info('webauthn', 'Fingerprint or face unlock (WebAuthn)', `Could not be checked: ${msg(e)}`)); }
  } else r.push(no('webauthn', 'Fingerprint or face unlock (WebAuthn)', 'Not available. A native biometric adapter would be needed.'));

  r.push(env.hasNotification && env.hasPushManager
    ? info('push', 'Web push', `Supported. Permission: ${env.notificationPermission ?? 'unknown'}.`)
    : no('push', 'Web push', env.platform.isNative ? 'Not available in this shell, as expected. Native push (FCM, WNS, APNs) is built in stage 10C.' : 'Not available in this browser.'));

  if (env.hasGetUserMedia) {
    try {
      const d = env.enumerateDevices ? (await env.enumerateDevices()).filter((x) => x.kind === 'videoinput').length : 0;
      r.push(info('camera', 'Camera for scanning', `Camera API present; ${d} camera${d === 1 ? '' : 's'} listed. Use the camera test button to try a real capture.`));
    } catch (e) { r.push(info('camera', 'Camera for scanning', `Camera API present; devices could not be listed: ${msg(e)}`)); }
  } else r.push(no('camera', 'Camera for scanning', 'No camera API. Scanning would need a native camera plugin.'));

  if (env.reachBackend) {
    try { const h = await env.reachBackend(); r.push(h.ok ? ok('backend', 'Reach the CORTEXA backend from here', `The server answered (status ${h.status}).`) : bad('backend', 'Reach the CORTEXA backend from here', `The server answered with status ${h.status}.`)); }
    catch (e) { r.push(bad('backend', 'Reach the CORTEXA backend from here', `No answer: ${msg(e)}. This is the same failure a blocked request or a cross-origin rule would cause.`)); }
  } else r.push(info('backend', 'Reach the CORTEXA backend from here', 'This build has no backend address, so it runs in demo mode. Build with the backend settings to test this.'));
  return r;
}

export interface Report { generatedAt: string; app: string; userAgent: string; platform: PlatformInfo; results: CheckResult[]; manual: Record<string, string> }
export function buildReport(env: Pick<CheckEnv, 'platform' | 'userAgent' | 'now'>, results: CheckResult[], manual: Record<string, string>): Report {
  return { generatedAt: new Date(env.now()).toISOString(), app: 'CORTEXA Office device check', userAgent: env.userAgent, platform: env.platform, results, manual };
}
