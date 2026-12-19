import test from 'node:test';
import assert from 'node:assert/strict';
import { detectShell, detectOs, engineLabel, describePlatform, shouldRegisterServiceWorker } from '../../src/platform/detect.ts';
import { runChecks, pattern, fnv1a, DURABILITY_BYTES, buildReport, type CheckEnv, type KV } from '../../src/platform/check.ts';

const UA = {
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36; wv)',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
};

test('shell detection', () => {
  assert.equal(detectShell(undefined), 'web');
  assert.equal(detectShell({}), 'web');
  assert.equal(detectShell({ __TAURI_INTERNALS__: {} }), 'tauri');
  assert.equal(detectShell({ Capacitor: { isNativePlatform: () => true } }), 'capacitor');
  assert.equal(detectShell({ Capacitor: { isNativePlatform: () => false } }), 'web', 'the Capacitor web fallback is not a native shell');
  assert.equal(detectShell({ Capacitor: { isNativePlatform: () => { throw new Error('x'); } } }), 'web');
});

test('operating system detection', () => {
  assert.equal(detectOs(UA.win, 'Win32'), 'windows');
  assert.equal(detectOs(UA.android), 'android');
  assert.equal(detectOs(UA.iphone), 'ios');
  assert.equal(detectOs(UA.ipad, 'MacIntel', 5), 'ios', 'iPadOS poses as a Mac with a touch screen');
  assert.equal(detectOs(UA.mac, 'MacIntel', 0), 'macos');
  assert.equal(detectOs(UA.linux), 'linux');
  assert.equal(detectOs(''), 'unknown');
});

test('engine label and service worker policy', () => {
  assert.match(engineLabel(UA.win), /Edge 131/);
  assert.match(engineLabel(UA.android), /Android System WebView/);
  assert.match(engineLabel(UA.iphone), /WKWebView/);
  const web = describePlatform({}, { userAgent: UA.win, platform: 'Win32' });
  const tauri = describePlatform({ __TAURI_INTERNALS__: 1 }, { userAgent: UA.win, platform: 'Win32' });
  const cap = describePlatform({ Capacitor: { isNativePlatform: () => true } }, { userAgent: UA.android });
  assert.equal(shouldRegisterServiceWorker(web), true);
  assert.equal(shouldRegisterServiceWorker(tauri), false);
  assert.equal(shouldRegisterServiceWorker(cap), false);
  assert.equal(tauri.isNative && cap.isNative && !web.isNative, true);
});

const memKv = (store = new Map<string, Uint8Array>()): KV & { store: Map<string, Uint8Array> } => ({
  store,
  async put(k, v) { store.set(k, v); }, async get(k) { return store.get(k); }, async keys() { return [...store.keys()]; }, async remove(k) { store.delete(k); },
});
const memLocal = (m = new Map<string, string>()) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } });
const baseEnv = (kv: KV | null, t = 1_800_000_000_000, local: ReturnType<typeof memLocal> | null = memLocal()): CheckEnv => ({
  platform: describePlatform({ __TAURI_INTERNALS__: 1 }, { userAgent: UA.win, platform: 'Win32' }), userAgent: UA.win, online: true, kv,
  local,
  subtle: globalThis.crypto.subtle, hasServiceWorker: true, swControlled: false, hasNotification: false, hasPushManager: false,
  hasWebAuthn: false, hasGetUserMedia: false, now: () => t,
});
const byId = (r: Awaited<ReturnType<typeof runChecks>>, id: string) => r.find((x) => x.id === id)!;

test('pattern and checksum are reproducible', () => {
  assert.equal(fnv1a(pattern(7, 1000)), fnv1a(pattern(7, 1000)));
  assert.notEqual(fnv1a(pattern(7, 1000)), fnv1a(pattern(8, 1000)));
  assert.equal(pattern(1).length, DURABILITY_BYTES);
});

test('durability: first launch, then intact on the second launch', async () => {
  const kv = memKv(); const local = memLocal();
  const first = await runChecks(baseEnv(kv, 1_800_000_000_000, local));
  assert.equal(byId(first, 'idb').status, 'pass');
  assert.equal(byId(first, 'durability').status, 'info', 'first launch cannot pass yet');
  const second = await runChecks(baseEnv(kv, 1_800_000_600_000, local));
  assert.equal(byId(second, 'durability').status, 'pass');
  assert.match(byId(second, 'durability').detail, /10 minutes ago/);
});

test('durability: a missing or damaged record fails loudly', async () => {
  const kv = memKv();
  await runChecks(baseEnv(kv, 1_800_000_000_000));
  const key = [...kv.store.keys()].find((k) => k.startsWith('durability:'))!;
  const damaged = new Uint8Array(kv.store.get(key)!); damaged[1000] ^= 0xff; kv.store.set(key, damaged);
  assert.equal(byId(await runChecks(baseEnv(kv, 1_800_000_100_000)), 'durability').status, 'fail', 'a flipped byte is detected');
  // the database was emptied but the small settings store survived: this must fail, not look like a first launch
  const kv2 = memKv(); const local2 = memLocal();
  await runChecks(baseEnv(kv2, 1_800_000_000_000, local2));
  kv2.store.clear();
  assert.equal(byId(await runChecks(baseEnv(kv2, 1_800_000_100_000, local2)), 'durability').status, 'fail');
});

test('durability keeps only the newest five records', async () => {
  const kv = memKv();
  for (let i = 0; i < 8; i++) await runChecks(baseEnv(kv, 1_800_000_000_000 + i * 1000));
  assert.equal([...kv.store.keys()].filter((k) => k.startsWith('durability:')).length, 5);
});

test('unavailable capabilities are reported, never invented', async () => {
  const r = await runChecks({ ...baseEnv(null, undefined, null), subtle: undefined });
  assert.equal(byId(r, 'idb').status, 'unsupported');
  assert.equal(byId(r, 'ls').status, 'unsupported');
  assert.equal(byId(r, 'crypto').status, 'fail');
  assert.equal(byId(r, 'push').status, 'unsupported');
  assert.match(byId(r, 'push').detail, /10C/);
  assert.equal(byId(r, 'camera').status, 'unsupported');
  assert.equal(byId(r, 'backend').status, 'info');
});

test('backend reachability and failures', async () => {
  assert.equal(byId(await runChecks({ ...baseEnv(memKv()), reachBackend: async () => ({ ok: true, status: 200 }) }), 'backend').status, 'pass');
  assert.equal(byId(await runChecks({ ...baseEnv(memKv()), reachBackend: async () => ({ ok: false, status: 401 }) }), 'backend').status, 'fail');
  const blocked = byId(await runChecks({ ...baseEnv(memKv()), reachBackend: async () => { throw new Error('Failed to fetch'); } }), 'backend');
  assert.equal(blocked.status, 'fail'); assert.match(blocked.detail, /Failed to fetch/);
});

test('report carries results and manual answers', async () => {
  const env = baseEnv(memKv());
  const rep = buildReport(env, await runChecks(env), { download: 'saved' });
  assert.equal(rep.manual.download, 'saved');
  assert.ok(rep.results.length >= 8);
  assert.equal(JSON.parse(JSON.stringify(rep)).platform.shell, 'tauri');
});
