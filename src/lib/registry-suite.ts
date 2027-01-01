/* ==========================================================================
   CORTEXA OFFICE — TRADITIONAL REGISTRY & FILING SUITE
   --------------------------------------------------------------------------
   Local-first state backing:
     - Colour-coded Folders, Sub-Files & Volumes (Vol. I / II / Part File)
     - Physical Storage Locator (Room / Cabinet / Drawer / Box)
     - Sequential Folio Index inside every jacket (Folio 01, 02, 03...)
     - File Movement / Transit Book (explicit send -> acknowledge handover)
     - Cross-Reference ("See File") Links across folders & finance/matters
     - Outgoing Mail Dispatch Book with recipient signature proof
     - Public Verification Registry (/verify/:code) with integrity fingerprint
     - Legal Hold freeze switches & Dual-Signed Disposal Certificates
     - One-Click Officer Handover / Relief Packs
   ========================================================================== */

export const REGISTRY_EVENT = 'cortexa:registry-change';
const KEY = 'cortexa.registry.v1';

export type JacketColorKey = 'buff' | 'green' | 'blue' | 'red' | 'yellow' | 'slate';

export const JACKET_COLORS: Record<JacketColorKey, {
  label: string;
  usage: string;
  swatch: string;
  softBg: string;
  border: string;
  text: string;
}> = {
  buff: {
    label: 'Manila / Buff',
    usage: 'Policy, Admin & General',
    swatch: '#c8a96e',
    softBg: 'bg-brass-50/70 dark:bg-brass-50/40',
    border: 'border-brass-300/60',
    text: 'text-brass-700',
  },
  green: {
    label: 'Green',
    usage: 'Finance, Budgets & Vouchers',
    swatch: '#1f8a65',
    softBg: 'bg-moss-50/80 dark:bg-moss-50/40',
    border: 'border-moss-600/35',
    text: 'text-moss-700',
  },
  blue: {
    label: 'Blue',
    usage: 'Personnel, HR & Staff Files',
    swatch: '#0b8cd0',
    softBg: 'bg-pine-50/80 dark:bg-pine-50/40',
    border: 'border-pine-500/35',
    text: 'text-pine-700',
  },
  red: {
    label: 'Red',
    usage: 'Confidential / Secret',
    swatch: '#bc3d35',
    softBg: 'bg-clay-50/80 dark:bg-clay-50/40',
    border: 'border-clay-500/40',
    text: 'text-clay-700',
  },
  yellow: {
    label: 'Yellow',
    usage: 'Float / Temporary / Pending',
    swatch: '#d19a2a',
    softBg: 'bg-brass-100/55 dark:bg-brass-100/30',
    border: 'border-brass-400/50',
    text: 'text-brass-700',
  },
  slate: {
    label: 'Slate',
    usage: 'Legal, Litigation & Archive',
    swatch: '#57539e',
    softBg: 'bg-steel-50/80 dark:bg-steel-50/40',
    border: 'border-steel-500/35',
    text: 'text-steel-700',
  },
};

export interface FolioEntry {
  id: string;
  folioNo: number; // 1, 2, 3...
  direction: 'IN' | 'OUT' | 'MINUTE' | 'ATTACHMENT' | 'VOUCHER';
  title: string;
  ref?: string;
  date: string;
  filedByName: string;
  linkedType?: 'correspondence' | 'document' | 'matter' | 'finance';
  linkedId?: string;
  redacted?: boolean;
  redactionNote?: string;
}

export interface TransitEntry {
  id: string;
  folderId: string;
  folderCode: string;
  folderTitle: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  purpose: string;
  sentAt: string;
  acknowledgedAt?: string;
  status: 'in_transit' | 'received';
}

export interface RegistryFolder {
  id: string;
  orgId: string;
  parentId?: string;
  fileCode: string; // e.g. ADM/POL/014
  volume: string; // e.g. Vol. I, Vol. II, Part File
  title: string;
  color: JacketColorKey;
  departmentName: string;
  security: 'Internal' | 'Restricted' | 'Confidential' | 'Highly Confidential';
  location: {
    room: string;
    cabinet: string;
    drawer: string;
    box: string;
  };
  retentionYears: number;
  openedAt: string;
  closedAt?: string;
  legalHold: boolean;
  legalHoldReason?: string;
  holderUserId: string;
  holderName: string;
  heldSince: string;
  folios: FolioEntry[];
  crossRefs: { targetFolderId: string; note: string }[];
}

export interface DispatchEntry {
  id: string;
  orgId: string;
  serial: string; // DSP-2026-001
  ref: string;
  subject: string;
  recipientOrg: string;
  recipientName: string;
  channel: 'Courier' | 'Official Bearer' | 'Registered Post' | 'Email / Electronic';
  dispatchedByName: string;
  dispatchedAt: string;
  deliveredAt?: string;
  signatureDataUrl?: string;
  receivedByName?: string;
  status: 'Prepared' | 'Dispatched' | 'Delivered';
}

export interface VerificationRecord {
  code: string; // CTX-VRF-2026-XXXX
  orgId: string;
  orgName: string;
  title: string;
  ref: string;
  docType: string;
  signatoryName: string;
  signatoryTitle: string;
  issuedAt: string;
  digest: string;
  status: 'valid' | 'revoked';
  revokedReason?: string;
}

export interface DisposalCertificate {
  id: string;
  orgId: string;
  recordKind: string;
  recordId: string;
  recordRef: string;
  recordTitle: string;
  retentionBasis: string;
  reason: string;
  requestedById: string;
  requestedByName: string;
  coSignedById?: string;
  coSignedByName?: string;
  status: 'pending' | 'certified' | 'rejected';
  requestedAt: string;
  certifiedAt?: string;
}

export interface HandoverPack {
  id: string;
  orgId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  note: string;
  foldersTransferred: number;
  kivTransferred: number;
  at: string;
}

export interface RegistryState {
  folders: RegistryFolder[];
  transit: TransitEntry[];
  dispatches: DispatchEntry[];
  verifications: VerificationRecord[];
  legalHolds: Record<string, { reason: string; byName: string; at: string }>; // keyed by `${kind}:${id}`
  disposals: DisposalCertificate[];
  handovers: HandoverPack[];
}

export function deterministicDigest(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return `${hex(h1)}${hex(h2)}${hex(h1 ^ h2)}${hex(h1 + h2)}`.slice(0, 24);
}

function defaultState(): RegistryState {
  const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
  return {
    folders: [
      {
        id: 'fld_adm_014',
        orgId: 'org_demo',
        fileCode: 'ADM/POL/014',
        volume: 'Vol. I',
        title: 'Governance Policies & Circulars',
        color: 'buff',
        departmentName: 'Administration',
        security: 'Internal',
        location: { room: 'Registry Rm 104', cabinet: 'Cab A', drawer: 'Drw 2', box: 'Box 07' },
        retentionYears: 10,
        openedAt: daysAgo(180),
        legalHold: false,
        holderUserId: 'u_2',
        holderName: 'Chidi Nwosu',
        heldSince: daysAgo(4),
        folios: [
          { id: 'fol_1', folioNo: 1, direction: 'IN', title: 'Board Directive on Digital Filing Standards', ref: 'BD/DIR/2026/02', date: daysAgo(120), filedByName: 'Adaeze Okonkwo' },
          { id: 'fol_2', folioNo: 2, direction: 'MINUTE', title: 'DG Minute — Rollout schedule across directorates', date: daysAgo(116), filedByName: 'Adaeze Okonkwo' },
          { id: 'fol_3', folioNo: 3, direction: 'OUT', title: 'All-Staff Circular on File Jacket Handling', ref: 'CIR/2026/019', date: daysAgo(110), filedByName: 'Chidi Nwosu' },
        ],
        crossRefs: [{ targetFolderId: 'fld_fin_008', note: 'See budget approval for scanner procurement' }],
      },
      {
        id: 'fld_fin_008',
        orgId: 'org_demo',
        fileCode: 'FIN/BDG/008',
        volume: 'Vol. II',
        title: 'FY 2026 Capital & Operational Vouchers',
        color: 'green',
        departmentName: 'Finance',
        security: 'Confidential',
        location: { room: 'Finance Vault 201', cabinet: 'Safe B', drawer: 'Drw 1', box: 'Box 03' },
        retentionYears: 7,
        openedAt: daysAgo(95),
        legalHold: true,
        legalHoldReason: 'External audit review — retain intact until FY26 audit sign-off.',
        holderUserId: 'u_1',
        holderName: 'Adaeze Okonkwo',
        heldSince: daysAgo(2),
        folios: [
          { id: 'fol_4', folioNo: 1, direction: 'VOUCHER', title: 'PV-2026-041 Registry Scanning Hardware', ref: 'PV/2026/041', date: daysAgo(70), filedByName: 'Adaeze Okonkwo' },
          { id: 'fol_5', folioNo: 2, direction: 'ATTACHMENT', title: 'Vendor Tax Clearance & Proforma Invoice', ref: 'INV-MS-882', date: daysAgo(68), filedByName: 'Adaeze Okonkwo', redacted: true, redactionNote: 'Bank account number masked for external copy.' },
        ],
        crossRefs: [{ targetFolderId: 'fld_adm_014', note: 'Policy authorisation for registry upgrade' }],
      },
      {
        id: 'fld_hr_022',
        orgId: 'org_demo',
        fileCode: 'HR/PER/022',
        volume: 'Part File',
        title: 'Appointments & Staff Handover Dossiers',
        color: 'blue',
        departmentName: 'Human Resources',
        security: 'Restricted',
        location: { room: 'HR Suite 109', cabinet: 'Cab C', drawer: 'Drw 4', box: 'Box 12' },
        retentionYears: 25,
        openedAt: daysAgo(240),
        legalHold: false,
        holderUserId: 'u_4',
        holderName: 'Tunde Bello',
        heldSince: daysAgo(6),
        folios: [
          { id: 'fol_6', folioNo: 1, direction: 'IN', title: 'Confirmation Letters Batch Q2 2026', ref: 'HR/CNF/026', date: daysAgo(45), filedByName: 'Tunde Bello' },
        ],
        crossRefs: [],
      },
      {
        id: 'fld_sec_003',
        orgId: 'org_demo',
        fileCode: 'SEC/EXC/003',
        volume: 'Vol. I',
        title: 'Executive Board Confidential Resolutions',
        color: 'red',
        departmentName: 'Executive Office',
        security: 'Highly Confidential',
        location: { room: 'ED Vault 301', cabinet: 'Steel 1', drawer: 'Drw 1', box: 'Sealed 01' },
        retentionYears: 30,
        openedAt: daysAgo(60),
        legalHold: false,
        holderUserId: 'u_3',
        holderName: 'Ngozi Eze',
        heldSince: daysAgo(1),
        folios: [
          { id: 'fol_7', folioNo: 1, direction: 'MINUTE', title: 'Resolution 14/2026 — Strategic Partnership Terms', ref: 'EX/RES/14', date: daysAgo(30), filedByName: 'Ngozi Eze', redacted: true, redactionNote: 'Commercial fee clauses masked for public summary.' },
        ],
        crossRefs: [],
      },
    ],
    transit: [
      {
        id: 'trn_seed_1',
        folderId: 'fld_fin_008',
        folderCode: 'FIN/BDG/008',
        folderTitle: 'FY 2026 Capital & Operational Vouchers',
        fromUserId: 'u_2',
        fromUserName: 'Chidi Nwosu',
        toUserId: 'u_1',
        toUserName: 'Adaeze Okonkwo',
        purpose: 'Pre-payment audit verification & voucher filing',
        sentAt: daysAgo(2),
        status: 'in_transit',
      },
    ],
    dispatches: [
      {
        id: 'dsp_seed_1',
        orgId: 'org_demo',
        serial: 'DSP-2026-001',
        ref: 'ADM/OUT/2026/108',
        subject: 'Official Response — Inter-Agency Compliance Audit',
        recipientOrg: 'Office of the Auditor-General',
        recipientName: 'Records Desk Officer',
        channel: 'Official Bearer',
        dispatchedByName: 'Chidi Nwosu',
        dispatchedAt: daysAgo(3),
        deliveredAt: daysAgo(3),
        receivedByName: 'M. Ibrahim',
        status: 'Delivered',
      },
      {
        id: 'dsp_seed_2',
        orgId: 'org_demo',
        serial: 'DSP-2026-002',
        ref: 'FIN/OUT/2026/044',
        subject: 'Signed Vendor Contract Copy — Meridian Supplies',
        recipientOrg: 'Meridian Supplies Ltd',
        recipientName: 'Legal & Contracts Desk',
        channel: 'Courier',
        dispatchedByName: 'Adaeze Okonkwo',
        dispatchedAt: daysAgo(1),
        status: 'Dispatched',
      },
    ],
    verifications: [
      {
        code: 'CTX-VRF-2026-A84K',
        orgId: 'org_demo',
        orgName: 'Cortexa Demo Foundation',
        title: 'Official Letter of Institutional Accreditation',
        ref: 'EX/ACC/2026/019',
        docType: 'Official Correspondence',
        signatoryName: 'Adaeze Okonkwo',
        signatoryTitle: 'Organisation Administrator',
        issuedAt: daysAgo(7),
        digest: deterministicDigest('CTX-VRF-2026-A84K|EX/ACC/2026/019|Official Letter of Institutional Accreditation'),
        status: 'valid',
      },
    ],
    legalHolds: {
      'matter:m_1': { reason: 'Active procurement review — do not destroy.', byName: 'Adaeze Okonkwo', at: daysAgo(10) },
    },
    disposals: [],
    handovers: [],
  };
}

function broadcast() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(REGISTRY_EVENT));
}

export function loadRegistry(): RegistryState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      const def = defaultState();
      localStorage.setItem(KEY, JSON.stringify(def));
      return def;
    }
    const p = JSON.parse(raw) as Partial<RegistryState>;
    const def = defaultState();
    return {
      folders: Array.isArray(p.folders) ? p.folders : def.folders,
      transit: Array.isArray(p.transit) ? p.transit : def.transit,
      dispatches: Array.isArray(p.dispatches) ? p.dispatches : def.dispatches,
      verifications: Array.isArray(p.verifications) ? p.verifications : def.verifications,
      legalHolds: p.legalHolds && typeof p.legalHolds === 'object' ? p.legalHolds : def.legalHolds,
      disposals: Array.isArray(p.disposals) ? p.disposals : [],
      handovers: Array.isArray(p.handovers) ? p.handovers : [],
    };
  } catch {
    return defaultState();
  }
}

export function saveRegistry(next: RegistryState): void {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  broadcast();
}

export function createFolder(input: Omit<RegistryFolder, 'id' | 'openedAt' | 'folios' | 'crossRefs' | 'heldSince'>): RegistryFolder {
  const st = loadRegistry();
  const folder: RegistryFolder = {
    ...input,
    id: `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    openedAt: new Date().toISOString(),
    heldSince: new Date().toISOString(),
    folios: [],
    crossRefs: [],
  };
  saveRegistry({ ...st, folders: [folder, ...st.folders] });
  return folder;
}

export function addFolioToFolder(folderId: string, entry: Omit<FolioEntry, 'id' | 'folioNo' | 'date'> & { date?: string }): FolioEntry | null {
  const st = loadRegistry();
  const idx = st.folders.findIndex((f) => f.id === folderId);
  if (idx === -1) return null;
  const folder = st.folders[idx];
  const nextNo = folder.folios.reduce((m, x) => Math.max(m, x.folioNo), 0) + 1;
  const folio: FolioEntry = {
    ...entry,
    id: `fol_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    folioNo: nextNo,
    date: entry.date ?? new Date().toISOString(),
  };
  const folders = [...st.folders];
  folders[idx] = { ...folder, folios: [...folder.folios, folio] };
  saveRegistry({ ...st, folders });
  return folio;
}

export function toggleFolioRedaction(folderId: string, folioId: string, note: string): void {
  const st = loadRegistry();
  saveRegistry({
    ...st,
    folders: st.folders.map((f) =>
      f.id !== folderId
        ? f
        : {
            ...f,
            folios: f.folios.map((fol) =>
              fol.id !== folioId ? fol : { ...fol, redacted: !fol.redacted, redactionNote: note.trim() || fol.redactionNote }
            ),
          }
    ),
  });
}

export function addFolderCrossRef(folderId: string, targetFolderId: string, note: string): void {
  if (folderId === targetFolderId) return;
  const st = loadRegistry();
  saveRegistry({
    ...st,
    folders: st.folders.map((f) => {
      if (f.id !== folderId) return f;
      if (f.crossRefs.some((x) => x.targetFolderId === targetFolderId)) return f;
      return { ...f, crossRefs: [...f.crossRefs, { targetFolderId, note: note.trim() || 'Cross-referenced file' }] };
    }),
  });
}

export function setFolderLegalHold(folderId: string, on: boolean, reason: string): void {
  const st = loadRegistry();
  saveRegistry({
    ...st,
    folders: st.folders.map((f) =>
      f.id !== folderId ? f : { ...f, legalHold: on, legalHoldReason: on ? reason.trim() || 'Legal hold active' : undefined }
    ),
  });
}

export function sendFolderInTransit(input: {
  folderId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  purpose: string;
}): TransitEntry | null {
  const st = loadRegistry();
  const folder = st.folders.find((f) => f.id === input.folderId);
  if (!folder) return null;
  const entry: TransitEntry = {
    id: `trn_${Date.now().toString(36)}`,
    folderId: folder.id,
    folderCode: folder.fileCode,
    folderTitle: folder.title,
    fromUserId: input.fromUserId,
    fromUserName: input.fromUserName,
    toUserId: input.toUserId,
    toUserName: input.toUserName,
    purpose: input.purpose.trim() || 'Action / review',
    sentAt: new Date().toISOString(),
    status: 'in_transit',
  };
  saveRegistry({ ...st, transit: [entry, ...st.transit] });
  return entry;
}

export function acknowledgeTransit(transitId: string): void {
  const st = loadRegistry();
  const tr = st.transit.find((t) => t.id === transitId);
  if (!tr || tr.status === 'received') return;
  const now = new Date().toISOString();
  saveRegistry({
    ...st,
    transit: st.transit.map((t) => (t.id === transitId ? { ...t, status: 'received', acknowledgedAt: now } : t)),
    folders: st.folders.map((f) =>
      f.id === tr.folderId ? { ...f, holderUserId: tr.toUserId, holderName: tr.toUserName, heldSince: now } : f
    ),
  });
}

export function createDispatch(input: {
  orgId: string;
  ref: string;
  subject: string;
  recipientOrg: string;
  recipientName: string;
  channel: DispatchEntry['channel'];
  dispatchedByName: string;
}): DispatchEntry {
  const st = loadRegistry();
  const serial = `DSP-2026-${String(st.dispatches.length + 1).padStart(3, '0')}`;
  const entry: DispatchEntry = {
    ...input,
    id: `dsp_${Date.now().toString(36)}`,
    serial,
    dispatchedAt: new Date().toISOString(),
    status: 'Dispatched',
  };
  saveRegistry({ ...st, dispatches: [entry, ...st.dispatches] });
  return entry;
}

export function deliverDispatch(dispatchId: string, receivedByName: string, signatureDataUrl?: string): void {
  const st = loadRegistry();
  saveRegistry({
    ...st,
    dispatches: st.dispatches.map((d) =>
      d.id !== dispatchId
        ? d
        : {
            ...d,
            status: 'Delivered',
            deliveredAt: new Date().toISOString(),
            receivedByName: receivedByName.trim() || d.recipientName,
            signatureDataUrl: signatureDataUrl || d.signatureDataUrl,
          }
    ),
  });
}

export function issueVerificationCode(input: {
  orgId: string;
  orgName: string;
  title: string;
  ref: string;
  docType: string;
  signatoryName: string;
  signatoryTitle: string;
}): VerificationRecord {
  const st = loadRegistry();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  const code = `CTX-VRF-2026-${suffix}`;
  const rec: VerificationRecord = {
    code,
    orgId: input.orgId,
    orgName: input.orgName,
    title: input.title.trim(),
    ref: input.ref.trim() || code,
    docType: input.docType.trim() || 'Official Document',
    signatoryName: input.signatoryName,
    signatoryTitle: input.signatoryTitle,
    issuedAt: new Date().toISOString(),
    digest: deterministicDigest(`${code}|${input.ref}|${input.title}`),
    status: 'valid',
  };
  saveRegistry({ ...st, verifications: [rec, ...st.verifications] });
  return rec;
}

export function revokeVerificationCode(code: string, reason: string): void {
  const st = loadRegistry();
  saveRegistry({
    ...st,
    verifications: st.verifications.map((v) =>
      v.code !== code ? v : { ...v, status: 'revoked', revokedReason: reason.trim() || 'Superseded or revoked by issuer.' }
    ),
  });
}

export function toggleArchiveLegalHold(kind: string, id: string, on: boolean, byName: string, reason = 'Legal hold freeze'): void {
  const st = loadRegistry();
  const key = `${kind}:${id}`;
  const next = { ...st.legalHolds };
  if (on) {
    next[key] = { reason: reason.trim() || 'Legal hold freeze', byName, at: new Date().toISOString() };
  } else {
    delete next[key];
  }
  saveRegistry({ ...st, legalHolds: next });
}

export function requestDisposalCert(input: {
  orgId: string;
  recordKind: string;
  recordId: string;
  recordRef: string;
  recordTitle: string;
  retentionBasis: string;
  reason: string;
  byId: string;
  byName: string;
}): DisposalCertificate {
  const st = loadRegistry();
  const cert: DisposalCertificate = {
    id: `dis_${Date.now().toString(36)}`,
    orgId: input.orgId,
    recordKind: input.recordKind,
    recordId: input.recordId,
    recordRef: input.recordRef,
    recordTitle: input.recordTitle,
    retentionBasis: input.retentionBasis,
    reason: input.reason.trim() || 'Retention period elapsed; approved for scheduled destruction.',
    requestedById: input.byId,
    requestedByName: input.byName,
    status: 'pending',
    requestedAt: new Date().toISOString(),
  };
  saveRegistry({ ...st, disposals: [cert, ...st.disposals] });
  return cert;
}

export function coSignDisposalCert(certId: string, signerId: string, signerName: string, approve: boolean): void {
  const st = loadRegistry();
  saveRegistry({
    ...st,
    disposals: st.disposals.map((d) => {
      if (d.id !== certId || d.status !== 'pending' || d.requestedById === signerId) return d;
      return approve
        ? { ...d, status: 'certified', coSignedById: signerId, coSignedByName: signerName, certifiedAt: new Date().toISOString() }
        : { ...d, status: 'rejected', coSignedById: signerId, coSignedByName: signerName, certifiedAt: new Date().toISOString() };
    }),
  });
}

export function executeHandoverPack(input: {
  orgId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  note: string;
}): HandoverPack {
  const st = loadRegistry();
  const now = new Date().toISOString();
  let foldersTransferred = 0;
  const folders = st.folders.map((f) => {
    if (f.holderUserId === input.fromUserId) {
      foldersTransferred++;
      return { ...f, holderUserId: input.toUserId, holderName: input.toUserName, heldSince: now };
    }
    return f;
  });
  const pack: HandoverPack = {
    id: `hnd_${Date.now().toString(36)}`,
    orgId: input.orgId,
    fromUserId: input.fromUserId,
    fromUserName: input.fromUserName,
    toUserId: input.toUserId,
    toUserName: input.toUserName,
    note: input.note.trim() || 'Official relief & custody handover.',
    foldersTransferred,
    kivTransferred: 0,
    at: now,
  };
  saveRegistry({ ...st, folders, handovers: [pack, ...st.handovers] });
  return pack;
}
