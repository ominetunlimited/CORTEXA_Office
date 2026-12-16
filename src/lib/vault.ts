/* Stage 9B: the on-device vault.
   Holds offline copies of documents (and, later, the workspace snapshot) for one signed-in person.
   - Everything readable is sealed with AES-GCM: the document's title, number and file bytes. Only the ids, the owner,
     the size and the expiry time sit in the clear, so that expired items can be removed without opening them.
   - The key is generated on the device and stored non-extractable. This keeps content out of casual reach (a copied
     profile folder, another user of the browser). It does not defend against script running inside the app and it is
     not a substitute for disk encryption on the device.
   - Copies expire. After the organisation's expiry period an item is removed, whether or not the device is online.
   - Nothing is cached unless the person asked for it and the organisation's policy allowed it (checked by the server). */

export interface VaultMeta {
  docId: string; versionId: string; title: string; fileNumber: string; fileName: string; mime: string; security: string;
  versionLabel: string; sizeBytes: number; sha256: string; rowVersion: number; savedAt: number; expiresAt: number;
}
interface Row { id: string; userId: string; orgId: string; expiresAt: number; size: number; ivM: ArrayBuffer; meta: ArrayBuffer; ivB: ArrayBuffer; blob: ArrayBuffer }

const DB_NAME = 'cortexa-vault';
let dbp: Promise<IDBDatabase | null> | null = null;
const keys = new Map<string, CryptoKey>();
let available = true;
export const vaultAvailable = () => available;

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) { available = false; resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' }).createIndex('user', 'userId');
        if (!d.objectStoreNames.contains('keys')) d.createObjectStore('keys', { keyPath: 'userId' });
        if (!d.objectStoreNames.contains('snaps')) d.createObjectStore('snaps', { keyPath: 'userId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { available = false; resolve(null); };
      req.onblocked = () => { available = false; resolve(null); };
    } catch { available = false; resolve(null); }
  });
  return dbp;
}
const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function st(name: 'docs' | 'keys' | 'snaps', mode: IDBTransactionMode) { const d = await open(); return d ? d.transaction(name, mode).objectStore(name) : null; }

async function keyFor(userId: string): Promise<CryptoKey | null> {
  const hit = keys.get(userId); if (hit) return hit;
  const ks = await st('keys', 'readonly'); if (!ks) return null;
  const got = (await wrap(ks.get(userId))) as { key: CryptoKey } | undefined;
  if (got?.key) { keys.set(userId, got.key); return got.key; }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const w = await st('keys', 'readwrite'); if (!w) return null;
  await wrap(w.put({ userId, key })); keys.set(userId, key); return key;
}

const rowId = (orgId: string, docId: string) => `${orgId}:${docId}`;

export async function vaultSave(userId: string, orgId: string, meta: VaultMeta, bytes: ArrayBuffer): Promise<boolean> {
  try {
    const key = await keyFor(userId); const s = await st('docs', 'readwrite'); if (!key || !s) return false;
    const ivM = crypto.getRandomValues(new Uint8Array(12)); const ivB = crypto.getRandomValues(new Uint8Array(12));
    const m = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivM }, key, new TextEncoder().encode(JSON.stringify(meta)));
    const b = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivB }, key, bytes);
    const row: Row = { id: rowId(orgId, meta.docId), userId, orgId, expiresAt: meta.expiresAt, size: bytes.byteLength, ivM: ivM.buffer as ArrayBuffer, meta: m, ivB: ivB.buffer as ArrayBuffer, blob: b };
    await wrap(s.put(row)); return true;
  } catch { return false; }
}

async function openMeta(row: Row): Promise<VaultMeta | null> {
  try {
    const key = await keyFor(row.userId); if (!key) return null;
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.ivM) }, key, row.meta))) as VaultMeta;
  } catch { return null; }
}

/** Removes anything past its expiry, then lists what remains for this person and organisation. */
export async function vaultList(userId: string, orgId: string): Promise<VaultMeta[]> {
  try {
    const s = await st('docs', 'readwrite'); if (!s) return [];
    const rows = (await wrap(s.index('user').getAll(userId))) as Row[];
    const out: VaultMeta[] = [];
    for (const r of rows) {
      if (r.expiresAt <= Date.now()) { await wrap((await st('docs', 'readwrite'))!.delete(r.id)); continue; }
      if (r.orgId !== orgId) continue;
      const m = await openMeta(r); if (m) out.push(m);
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  } catch { return []; }
}

export async function vaultTotalBytes(userId: string, orgId: string): Promise<number> {
  try {
    const s = await st('docs', 'readonly'); if (!s) return 0;
    return ((await wrap(s.index('user').getAll(userId))) as Row[]).filter((r) => r.orgId === orgId && r.expiresAt > Date.now()).reduce((n, r) => n + r.size, 0);
  } catch { return 0; }
}

export async function vaultOpen(userId: string, orgId: string, docId: string): Promise<{ meta: VaultMeta; bytes: ArrayBuffer } | null> {
  try {
    const s = await st('docs', 'readonly'); if (!s) return null;
    const row = (await wrap(s.get(rowId(orgId, docId)))) as Row | undefined;
    if (!row || row.userId !== userId || row.expiresAt <= Date.now()) return null;
    const key = await keyFor(userId); const meta = await openMeta(row); if (!key || !meta) return null;
    return { meta, bytes: await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.ivB) }, key, row.blob) };
  } catch { return null; }
}

export async function vaultRemove(orgId: string, docId: string): Promise<void> {
  try { const s = await st('docs', 'readwrite'); if (s) await wrap(s.delete(rowId(orgId, docId))); } catch { /* nothing to remove */ }
}

/** Wipes everything for a person (explicit sign-out, revoked device) or for one organisation (policy switched off, removed from it). */
export async function vaultWipe(userId: string, orgId?: string): Promise<void> {
  try {
    const s = await st('docs', 'readwrite'); if (!s) return;
    const rows = (await wrap(s.index('user').getAll(userId))) as Row[];
    for (const r of rows) if (!orgId || r.orgId === orgId) await wrap((await st('docs', 'readwrite'))!.delete(r.id));
    const sn = await st('snaps', 'readwrite');
    if (sn) { const cur = (await wrap(sn.get(userId))) as { orgId?: string } | undefined; if (cur && (!orgId || cur.orgId === orgId)) await wrap((await st('snaps', 'readwrite'))!.delete(userId)); }
    if (!orgId) { const k = await st('keys', 'readwrite'); if (k) await wrap(k.delete(userId)); keys.delete(userId); }
  } catch { /* best effort */ }
}


/* ── workspace snapshot, for opening the app without a connection ───────────────────────────
   One sealed snapshot per person: the last organisation they worked in, with their tasks, notes and the other lists the
   caller chooses to include. It is replaced each time fresh data arrives and expires like any other offline copy. */
export interface Snapshot { orgId: string; savedAt: number; expiresAt: number; data: unknown }

export async function snapSave(userId: string, orgId: string, data: unknown, expiresAt: number): Promise<boolean> {
  try {
    const key = await keyFor(userId); const s = await st('snaps', 'readwrite'); if (!key || !s) return false;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ orgId, savedAt: Date.now(), expiresAt, data })));
    await wrap(s.put({ userId, orgId, expiresAt, iv: iv.buffer, data: enc }));
    return true;
  } catch { return false; }
}

export async function snapLoad(userId: string): Promise<Snapshot | null> {
  try {
    const s = await st('snaps', 'readonly'); if (!s) return null;
    const row = (await wrap(s.get(userId))) as { expiresAt: number; iv: ArrayBuffer; data: ArrayBuffer } | undefined;
    if (!row) return null;
    if (row.expiresAt <= Date.now()) { const w = await st('snaps', 'readwrite'); if (w) await wrap(w.delete(userId)); return null; }
    const key = await keyFor(userId); if (!key) return null;
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.iv) }, key, row.data))) as Snapshot;
  } catch { return null; }
}
