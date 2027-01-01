/* ==========================================================================
   CORTEXA OFFICE — OFFLINE 50-SERIAL RECEIPT & DOCUMENT BLOCK ALLOCATOR
   --------------------------------------------------------------------------
   Pre-allocates sequential blocks of 50 collision-free serial numbers per
   device so bursars, cashiers, and registries can issue official receipts
   and certificates fully offline. On reconnect, each device syncs only its
   issued range back to the server (`offline_serial_blocks` migration draft).
   ========================================================================== */

export const OFFLINE_BLOCK_SIZE = 50;
const STORE_KEY = 'cortexa.offline.serials.v1';
const DEVICE_KEY = 'cortexa.offline.deviceId.v1';
export const OFFLINE_SERIALS_EVENT = 'cortexa:offline-serials-change';

export interface IssuedSerialEntry {
  serial: string;
  seq: number;
  docKind: string;
  recipient: string;
  issuedAt: string;
  deviceId: string;
}

export interface SerialBlock {
  id: string;
  orgId: string;
  prefix: string;
  year: number;
  deviceId: string;
  startSeq: number;
  endSeq: number;
  nextSeq: number;
  allocatedAt: string;
  issued: IssuedSerialEntry[];
}

interface SerialStore {
  blocks: SerialBlock[];
  /** Highest allocated sequence per `${orgId}:${prefix}:${year}` to guarantee zero collisions locally */
  highWater: Record<string, number>;
}

function broadcast() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_SERIALS_EVENT));
  }
}

export function getOfflineDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    const id = `DEV-${rand}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'DEV-LOCAL';
  }
}

function loadStore(): SerialStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { blocks: [], highWater: {} };
    const parsed = JSON.parse(raw) as SerialStore;
    return {
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
      highWater: parsed.highWater && typeof parsed.highWater === 'object' ? parsed.highWater : {},
    };
  } catch {
    return { blocks: [], highWater: {} };
  }
}

function saveStore(st: SerialStore) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(st));
  } catch {
    /* storage unavailable */
  }
  broadcast();
}

export function formatSerial(prefix: string, year: number, deviceId: string, seq: number): string {
  const cleanPrefix = (prefix || 'RCP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'RCP';
  const devTag = deviceId.replace(/^DEV-/, '').slice(0, 4).toUpperCase() || 'LOC';
  return `${cleanPrefix}/${year}/${devTag}-${String(seq).padStart(4, '0')}`;
}

export function listSerialBlocks(orgId: string, prefix?: string): SerialBlock[] {
  const st = loadStore();
  return st.blocks
    .filter((b) => b.orgId === orgId && (!prefix || b.prefix === prefix.toUpperCase()))
    .sort((a, b) => b.allocatedAt.localeCompare(a.allocatedAt));
}

export function getActiveSerialBlock(orgId: string, prefix = 'RCP', year = new Date().getFullYear()): SerialBlock | null {
  const clean = prefix.toUpperCase();
  const blocks = loadStore().blocks.filter(
    (b) => b.orgId === orgId && b.prefix === clean && b.year === year && b.nextSeq <= b.endSeq,
  );
  return blocks.sort((a, b) => a.startSeq - b.startSeq)[0] ?? null;
}

export function remainingInBlock(b: SerialBlock | null): number {
  if (!b) return 0;
  return Math.max(0, b.endSeq - b.nextSeq + 1);
}

/** Allocates a fresh block of 50 sequential, collision-free serial numbers for this device. */
export function allocateSerialBlock(orgId: string, prefix = 'RCP', year = new Date().getFullYear()): SerialBlock {
  const st = loadStore();
  const cleanPrefix = (prefix || 'RCP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'RCP';
  const hwKey = `${orgId}:${cleanPrefix}:${year}`;
  const startSeq = (st.highWater[hwKey] ?? 0) + 1;
  const endSeq = startSeq + OFFLINE_BLOCK_SIZE - 1;
  const deviceId = getOfflineDeviceId();

  const block: SerialBlock = {
    id: `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    orgId,
    prefix: cleanPrefix,
    year,
    deviceId,
    startSeq,
    endSeq,
    nextSeq: startSeq,
    allocatedAt: new Date().toISOString(),
    issued: [],
  };

  st.highWater[hwKey] = endSeq;
  st.blocks.unshift(block);
  saveStore(st);
  return block;
}

/** Claims the next unused serial from an active offline block (allocates a block automatically if needed). */
export function claimNextOfflineSerial(input: {
  orgId: string;
  prefix?: string;
  docKind: string;
  recipient?: string;
  year?: number;
}): { serial: string; remaining: number; block: SerialBlock } {
  const prefix = (input.prefix || 'RCP').toUpperCase();
  const year = input.year ?? new Date().getFullYear();
  let st = loadStore();
  let block = st.blocks.find(
    (b) => b.orgId === input.orgId && b.prefix === prefix && b.year === year && b.nextSeq <= b.endSeq,
  );
  if (!block) {
    allocateSerialBlock(input.orgId, prefix, year);
    st = loadStore();
    block = st.blocks.find(
      (b) => b.orgId === input.orgId && b.prefix === prefix && b.year === year && b.nextSeq <= b.endSeq,
    )!;
  }

  const seq = block.nextSeq;
  const serial = formatSerial(block.prefix, block.year, block.deviceId, seq);
  block.nextSeq += 1;
  block.issued.unshift({
    serial,
    seq,
    docKind: input.docKind,
    recipient: (input.recipient || 'Counterparty').slice(0, 120),
    issuedAt: new Date().toISOString(),
    deviceId: block.deviceId,
  });
  saveStore(st);

  return {
    serial,
    remaining: remainingInBlock(block),
    block,
  };
}
