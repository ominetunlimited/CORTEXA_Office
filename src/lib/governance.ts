/* ==========================================================================
   CORTEXA OFFICE — INSTITUTIONAL GOVERNANCE, FILE JACKETS & ZERO-TRUST STATE
   --------------------------------------------------------------------------
   Central local-first state layer backing:
     - Formal Jacket Minute Sheets & KIV / Bring-Up (BU) reminders
     - 10-minute Finance Step-Up Elevation window & idle tracking
     - Pre-Payment Audit checks (Maker -> Auditor -> Checker -> Release)
     - Approval Threshold Rules (no-code amount bands)
     - Break-Glass Root Custodians (2-of-2 sensitive action approval)
     - AI & DLP Policies (SECRET jacket blocking, Finance screen watermark)
     - Mother Organisation Staff Invite Links (personal accounts only)
     - Concurrent Session policy (3 devices max)
   Repo-ready migration target: Supabase Postgres tables with org_id RLS.
   ========================================================================== */

import type { Role } from './types';

export const GOVERNANCE_EVENT = 'cortexa:governance-change';
const KEY = 'cortexa.governance.v1';
const ELEVATION_KEY = 'cortexa.finance.elevation.v1';

export const MAX_CONCURRENT_SESSIONS = 3;
export const FINANCE_ELEVATION_MS = 10 * 60 * 1000; // 10 minutes
export const FINANCE_IDLE_LOCK_MS = 5 * 60 * 1000; // 5 minutes
export const STANDARD_DESK_IDLE_MS = 15 * 60 * 1000; // 15 minutes

export interface JacketMinute {
  id: string;
  recordId: string; // correspondence id
  orgId: string;
  deskLabel: string;
  authorId: string;
  authorName: string;
  authorTitle: string;
  stamp?: 'Pls treat' | 'Vetted & recommended' | 'Approved for action' | 'KIV pending docs' | 'Noted for file' | 'Returned for clarity';
  body: string;
  at: string;
  aiAssisted?: boolean;
}

export interface KivEntry {
  recordId: string;
  orgId: string;
  bringUpDate: string; // YYYY-MM-DD
  reason: string;
  setByName: string;
  setAt: string;
}

export interface ApprovalThreshold {
  id: string;
  label: string;
  minAmount: number;
  maxAmount: number | null; // null = no upper bound
  approvers: string[];
  requiresPreAudit: boolean;
}

export interface CustodianRequest {
  id: string;
  orgId: string;
  action: string;
  detail: string;
  requestedById: string;
  requestedByName: string;
  approvedByIds: string[];
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  completedAt?: string;
}

export interface OrgInviteLink {
  id: string;
  orgId: string;
  code: string;
  role: Role;
  departmentLabel: string;
  createdByName: string;
  expiresAt: string;
  uses: number;
  maxUses: number;
  revoked?: boolean;
}

export interface GovernanceState {
  minutes: JacketMinute[];
  kiv: Record<string, KivEntry>; // keyed by recordId
  auditedTxnIds: Record<string, { byId: string; byName: string; note: string; at: string }>;
  thresholds: ApprovalThreshold[];
  custodianIds: string[];
  custodianRequests: CustodianRequest[];
  invites: OrgInviteLink[];
  dlp: {
    blockAiOnSecret: boolean;
    watermarkFinance: boolean;
    watermarkDownloads: boolean;
    requireTwoFactorNewDevice: boolean;
    maxConcurrentSessions: number;
    financeIdleMinutes: number;
    deskIdleMinutes: number;
    disabledAiDeptIds: string[];
  };
}

function defaultState(): GovernanceState {
  const now = Date.now();
  return {
    minutes: [],
    kiv: {},
    auditedTxnIds: {},
    thresholds: [
      {
        id: 'thr_1',
        label: 'Routine petty & unit requisitions',
        minAmount: 0,
        maxAmount: 500_000,
        approvers: ['Head of Department'],
        requiresPreAudit: false,
      },
      {
        id: 'thr_2',
        label: 'Mid-tier operational spend',
        minAmount: 500_000,
        maxAmount: 5_000_000,
        approvers: ['Internal Auditor', 'Finance Controller', 'Executive Director'],
        requiresPreAudit: true,
      },
      {
        id: 'thr_3',
        label: 'Major capital & procurement awards',
        minAmount: 5_000_000,
        maxAmount: null,
        approvers: ['Internal Auditor', 'Finance Controller', 'Executive Director', 'Tender Board / Board'],
        requiresPreAudit: true,
      },
    ],
    custodianIds: ['u_1', 'u_2'],
    custodianRequests: [
      {
        id: 'creq_seed_1',
        orgId: 'org_demo',
        action: 'Grant FINANCE_VIEW capability',
        detail: 'Assign pre-payment read-only audit desk clearance to Compliance Desk.',
        requestedById: 'u_1',
        requestedByName: 'Adaeze Okonkwo',
        approvedByIds: ['u_1'],
        status: 'pending',
        createdAt: new Date(now - 3 * 3600_000).toISOString(),
      },
    ],
    invites: [
      {
        id: 'inv_seed_1',
        orgId: 'org_demo',
        code: 'ORG-STAFF-2026-K9M4',
        role: 'Staff',
        departmentLabel: 'Any department',
        createdByName: 'Adaeze Okonkwo',
        expiresAt: new Date(now + 14 * 24 * 3600_000).toISOString(),
        uses: 4,
        maxUses: 25,
      },
    ],
    dlp: {
      blockAiOnSecret: true,
      watermarkFinance: true,
      watermarkDownloads: true,
      requireTwoFactorNewDevice: true,
      maxConcurrentSessions: MAX_CONCURRENT_SESSIONS,
      financeIdleMinutes: 5,
      deskIdleMinutes: 15,
      disabledAiDeptIds: [],
    },
  };
}

function broadcast() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(GOVERNANCE_EVENT));
}

export function loadGovernance(): GovernanceState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      const def = defaultState();
      localStorage.setItem(KEY, JSON.stringify(def));
      return def;
    }
    const parsed = JSON.parse(raw) as Partial<GovernanceState>;
    const def = defaultState();
    return {
      minutes: Array.isArray(parsed.minutes) ? parsed.minutes : def.minutes,
      kiv: parsed.kiv && typeof parsed.kiv === 'object' ? parsed.kiv : def.kiv,
      auditedTxnIds: parsed.auditedTxnIds && typeof parsed.auditedTxnIds === 'object' ? parsed.auditedTxnIds : {},
      thresholds: Array.isArray(parsed.thresholds) && parsed.thresholds.length > 0 ? parsed.thresholds : def.thresholds,
      custodianIds: Array.isArray(parsed.custodianIds) ? parsed.custodianIds : def.custodianIds,
      custodianRequests: Array.isArray(parsed.custodianRequests) ? parsed.custodianRequests : def.custodianRequests,
      invites: Array.isArray(parsed.invites) ? parsed.invites : def.invites,
      dlp: { ...def.dlp, ...(parsed.dlp ?? {}) },
    };
  } catch {
    return defaultState();
  }
}

export function saveGovernance(next: GovernanceState): void {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  broadcast();
}

export function addJacketMinute(input: Omit<JacketMinute, 'id' | 'at'>): JacketMinute {
  const st = loadGovernance();
  const min: JacketMinute = {
    ...input,
    id: `min_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
  };
  saveGovernance({ ...st, minutes: [...st.minutes, min] });
  return min;
}

export function setKivEntry(entry: KivEntry): void {
  const st = loadGovernance();
  saveGovernance({ ...st, kiv: { ...st.kiv, [entry.recordId]: entry } });
}

export function clearKivEntry(recordId: string): void {
  const st = loadGovernance();
  const copy = { ...st.kiv };
  delete copy[recordId];
  saveGovernance({ ...st, kiv: copy });
}

export function recordPrePaymentAudit(txnId: string, byId: string, byName: string, note: string): void {
  const st = loadGovernance();
  saveGovernance({
    ...st,
    auditedTxnIds: {
      ...st.auditedTxnIds,
      [txnId]: { byId, byName, note: note.trim() || 'Pre-payment documents verified.', at: new Date().toISOString() },
    },
  });
}

export function updateThresholds(thresholds: ApprovalThreshold[]): void {
  const st = loadGovernance();
  saveGovernance({ ...st, thresholds });
}

export function updateDlpPolicy(patch: Partial<GovernanceState['dlp']>): void {
  const st = loadGovernance();
  saveGovernance({ ...st, dlp: { ...st.dlp, ...patch } });
}

export function setCustodians(ids: string[]): void {
  const st = loadGovernance();
  saveGovernance({ ...st, custodianIds: Array.from(new Set(ids)) });
}

export function createCustodianRequest(input: {
  orgId: string;
  action: string;
  detail: string;
  byId: string;
  byName: string;
}): CustodianRequest {
  const st = loadGovernance();
  const req: CustodianRequest = {
    id: `creq_${Date.now().toString(36)}`,
    orgId: input.orgId,
    action: input.action.trim(),
    detail: input.detail.trim(),
    requestedById: input.byId,
    requestedByName: input.byName,
    approvedByIds: [input.byId],
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  saveGovernance({ ...st, custodianRequests: [req, ...st.custodianRequests] });
  return req;
}

export function coSignCustodianRequest(reqId: string, signerId: string, approve: boolean): CustodianRequest | null {
  const st = loadGovernance();
  const idx = st.custodianRequests.findIndex((r) => r.id === reqId);
  if (idx === -1) return null;
  const cur = st.custodianRequests[idx];
  if (cur.status !== 'pending') return cur;

  const updated: CustodianRequest = approve
    ? (() => {
        const signers = Array.from(new Set([...cur.approvedByIds, signerId]));
        const quorumMet = signers.length >= 2;
        return {
          ...cur,
          approvedByIds: signers,
          status: quorumMet ? 'approved' : 'pending',
          completedAt: quorumMet ? new Date().toISOString() : undefined,
        };
      })()
    : { ...cur, status: 'rejected', completedAt: new Date().toISOString() };

  const next = [...st.custodianRequests];
  next[idx] = updated;
  saveGovernance({ ...st, custodianRequests: next });
  return updated;
}

export function createOrgInviteLink(input: {
  orgId: string;
  role: Role;
  departmentLabel: string;
  createdByName: string;
  daysValid: number;
  maxUses: number;
}): OrgInviteLink {
  const st = loadGovernance();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 4; i++) rand += chars[Math.floor(Math.random() * chars.length)];
  const link: OrgInviteLink = {
    id: `inv_${Date.now().toString(36)}`,
    orgId: input.orgId,
    code: `ORG-${input.role.slice(0, 3).toUpperCase()}-2026-${rand}`,
    role: input.role,
    departmentLabel: input.departmentLabel || 'Any department',
    createdByName: input.createdByName,
    expiresAt: new Date(Date.now() + Math.max(1, input.daysValid) * 86_400_000).toISOString(),
    uses: 0,
    maxUses: Math.max(1, input.maxUses),
  };
  saveGovernance({ ...st, invites: [link, ...st.invites] });
  return link;
}

export function revokeOrgInviteLink(inviteId: string): void {
  const st = loadGovernance();
  saveGovernance({
    ...st,
    invites: st.invites.map((i) => (i.id === inviteId ? { ...i, revoked: true } : i)),
  });
}

/* ── 10-minute Finance Step-Up Elevation Session ── */
export interface ElevationState {
  userId: string;
  method: 'password' | 'biometric' | 'totp';
  elevatedAt: number;
  expiresAt: number;
  lastActivityAt: number;
}

export function getFinanceElevation(userId: string): ElevationState | null {
  try {
    const raw = sessionStorage.getItem(ELEVATION_KEY);
    if (!raw) return null;
    const e = JSON.parse(raw) as ElevationState;
    if (!e || e.userId !== userId) return null;
    const now = Date.now();
    const idleLimit = (loadGovernance().dlp.financeIdleMinutes || 5) * 60_000;
    if (now >= e.expiresAt || now - e.lastActivityAt >= idleLimit) {
      sessionStorage.removeItem(ELEVATION_KEY);
      return null;
    }
    return e;
  } catch {
    return null;
  }
}

export function grantFinanceElevation(userId: string, method: ElevationState['method']): ElevationState {
  const now = Date.now();
  const next: ElevationState = {
    userId,
    method,
    elevatedAt: now,
    expiresAt: now + FINANCE_ELEVATION_MS,
    lastActivityAt: now,
  };
  try { sessionStorage.setItem(ELEVATION_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  broadcast();
  return next;
}

export function touchFinanceElevation(userId: string): void {
  const cur = getFinanceElevation(userId);
  if (!cur) return;
  const next = { ...cur, lastActivityAt: Date.now() };
  try { sessionStorage.setItem(ELEVATION_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

export function clearFinanceElevation(): void {
  try { sessionStorage.removeItem(ELEVATION_KEY); } catch { /* ignore */ }
  broadcast();
}
