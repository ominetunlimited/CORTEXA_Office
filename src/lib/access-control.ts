/* ==========================================================================
   CORTEXA OFFICE — ECOSYSTEM ACCESS CONTROL & SCOPED ACCESS TOKENS
   --------------------------------------------------------------------------
   Enforces role + job-function restrictions across sensitive modules
   (Finance, Assets, Executive Desk, Administration, Reports, Archive, and
   restricted Chat / Connect rooms) with time-limited, scoped, revocable,
   auditable Access Tokens.

   Repo-ready schema notes (Supabase / Postgres migration target):
     table: access_tokens (
       id uuid primary key,
       org_id uuid not null references organisations(id),
       code_hash text not null unique,   -- store salted hash in production
       code_preview text not null,
       scopes text[] not null,
       issued_by_id uuid not null,
       target_user_id uuid null,
       redeemed_by_ids uuid[] default '{}',
       reason text not null,
       expires_at timestamptz not null,
       revoked_at timestamptz null,
       revoked_by_id uuid null,
       revoke_reason text null,
       usage_count int default 0,
       created_at timestamptz default now()
     )
     table: access_requests (
       id uuid primary key,
       org_id uuid not null,
       user_id uuid not null,
       scopes text[] not null,
       duration_hours int not null,
       reason text not null,
       status text check (status in ('pending','approved','declined')),
       decided_by_id uuid null,
       issued_token_id uuid null,
       created_at timestamptz default now(),
       decided_at timestamptz null
     )
   ========================================================================== */

import type { Role, RouteName, User } from './types';

export type AccessModuleKey =
  | 'finance'
  | 'assets'
  | 'admin'
  | 'desk-executive'
  | 'reports'
  | 'archive'
  | 'chat-restricted';

export interface AccessModuleMeta {
  key: AccessModuleKey;
  label: string;
  shortLabel: string;
  route?: RouteName;
  description: string;
  allowedRoles: Role[];
  /** Job-title keywords that naturally carry clearance in institutional offices */
  titleKeywords: string[];
  rolesSummary: string;
}

export const ACCESS_MODULES: Record<AccessModuleKey, AccessModuleMeta> = {
  finance: {
    key: 'finance',
    label: 'Finance & Accounts',
    shortLabel: 'Finance',
    route: 'finance',
    description: 'Income, expenditure, budgets, petty cash, invoices, and vendor ledgers.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive'],
    titleKeywords: [
      'account', 'finance', 'bursar', 'cfo', 'treasur', 'audit',
      'controller', 'payroll', 'procurement', 'executive director', 'managing director',
    ],
    rolesSummary: 'Executive Director, Board Executives, Administrators, Finance Managers, Accountants, Bursars, and Auditors',
  },
  assets: {
    key: 'assets',
    label: 'Asset Register & Custody',
    shortLabel: 'Assets',
    route: 'assets',
    description: 'Institutional equipment register, valuation, disposal, and custody approvals.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Records Officer', 'Department Head'],
    titleKeywords: ['asset', 'store', 'procurement', 'inventory', 'facilities', 'logistics', 'finance', 'account'],
    rolesSummary: 'Executives, Administrators, Department Heads, Records Officers, and Procurement / Stores staff',
  },
  'desk-executive': {
    key: 'desk-executive',
    label: 'Executive Desk',
    shortLabel: 'Executive Desk',
    route: 'desk-executive',
    description: 'Board briefings, executive correspondence routing, and strategic decisions.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Secretary'],
    titleKeywords: ['executive', 'director', 'chief of staff', 'chair', 'president', 'principal', 'secretary', 'pa '],
    rolesSummary: 'Executives, Board Chair, Executive Director, Administrators, and Executive Secretaries',
  },
  admin: {
    key: 'admin',
    label: 'Central Administration',
    shortLabel: 'Admin',
    route: 'admin',
    description: 'User provisioning, role permissions, offboarding, access tokens, and audit logs.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive'],
    titleKeywords: ['system admin', 'organisation admin', 'executive director'],
    rolesSummary: 'Super Administrators, Organisation Administrators, and Executives',
  },
  reports: {
    key: 'reports',
    label: 'Executive Reports',
    shortLabel: 'Reports',
    route: 'reports',
    description: 'Institutional performance summaries, audit packs, and board analytics.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Department Head'],
    titleKeywords: ['m&e', 'monitoring', 'analyst', 'finance', 'account', 'audit', 'report', 'director'],
    rolesSummary: 'Executives, Administrators, Department Heads, M&E Officers, and Finance staff',
  },
  archive: {
    key: 'archive',
    label: 'Institutional Archive',
    shortLabel: 'Archive',
    route: 'archive',
    description: 'Long-term retention vault, closed correspondence, and disposal schedules.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Records Officer', 'Secretary'],
    titleKeywords: ['record', 'archiv', 'librar', 'compliance', 'legal', 'audit', 'registry'],
    rolesSummary: 'Administrators, Executives, Records Officers, Secretaries, and Compliance staff',
  },
  'chat-restricted': {
    key: 'chat-restricted',
    label: 'Restricted Channels',
    shortLabel: 'Restricted Chat',
    description: 'Confidential finance, audit, and leadership group conversations inside Office Chat.',
    allowedRoles: ['Super Admin', 'Organisation Admin', 'Executive'],
    titleKeywords: ['account', 'finance', 'bursar', 'cfo', 'audit', 'executive secretary', 'executive director'],
    rolesSummary: 'Executives, Administrators, Finance/Audit personnel, or authorised token holders',
  },
};

export const ACCESS_MODULE_LIST: AccessModuleMeta[] = Object.values(ACCESS_MODULES);

export interface AccessToken {
  id: string;
  orgId: string;
  /** Human-readable token code shown once on creation / in Admin console (hashed on backend). */
  code: string;
  scopes: AccessModuleKey[];
  issuedById: string;
  issuedByName: string;
  /** If set, only this staff member may redeem/use the token. Otherwise claimable by any active staff member. */
  targetUserId?: string;
  targetUserName?: string;
  redeemedByIds: string[];
  reason: string;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  revokedByName?: string;
  revokeReason?: string;
  usageCount: number;
}

export interface AccessRequest {
  id: string;
  orgId: string;
  userId: string;
  userName: string;
  userTitle: string;
  scopes: AccessModuleKey[];
  durationHours: number;
  reason: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: string;
  decidedAt?: string;
  decidedByName?: string;
  issuedTokenId?: string;
  decisionNote?: string;
}

export interface AccessDecision {
  allowed: boolean;
  via: 'role' | 'title' | 'token' | 'denied';
  module: AccessModuleMeta;
  token?: AccessToken;
  reason: string;
}

const TOKENS_KEY = 'cortexa.access.tokens.v1';
const REQUESTS_KEY = 'cortexa.access.requests.v1';
export const ACCESS_TOKEN_EVENT = 'cortexa:access-tokens-change';

function broadcast() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ACCESS_TOKEN_EVENT));
  }
}

function makeCode(scope: AccessModuleKey): string {
  const prefixMap: Record<AccessModuleKey, string> = {
    finance: 'FIN',
    assets: 'AST',
    admin: 'ADM',
    'desk-executive': 'EXC',
    reports: 'RPT',
    archive: 'ARC',
    'chat-restricted': 'CHT',
  };
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let seg1 = '';
  let seg2 = '';
  for (let i = 0; i < 4; i++) seg1 += chars[Math.floor(Math.random() * chars.length)];
  for (let i = 0; i < 3; i++) seg2 += chars[Math.floor(Math.random() * chars.length)];
  return `CTX-${prefixMap[scope]}-${seg1}-${seg2}`;
}

function seedTokens(): AccessToken[] {
  const now = Date.now();
  return [
    {
      id: 'tok_seed_1',
      orgId: 'org_demo',
      code: 'CTX-RPT-8K4M-Q7R',
      scopes: ['reports'],
      issuedById: 'u_1',
      issuedByName: 'Adaeze Okonkwo',
      targetUserId: 'u_16',
      targetUserName: 'Fatima Zubairu',
      redeemedByIds: ['u_16'],
      reason: 'Q4 programme impact review and donor report reconciliation',
      createdAt: new Date(now - 2 * 3600_000).toISOString(),
      expiresAt: new Date(now + 46 * 3600_000).toISOString(),
      usageCount: 3,
    },
    {
      id: 'tok_seed_2',
      orgId: 'org_demo',
      code: 'CTX-FIN-2M9P-H4X',
      scopes: ['finance'],
      issuedById: 'u_1',
      issuedByName: 'Adaeze Okonkwo',
      targetUserId: 'u_4',
      targetUserName: 'Samuel Odum',
      redeemedByIds: ['u_4'],
      reason: 'Temporary filing access for audited FY voucher cross-check',
      createdAt: new Date(now - 72 * 3600_000).toISOString(),
      expiresAt: new Date(now - 48 * 3600_000).toISOString(),
      revokedAt: new Date(now - 50 * 3600_000).toISOString(),
      revokedByName: 'Adaeze Okonkwo',
      revokeReason: 'Audit cross-check completed ahead of schedule',
      usageCount: 5,
    },
  ];
}

function seedRequests(): AccessRequest[] {
  const now = Date.now();
  return [
    {
      id: 'areq_seed_1',
      orgId: 'org_demo',
      userId: 'u_10',
      userName: 'Tunde Alabi',
      userTitle: 'Programme Officer',
      scopes: ['finance'],
      durationHours: 24,
      reason: 'Need read-only access to verify field imprest disbursements for the Kano clinic programme.',
      status: 'pending',
      createdAt: new Date(now - 45 * 60_000).toISOString(),
    },
  ];
}

export function loadAccessTokens(): AccessToken[] {
  try {
    const raw = localStorage.getItem(TOKENS_KEY);
    if (!raw) {
      const initial = seedTokens();
      localStorage.setItem(TOKENS_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return seedTokens();
  }
}

export function saveAccessTokens(tokens: AccessToken[]) {
  try { localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens)); } catch { /* ignore */ }
  broadcast();
}

export function loadAccessRequests(): AccessRequest[] {
  try {
    const raw = localStorage.getItem(REQUESTS_KEY);
    if (!raw) {
      const initial = seedRequests();
      localStorage.setItem(REQUESTS_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return seedRequests();
  }
}

export function saveAccessRequests(reqs: AccessRequest[]) {
  try { localStorage.setItem(REQUESTS_KEY, JSON.stringify(reqs)); } catch { /* ignore */ }
  broadcast();
}

export function tokenStatus(t: AccessToken, now = Date.now()): 'active' | 'expired' | 'revoked' {
  if (t.revokedAt) return 'revoked';
  if (Date.parse(t.expiresAt) <= now) return 'expired';
  return 'active';
}

export function formatRemaining(expiresAt: string): string {
  const ms = Date.parse(expiresAt) - Date.now();
  if (ms <= 0) return 'Expired';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ${mins % 60}m left`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h left`;
}

/** Natural clearance check without tokens (role OR matching institutional title). */
export function hasNaturalModuleAccess(
  user: User | null | undefined,
  moduleKey: AccessModuleKey,
): { allowed: boolean; via: 'role' | 'title' | 'denied' } {
  if (!user || !user.active) return { allowed: false, via: 'denied' };
  const meta = ACCESS_MODULES[moduleKey];
  if (meta.allowedRoles.includes(user.role)) return { allowed: true, via: 'role' };
  const lowerTitle = (user.title ?? '').toLowerCase();
  if (lowerTitle && meta.titleKeywords.some((kw) => lowerTitle.includes(kw))) {
    return { allowed: true, via: 'title' };
  }
  return { allowed: false, via: 'denied' };
}

/** Active, non-revoked, non-expired tokens usable by a given staff member. */
export function getActiveTokensForUser(
  userId: string,
  orgId?: string,
  tokens = loadAccessTokens(),
): AccessToken[] {
  const now = Date.now();
  return tokens.filter((t) => {
    if (orgId && t.orgId !== orgId) return false;
    if (tokenStatus(t, now) !== 'active') return false;
    return t.targetUserId === userId || t.redeemedByIds.includes(userId);
  });
}

/** Primary ecosystem guard used across Router, Navigation Shell, Chat, and Views. */
export function checkModuleAccess(
  user: User | null | undefined,
  moduleKey: AccessModuleKey,
  tokens?: AccessToken[],
): AccessDecision {
  const meta = ACCESS_MODULES[moduleKey];
  if (!user || !user.active) {
    return {
      allowed: false,
      via: 'denied',
      module: meta,
      reason: 'An active staff account is required to enter this area.',
    };
  }
  const nat = hasNaturalModuleAccess(user, moduleKey);
  if (nat.allowed) {
    return {
      allowed: true,
      via: nat.via,
      module: meta,
      reason: nat.via === 'role'
        ? `Authorised by role (${user.role}).`
        : `Authorised by appointment (${user.title}).`,
    };
  }
  const pool = tokens ?? loadAccessTokens();
  const match = getActiveTokensForUser(user.id, user.orgId, pool).find((t) =>
    t.scopes.includes(moduleKey),
  );
  if (match) {
    return {
      allowed: true,
      via: 'token',
      module: meta,
      token: match,
      reason: `Temporary token ${match.code} (${formatRemaining(match.expiresAt)}).`,
    };
  }
  return {
    allowed: false,
    via: 'denied',
    module: meta,
    reason: `Restricted to ${meta.rolesSummary}, or staff holding an active access token.`,
  };
}

/** Map a RouteName to its protected AccessModuleKey (if restricted). */
export function moduleForRoute(name: RouteName): AccessModuleKey | null {
  switch (name) {
    case 'finance': return 'finance';
    case 'assets': return 'assets';
    case 'admin': return 'admin';
    case 'ominet-admin': return 'admin';
    case 'desk-executive': return 'desk-executive';
    case 'reports': return 'reports';
    case 'archive': return 'archive';
    default: return null;
  }
}

export function issueAccessToken(input: {
  orgId: string;
  scopes: AccessModuleKey[];
  durationHours: number;
  reason: string;
  issuedById: string;
  issuedByName: string;
  targetUserId?: string;
  targetUserName?: string;
}): AccessToken {
  const tokens = loadAccessTokens();
  const now = Date.now();
  const token: AccessToken = {
    id: `tok_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    orgId: input.orgId,
    code: makeCode(input.scopes[0] ?? 'finance'),
    scopes: Array.from(new Set(input.scopes)),
    issuedById: input.issuedById,
    issuedByName: input.issuedByName,
    targetUserId: input.targetUserId || undefined,
    targetUserName: input.targetUserName || undefined,
    redeemedByIds: input.targetUserId ? [input.targetUserId] : [],
    reason: input.reason.trim() || 'Temporary operational access',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + Math.max(1, input.durationHours) * 3600_000).toISOString(),
    usageCount: 0,
  };
  saveAccessTokens([token, ...tokens]);
  return token;
}

export function redeemAccessToken(
  rawCode: string,
  user: User,
): { ok: boolean; error?: string; token?: AccessToken } {
  if (!user.active) return { ok: false, error: 'Your account is not active.' };
  const code = rawCode.trim().toUpperCase();
  if (!code) return { ok: false, error: 'Enter an access token code.' };

  const tokens = loadAccessTokens();
  const idx = tokens.findIndex((t) => t.code.toUpperCase() === code && t.orgId === user.orgId);
  if (idx === -1) return { ok: false, error: 'Token code not recognised for this organisation.' };

  const tok = tokens[idx];
  const st = tokenStatus(tok);
  if (st === 'revoked') return { ok: false, error: 'This access token has been revoked.' };
  if (st === 'expired') return { ok: false, error: 'This access token has expired.' };
  if (tok.targetUserId && tok.targetUserId !== user.id) {
    return { ok: false, error: 'This access token is assigned to a different staff member.' };
  }

  const updated: AccessToken = {
    ...tok,
    redeemedByIds: tok.redeemedByIds.includes(user.id)
      ? tok.redeemedByIds
      : [...tok.redeemedByIds, user.id],
    usageCount: tok.usageCount + 1,
  };
  const next = [...tokens];
  next[idx] = updated;
  saveAccessTokens(next);
  return { ok: true, token: updated };
}

export function revokeAccessToken(
  tokenId: string,
  byUserName: string,
  reason = 'Revoked by administrator',
): boolean {
  const tokens = loadAccessTokens();
  const idx = tokens.findIndex((t) => t.id === tokenId);
  if (idx === -1 || tokens[idx].revokedAt) return false;
  const next = [...tokens];
  next[idx] = {
    ...next[idx],
    revokedAt: new Date().toISOString(),
    revokedByName: byUserName,
    revokeReason: reason,
  };
  saveAccessTokens(next);
  return true;
}

/** Automatically called on staff offboarding, suspension, or removal. */
export function revokeAllTokensForUser(
  userId: string,
  byUserName: string,
  reason = 'Automatic revocation following staff removal',
): number {
  const tokens = loadAccessTokens();
  const nowIso = new Date().toISOString();
  let count = 0;
  const next = tokens.map((t) => {
    const holds = t.targetUserId === userId || t.redeemedByIds.includes(userId);
    if (!holds || t.revokedAt) return t;
    if (t.targetUserId === userId) {
      count += 1;
      return {
        ...t,
        revokedAt: nowIso,
        revokedByName: byUserName,
        revokeReason: reason,
      };
    }
    // Bearer token redeemed by the removed user: strip their claim immediately
    // and invalidate if no one else holds it.
    count += 1;
    return {
      ...t,
      redeemedByIds: t.redeemedByIds.filter((id) => id !== userId),
      revokedAt: t.redeemedByIds.length <= 1 ? nowIso : t.revokedAt,
      revokedByName: t.redeemedByIds.length <= 1 ? byUserName : t.revokedByName,
      revokeReason: t.redeemedByIds.length <= 1 ? reason : t.revokeReason,
    };
  });
  if (count > 0) saveAccessTokens(next);
  return count;
}

export function createAccessRequest(input: {
  orgId: string;
  user: User;
  scopes: AccessModuleKey[];
  durationHours: number;
  reason: string;
}): AccessRequest {
  const reqs = loadAccessRequests();
  const req: AccessRequest = {
    id: `areq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    orgId: input.orgId,
    userId: input.user.id,
    userName: input.user.name,
    userTitle: input.user.title,
    scopes: Array.from(new Set(input.scopes)),
    durationHours: input.durationHours,
    reason: input.reason.trim(),
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  saveAccessRequests([req, ...reqs]);
  return req;
}

export function decideAccessRequest(
  requestId: string,
  approve: boolean,
  actor: User,
  note?: string,
): { request?: AccessRequest; token?: AccessToken } {
  const reqs = loadAccessRequests();
  const idx = reqs.findIndex((r) => r.id === requestId);
  if (idx === -1) return {};
  const target = reqs[idx];
  if (target.status !== 'pending') return { request: target };

  let issuedToken: AccessToken | undefined;
  if (approve) {
    issuedToken = issueAccessToken({
      orgId: target.orgId,
      scopes: target.scopes,
      durationHours: target.durationHours,
      reason: target.reason,
      issuedById: actor.id,
      issuedByName: actor.name,
      targetUserId: target.userId,
      targetUserName: target.userName,
    });
  }

  const updated: AccessRequest = {
    ...target,
    status: approve ? 'approved' : 'declined',
    decidedAt: new Date().toISOString(),
    decidedByName: actor.name,
    issuedTokenId: issuedToken?.id,
    decisionNote: note?.trim() || undefined,
  };
  const next = [...reqs];
  next[idx] = updated;
  saveAccessRequests(next);
  return { request: updated, token: issuedToken };
}
