/* Stage 9A: the on-device outbox.
   Every change to a task, task comment or note is written here first, then sent to the server through `sync_apply`.
   - Durable: kept in IndexedDB so it survives closing the tab or restarting the device.
   - Encrypted: the content of each change is sealed with AES-GCM. The key is generated on the device, belongs to one user,
     and is stored as a non-extractable key. That keeps the content out of casual reach (a copied profile folder, another
     user of the same browser). It does not defend against script running inside this app, and it is not a substitute for
     the device's own disk encryption. The outbox is wiped when the person signs out.
   - Honest: nothing here ever says "synchronised". A change leaves the outbox only when the server has confirmed it. */

export type OpKind = 'task.create' | 'task.update' | 'task.comment' | 'note.save' | 'note.flags' | 'note.delete';
export type OpState = 'pending' | 'failed' | 'conflict' | 'rejected';

export interface Op {
  id: string;                       // operation id, also the server's idempotency key
  userId: string;
  orgId: string;
  kind: OpKind;
  args: Record<string, unknown>;    // exactly what sync_apply receives
  label: string;                    // plain words for the person ("Create task: Collect the forms")
  clientAt: string;                 // when the person made the change
  state: OpState;
  tries: number;
  error?: string;
  current?: Record<string, unknown>; // the server's copy, when there is a conflict
  localId?: string;                 // for creates: the temporary id shown until the server assigns one
  chain?: boolean;                  // made on top of another waiting change to the same record: use the version that change produces
  seq: number;
}

export type ApplyOutcome =
  | { kind: 'applied'; result?: Record<string, unknown> }
  | { kind: 'conflict'; error?: string; current?: Record<string, unknown> }
  | { kind: 'rejected'; error: string }
  | { kind: 'network' }
  | { kind: 'auth' }
  | { kind: 'transient'; error: string };

export const MAX_TRIES = 5;
export const localIdFor = (opId: string) => `local-${opId}`;
export const isLocalId = (v: unknown): v is string => typeof v === 'string' && v.startsWith('local-');

/* ── storage ─────────────────────────────────────────────────────────── */

interface Row { id: string; userId: string; orgId: string; seq: number; iv: ArrayBuffer; data: ArrayBuffer }

const DB_NAME = 'cortexa-outbox';
let dbp: Promise<IDBDatabase | null> | null = null;
const mem = new Map<string, Op>();           // used only when IndexedDB or WebCrypto is unavailable
const memMap = new Map<string, string>();
const memKeys = new Map<string, CryptoKey>();
let durableFlag = true;
let seqCounter = 0;

export const isDurable = () => durableFlag;

function openDb(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) { durableFlag = false; resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        d.createObjectStore('ops', { keyPath: 'id' }).createIndex('user', 'userId');
        d.createObjectStore('keys', { keyPath: 'userId' });
        d.createObjectStore('map', { keyPath: 'localId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { durableFlag = false; resolve(null); };
      req.onblocked = () => { durableFlag = false; resolve(null); };
    } catch { durableFlag = false; resolve(null); }
  });
  return dbp;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
async function store(name: 'ops' | 'keys' | 'map', mode: IDBTransactionMode): Promise<IDBObjectStore | null> {
  const d = await openDb();
  return d ? d.transaction(name, mode).objectStore(name) : null;
}

async function keyFor(userId: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const cached = memKeys.get(userId);
  if (cached) return cached;
  const ks = await store('keys', 'readonly');
  if (ks) {
    const got = (await wrap(ks.get(userId))) as { userId: string; key: CryptoKey } | undefined;
    if (got?.key) { memKeys.set(userId, got.key); return got.key; }
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const ws = await store('keys', 'readwrite');
  if (ws) await wrap(ws.put({ userId, key }));
  memKeys.set(userId, key);
  return key;
}

async function seal(op: Op): Promise<Row | null> {
  const key = await keyFor(op.userId);
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(op));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return { id: op.id, userId: op.userId, orgId: op.orgId, seq: op.seq, iv: iv.buffer as ArrayBuffer, data };
}
async function unseal(row: Row): Promise<Op | null> {
  try {
    const key = await keyFor(row.userId);
    if (!key) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.iv) }, key, row.data);
    return JSON.parse(new TextDecoder().decode(plain)) as Op;
  } catch { return null; }                    // a row we cannot open (key lost) is skipped, never guessed at
}

/* ── change notifications ────────────────────────────────────────────── */

const listeners = new Set<() => void>();
export const onOutboxChange = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const changed = () => listeners.forEach((l) => { try { l(); } catch { /* a listener must not break storage */ } });

/* ── operations ──────────────────────────────────────────────────────── */

export async function loadOps(userId: string, orgId?: string): Promise<Op[]> {
  const out: Op[] = [];
  const s = await store('ops', 'readonly');
  if (!s) {
    for (const o of mem.values()) if (o.userId === userId && (!orgId || o.orgId === orgId)) out.push(o);
  } else {
    const rows = (await wrap(s.index('user').getAll(userId))) as Row[];
    for (const r of rows) {
      if (orgId && r.orgId !== orgId) continue;
      const op = await unseal(r);
      if (op) out.push(op);
    }
  }
  return out.sort((a, b) => a.seq - b.seq);
}

export async function putOp(op: Op): Promise<void> {
  const row = await seal(op);
  const s = row ? await store('ops', 'readwrite') : null;
  if (row && s) await wrap(s.put(row)); else { durableFlag = false; mem.set(op.id, op); }
  changed();
}

export async function addOp(input: Omit<Op, 'id' | 'state' | 'tries' | 'clientAt' | 'seq'> & { id?: string }): Promise<Op> {
  const id = input.id ?? crypto.randomUUID();
  const op: Op = { ...input, id, state: 'pending', tries: 0, clientAt: new Date().toISOString(), seq: Date.now() * 1000 + (seqCounter++ % 1000) };
  if (op.kind === 'task.create' || (op.kind === 'note.save' && !op.args.id)) op.localId = localIdFor(id);
  await putOp(op);
  return op;
}

export async function removeOp(id: string): Promise<void> {
  mem.delete(id);
  const s = await store('ops', 'readwrite');
  if (s) await wrap(s.delete(id));
  changed();
}

export async function wipeUser(userId: string): Promise<void> {
  for (const [k, o] of mem) if (o.userId === userId) mem.delete(k);
  memKeys.delete(userId);
  const d = await openDb();
  if (!d) return;
  const tx = d.transaction(['ops', 'keys'], 'readwrite');
  const ops = tx.objectStore('ops');
  const rows = (await wrap(ops.index('user').getAllKeys(userId))) as string[];
  for (const k of rows) ops.delete(k);
  tx.objectStore('keys').delete(userId);
  await new Promise<void>((res) => { tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res(); });
  changed();
}

async function getMapped(localId: string): Promise<string | undefined> {
  if (memMap.has(localId)) return memMap.get(localId);
  const s = await store('map', 'readonly');
  const r = s ? ((await wrap(s.get(localId))) as { serverId: string } | undefined) : undefined;
  return r?.serverId;
}
/** The server's id for something created on this device, once the server has confirmed it. */
export const serverIdFor = (localId: string) => getMapped(localId);
async function putMapped(localId: string, serverId: string): Promise<void> {
  memMap.set(localId, serverId);
  const s = await store('map', 'readwrite');
  if (s) await wrap(s.put({ localId, serverId }));
}

/** Replace any temporary id the device made up with the real id the server returned for it. */
async function resolveLocalIds(args: Record<string, unknown>): Promise<{ args: Record<string, unknown>; missing: boolean }> {
  const out: Record<string, unknown> = { ...args };
  let missing = false;
  for (const k of ['task', 'id']) {
    const v = out[k];
    if (isLocalId(v)) {
      const real = await getMapped(v);
      if (real) out[k] = real; else missing = true;
    }
  }
  return { args: out, missing };
}

/* ── the flush ───────────────────────────────────────────────────────── */

export interface FlushReport { applied: number; waiting: number; failed: number; conflicts: number; rejected: number; stopped?: 'network' | 'auth' | 'transient' }

let flushing: Promise<FlushReport> | null = null;

/** Send waiting changes to the server in the order they were made. Safe to call at any time and from several tabs:
 *  the server recognises an operation id it has already seen and returns the first answer. */
export function flush(userId: string, orgId: string, apply: (op: Op) => Promise<ApplyOutcome>, opts: { retryFailed?: boolean } = {}): Promise<FlushReport> {
  if (flushing) return flushing;
  const run = async (): Promise<FlushReport> => {
    const rep: FlushReport = { applied: 0, waiting: 0, failed: 0, conflicts: 0, rejected: 0 };
    const ops = await loadOps(userId, orgId);
    const dead = new Set<string>();           // creates that did not succeed: anything built on them cannot succeed either
    for (const op of ops) {
      if (op.state === 'conflict' || op.state === 'rejected') { if (op.localId) dead.add(op.localId); continue; }
      if (op.state === 'failed' && !opts.retryFailed) { if (op.localId) dead.add(op.localId); continue; }
      if (rep.stopped) { rep.waiting++; continue; }
      const { args, missing } = await resolveLocalIds(op.args);
      if (missing) {
        const dependsOn = [op.args.task, op.args.id].find((v) => isLocalId(v)) as string | undefined;
        if (dependsOn && dead.has(dependsOn)) {
          await putOp({ ...op, state: 'rejected', error: 'This depended on a change that could not be saved, so it was not applied.' });
          rep.rejected++;
        } else rep.waiting++;
        continue;
      }
      const target = String(args.task ?? args.id ?? '');
      if (op.chain && target) {
        const known = await getMapped(`ver:${target}`);
        if (known) { if (op.kind === 'task.update') args.expected = Number(known); else if (op.kind === 'note.save') args.base = known; }
      }
      const out = await apply({ ...op, args });
      if (out.kind === 'applied') {
        if (op.localId && out.result && typeof out.result.id === 'string') await putMapped(op.localId, out.result.id);
        const res = out.result ?? {};
        const subject = typeof res.id === 'string' ? res.id : target;
        if (subject) {
          if (res.row_version !== undefined) await putMapped(`ver:${subject}`, String(res.row_version));
          else if (typeof res.updated_at === 'string') await putMapped(`ver:${subject}`, res.updated_at);
        }
        await removeOp(op.id);
        rep.applied++;
      } else if (out.kind === 'conflict') {
        await putOp({ ...op, state: 'conflict', error: out.error, current: out.current });
        rep.conflicts++; if (op.localId) dead.add(op.localId);
      } else if (out.kind === 'rejected') {
        await putOp({ ...op, state: 'rejected', error: out.error });
        rep.rejected++; if (op.localId) dead.add(op.localId);
      } else if (out.kind === 'network' || out.kind === 'auth') {
        rep.stopped = out.kind; rep.waiting++;
      } else {
        const tries = op.tries + 1;
        await putOp({ ...op, tries, error: out.error, state: tries >= MAX_TRIES ? 'failed' : 'pending' });
        if (tries >= MAX_TRIES) { rep.failed++; if (op.localId) dead.add(op.localId); } else rep.waiting++;
        rep.stopped = 'transient';
      }
    }
    return rep;
  };
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  flushing = (async () => {
    try {
      if (locks) {
        const r = await locks.request('cortexa-outbox-flush', { ifAvailable: true }, async (lock) => (lock ? run() : null));
        return r ?? { applied: 0, waiting: 0, failed: 0, conflicts: 0, rejected: 0 };
      }
      return await run();
    } finally { flushing = null; }
  })();
  return flushing;
}

/* ── decisions about a change that needs one ─────────────────────────── */

/** True when a change to this record is already waiting, so a new one must build on it instead of on the screen's copy. */
export const hasWaiting = (ops: Op[], target: string) => ops.some((o) => (o.state === 'pending' || o.state === 'failed') && (o.args.task === target || o.args.id === target || o.localId === target));

/** Keep the person's version: queue it again on top of the server's current copy, under a fresh operation id. */
export async function keepMine(op: Op): Promise<void> {
  const cur = op.current ?? {};
  const args = { ...op.args };
  if (op.kind === 'task.update') args.expected = Number(cur.row_version ?? 0);
  else if (op.kind === 'note.save') args.base = typeof cur.updated_at === 'string' ? cur.updated_at : undefined;
  await removeOp(op.id);
  await addOp({ userId: op.userId, orgId: op.orgId, kind: op.kind, args, label: op.label });
}

/** Keep the server's version: the person's change is dropped. */
export const keepTheirs = (op: Op) => removeOp(op.id);
export const dismissOp = (op: Op) => removeOp(op.id);

/** Try a change that ran out of retries once more. */
export async function requeue(op: Op): Promise<void> { await putOp({ ...op, state: 'pending', tries: 0, error: undefined }); }
