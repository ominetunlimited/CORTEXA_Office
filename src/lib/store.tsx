import { localeForCountry, currencySymbol } from './locale';
import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import type {
  DB, Route, User, Organisation, Department, Correspondence, DocumentRecord, Matter,
  Meeting, TaskItem, ApprovalRecord, Contact, NotificationItem, AuditEntry, CommentItem,
  EmailRecord, Role, SecurityLevel, CorrStatus, TaskStatus, ResponseOption, DocCategory,
  Priority, MatterEvent, ApprovalState, SessionInfo, PendingSignup, OrgType,
  FinanceTxn, ExecutiveDecision, ExecutiveReport, ReportSection, ReportPeriodKind, Office, OfficeMemberRole, BudgetLine, Vendor, Invoice, Announcement, Asset, AssetLoan, LoanableAsset, LoanStatus, FeatureFlags, OrgBrand, FlagKey,
  MinuteEntry, MinuteKind, MinuteAttachment, NoteItem, NoteVisibility, ExecGrant,
} from './types';
import { buildSeed, SEED_VERSION } from './seed';
import { uid, daysUntil, pad, d, dateOnly } from './utils';
import {
  hashSecret, verifySecret, checkPassword, isValidEmail, normalizeEmail,
  generateOtp, otpExpiresAt, OTP_RULES, lockoutAfterFailures, deviceLabel,
  SESSION_IDLE_MS, SESSION_ABS_MS, sanitizeFilename, storageKey,
} from './security';
import { enqueueIfOffline } from './offline';
import * as offdocs from './offline-docs';
import { vaultList, vaultWipe, snapSave, snapLoad, type VaultMeta } from './vault';
import { addOp, flush as flushOutbox, hasWaiting, loadOps, onOutboxChange, removeOp, requeue, keepMine, serverIdFor, wipeUser, isDurable, type Op, type OpKind } from './outbox';
import { applyOverlay } from './outbox-overlay';
import { applyOp, noteSaveArgs, taskCreateArgs, taskUpdateArgs } from './sync-service';
import { DEMO_MODE } from './config';
import { BACKEND_MODE, supabase } from './supabase';
import * as docsvc from './docs-service';
import * as tsk from './tasks-service';
import * as corrsvc from './corr-service';
import * as aprsvc from './approvals-service';
import * as matsvc from './matters-service';
import * as opssvc from './ops-service';
import * as finsvc from './fin-service';
import * as decsvc from './dec-service';
import * as execsvc from './exec-service';
import * as xedit from './external-edit';
import * as acctSvc from './account';
import type { AccountStatus } from './account';
import * as idn from './identity';
import * as dev from './devices';
import { resumeNativePush, disableNativePush, nativePushSupported, OPEN_NOTIFICATION_EVENT } from '../platform/push';
import { bundledSector, sectorForOrgType, type SectorConfig } from './sectors';
import { evictUserFromAllChatSpaces, countUserChatMemberships } from './chat-service';
import { getActiveTokensForUser } from './access-control';
import { loadOrgBranding, saveOrgBranding } from './org-branding';

/* Remember a notification link (/?n=<id>) from an email or push alert until the person is signed in. */
const PENDING_NOTIFICATION = 'cortexa.open-notification';
if (BACKEND_MODE && typeof window !== 'undefined') {
  try {
    const u = new URL(window.location.href);
    const n = u.searchParams.get('n');
    if (n && /^[0-9a-f-]{36}$/i.test(n)) {
      sessionStorage.setItem(PENDING_NOTIFICATION, n);
      u.searchParams.delete('n');
      window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    }
  } catch { /* storage or history unavailable: the link simply opens the app */ }
}

type MaybeP<T> = T | Promise<T>;
export type AuthState = { status: 'booting' | 'out' | 'in' | 'orphan' | 'device_limit' | 'offline_unavailable' | 'account_hold'; email?: string; devices?: dev.DeviceRow[]; max?: number; account?: AccountStatus };

/* Backend mode starts from an empty workspace: no demo records, nothing read
   from a previous demo session. Business records are session-only in this
   build until server-backed documents arrive (see the stage report). */
function emptyDb(): DB {
  const s = buildSeed();
  (Object.keys(s) as (keyof DB)[]).forEach((k) => { if (Array.isArray(s[k])) (s as unknown as Record<string, unknown>)[k] = []; });
  s.counters = {};
  s.session = { userId: null, sessionId: null };
  return s;
}

const LS_KEY = `cortexa.db.v${SEED_VERSION}`;

/* Queue a record as an offline draft when the device has no connection.
   Returns true if the record was created offline (labelled DRAFT-OFFLINE). */
function offlineDraft(kind: string, label: string): boolean {
  return enqueueIfOffline(kind, label);
}

/* ── permission model ─────────────────────────────────────────────────── */

/* Only these permissions are bridged to the client. Administration and ownership permissions are deliberately absent. */
const GRANT_CAPS: Record<string, Capability> = {
  'finance.view': 'finance', 'finance.manage': 'finance', 'audit.view': 'viewAudit', 'documents.approve': 'approve',
  'documents.archive': 'archive', 'registry.manage': 'register', 'tasks.manage': 'assign',
};

export type LoanResult = { ok: boolean; error?: string };

export type Capability =
  | 'register' | 'create' | 'assign' | 'approve' | 'archive'
  | 'manageUsers' | 'manageOrg' | 'viewAudit' | 'manageDept' | 'respond'
  | 'finance' | 'announce' | 'approveLoans';

const CAPS: Record<Role, Capability[]> = {
  'Super Admin': ['register', 'create', 'assign', 'approve', 'archive', 'manageUsers', 'manageOrg', 'viewAudit', 'manageDept', 'respond', 'finance', 'announce', 'approveLoans'],
  'Organisation Admin': ['register', 'create', 'assign', 'approve', 'archive', 'manageUsers', 'manageOrg', 'viewAudit', 'manageDept', 'respond', 'finance', 'announce', 'approveLoans'],
  Executive: ['register', 'create', 'assign', 'approve', 'archive', 'manageUsers', 'manageOrg', 'viewAudit', 'manageDept', 'respond', 'finance', 'announce', 'approveLoans'],
  Secretary: ['register', 'create', 'assign', 'respond', 'approveLoans'],
  'Records Officer': ['register', 'create', 'archive', 'respond', 'approveLoans'],
  'Department Head': ['register', 'create', 'assign', 'approve', 'respond', 'finance'],
  Staff: ['create', 'respond'],
  Viewer: [],
};

export function can(role: Role | undefined, cap: Capability): boolean {
  if (!role) return false;
  return CAPS[role]?.includes(cap) ?? false;
}

const CLEARANCE: Record<Role, number> = {
  'Super Admin': 3, 'Organisation Admin': 3, Executive: 3,
  Secretary: 2, 'Records Officer': 2, 'Department Head': 2,
  Staff: 1, Viewer: 1,
};

export function secRank(level: SecurityLevel): number {
  return ['Public', 'Internal', 'Confidential', 'Highly Confidential'].indexOf(level);
}

export function canSee(user: User | null, level: SecurityLevel): boolean {
  if (!user) return false;
  return secRank(level) <= CLEARANCE[user.role];
}

/* Roles whose approval steps this person may decide: their own, plus those of
   any executive who has given them a live APPROVE_EXECUTIVE_DOCUMENT delegation
   (started, not expired, not revoked). Used by the UI and by the store. */
export function approvalRolesFor(db: DB, user: User | null): { roles: Role[]; onBehalfOf: Map<Role, string> } {
  const roles: Role[] = user ? [user.role] : [];
  const onBehalfOf = new Map<Role, string>();
  if (!user) return { roles, onBehalfOf };
  const now = Date.now();
  for (const dl of db.delegations ?? []) {
    if (dl.orgId !== user.orgId || dl.delegateUserId !== user.id || dl.revoked) continue;
    if (!dl.grants.includes('APPROVE_EXECUTIVE_DOCUMENT')) continue;
    if (Date.parse(dl.startsAt) > now || (dl.expiresAt && Date.parse(dl.expiresAt) <= now)) continue;
    const ex = db.executives.find((e) => e.id === dl.executiveId);
    const boss = ex && db.users.find((u) => u.id === ex.userId && u.active);
    if (boss && !roles.includes(boss.role)) { roles.push(boss.role); onBehalfOf.set(boss.role, boss.name); }
  }
  return { roles, onBehalfOf };
}

/* ── context ──────────────────────────────────────────────────────────── */

export interface Toast { id: string; msg: string; kind: 'success' | 'error' | 'info' }

export interface SearchResults {
  correspondence: Correspondence[];
  documents: DocumentRecord[];
  matters: Matter[];
  meetings: Meeting[];
  tasks: TaskItem[];
  contacts: Contact[];
}

export interface SyncStatus {
  state: 'online' | 'offline' | 'syncing' | 'pending' | 'failed' | 'attention';
  pending: number; failed: number; conflicts: number; rejected: number;
  lastSyncedAt: string | null;
  durable: boolean;           // false when this browser cannot keep the outbox on disk
}

interface StoreCtx {
  db: DB;
  me: User | null;
  org: Organisation | null;
  departments: Department[];
  users: User[];
  route: Route;
  nav: (r: Route) => void;
  /* auth & security */
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string; lockedS?: number }>;
  demoLogin: (userId: string) => void;
  logout: (reason?: string) => void;
  backend: boolean;
  sync: SyncStatus;
  syncOps: Op[];
  retrySync: () => Promise<void>;
  resolveSync: (opId: string, choice: 'mine' | 'theirs' | 'discard') => Promise<void>;
  lastInviteEmailed: () => boolean;
  resendInvite: (invitationId: string) => Promise<{ ok: boolean; emailed?: boolean; error?: string }>;
  authState: AuthState;
  createWorkspace: (d: { orgName: string; orgType: OrgType; country: string }) => Promise<{ ok: boolean; error?: string }>;
  recheckWorkspace: () => Promise<void>;
  chooseDeviceToSignOut: (deviceId: string) => Promise<{ ok: boolean; error?: string }>;
  registerSignup: (input: { firstName: string; lastName: string; orgName: string; orgType: OrgType; sector?: string; country: string; language?: string; email: string; password: string; invited?: boolean }) => MaybeP<{ ok: boolean; error?: string; field?: string }>;
  resendCode: (email: string) => MaybeP<{ ok: boolean; error?: string; waitS?: number }>;
  verifyEmail: (email: string, code: string) => MaybeP<{ ok: boolean; error?: string; expired?: boolean; attemptsLeft?: number }>;
  changeSignupEmail: (oldEmail: string, newEmail: string) => { ok: boolean; error?: string };
  demoMailFor: (email: string) => { code: string; sentAt: number } | null;
  completeSetup: (input: { address: string; phone: string; logoInitials: string; refPrefix: string; departments: { name: string; code: string }[]; inviteEmails: string[] }) => MaybeP<{ ok: boolean; error?: string }>;
  changePassword: (current: string, next: string) => MaybeP<{ ok: boolean; error?: string }>;
  updateProfile: (patch: Partial<Pick<User, 'name' | 'title' | 'phone' | 'country'>>) => Promise<{ ok: boolean; error?: string }>;
  mySessions: SessionInfo[];
  revokeSession: (id: string) => void;
  revokeOtherSessions: () => void;
  touchSession: () => void;
  securityLog: AuditEntry[];
  logEvent: (action: string, recordType: string, target: string) => void;
  toasts: Toast[];
  toast: (msg: string, kind?: Toast['kind']) => void;
  dismissToast: (id: string) => void;
  nextRef: (kind: string, deptCode: string) => string;
  canUser: (cap: Capability) => boolean;
  searchAll: (q: string) => SearchResults;
  askAssistant: (q: string) => { answer: string; links: { label: string; route: Route }[] };
  /* mutations */
  registerCorrespondence: (input: Partial<Correspondence> & Pick<Correspondence, 'direction' | 'subject' | 'type'>) => MaybeP<Correspondence | null>;
  updateCorrespondence: (id: string, patch: Partial<Correspondence>, label?: string, notifyUserId?: string, notifyMsg?: string) => void;
  respondCorrespondence: (id: string, fields: { subject: string; recipient: string; recipientOrg?: string; method: Correspondence['dispatchMethod']; notes?: string }) => MaybeP<Correspondence | null>;
  addDocument: (input: Partial<DocumentRecord> & Pick<DocumentRecord, 'title' | 'category' | 'fileName'> & { file?: File }) => MaybeP<DocumentRecord | null>;
  docDownload: (docId: string, version?: string) => Promise<void>;
  /** Stage 9B (backend mode): encrypted offline copies of stored documents, governed by the organisation's offline policy. */
  offlineCopies: VaultMeta[];
  /** Set when the app was opened without a connection and is showing the sealed copy saved on this device. */
  offlineStart: { savedAt: number } | null;
  offlinePolicy: offdocs.OfflinePolicy | null;
  saveOffline: (docId: string) => Promise<void>;
  removeOffline: (docId: string) => Promise<void>;
  openOffline: (docId: string) => Promise<void>;
  savePolicy: (p: offdocs.OfflinePolicy) => Promise<boolean>;
  /** Editing in the user's own application (backend mode). Locks the document and hands out a local copy. */
  beginExternalEdit: (docId: string) => Promise<{ ok: boolean; error?: string; copy?: xedit.LocalCopy | null }>;
  /** Bring the edited file back as a new version, then release the lock. */
  finishExternalEdit: (docId: string, file: File, note: string) => Promise<{ ok: boolean; error?: string }>;
  addServerVersion: (docId: string, file: File, note: string) => Promise<{ ok: boolean; error?: string }>;
  saveEditorVersion: (docId: string, input: { expectedRowVersion: number; title: string; file: File; content: string; text: string; note: string }) => Promise<{ ok: boolean; error?: string; rowVersion?: number }>;
  abandonExternalEdit: (docId: string) => Promise<void>;
  renewEditLock: (docId: string) => Promise<void>;
  addDocumentVersion: (docId: string, input: { fileName?: string; sizeKb?: number; note: string; body?: string; file?: File }) => void;
  updateDocument: (id: string, patch: Partial<DocumentRecord>, label?: string) => void;
  addDocTag: (docId: string, tag: string) => void;
  removeDocTag: (docId: string, tag: string) => void;
  lockDocument: (docId: string) => void;
  unlockDocument: (docId: string) => void;
  shareDocument: (docId: string, share: { userId?: string; departmentId?: string; name: string }) => void;
  unshareDocument: (docId: string, shareId: string) => void;
  compressDocument: (docId: string) => void;
  secureDeleteDocument: (docId: string, password: string) => MaybeP<{ ok: boolean; error?: string }>;
  restoreVersion: (docId: string, version: string) => void;
  addComment: (targetType: CommentItem['targetType'], targetId: string, text: string) => void;
  replyComment: (docId: string, commentId: string, text: string) => void;
  createDelegation: (input: { executiveId: string; delegateUserId: string; grants: ExecGrant[]; days: number }) => { ok: boolean; error?: string };
  revokeDelegation: (id: string) => void;
  offboardPreview: (userId: string) => { tasks: number; documents: number; owned: number; delegations: number; sessions: number; chatRooms?: number; tokens?: number };
  offboardUser: (userId: string, successorId: string, reason: string) => MaybeP<{ ok: boolean; error?: string }>;
  saveNote: (input: { id?: string; title: string; body: string; visibility: NoteVisibility; departmentId?: string; remindAt?: string; pinned?: boolean }) => MaybeP<{ ok: boolean; error?: string }>;
  setNoteFlag: (id: string, patch: { pinned?: boolean; done?: boolean }) => void;
  deleteNote: (id: string) => void;
  minuteDocument: (docId: string, input: { kind: MinuteKind; text: string; toUserId?: string; dueDate?: string; urgent?: boolean; attachments?: MinuteAttachment[] }) => MaybeP<{ ok: boolean; error?: string }>;
  createMatter: (input: Partial<Matter> & Pick<Matter, 'title'>) => MaybeP<Matter | null>;
  addMatterNote: (id: string, text: string) => void;
  updateMatter: (id: string, patch: Partial<Matter>, label?: string) => void;
  linkToMatter: (recordType: 'correspondence' | 'document' | 'meeting' | 'task', recordId: string, matterId: string) => void;
  createMeeting: (input: Partial<Meeting> & Pick<Meeting, 'title' | 'date' | 'startTime' | 'endTime' | 'venue'>) => MaybeP<Meeting | null>;
  updateMeeting: (id: string, patch: Partial<Meeting>, label?: string) => void;
  setMeetingResponse: (id: string, response: ResponseOption) => void;
  completeMeeting: (id: string, minutes: { title: string; body: string }) => void;
  createTask: (input: Partial<TaskItem> & Pick<TaskItem, 'title'>) => MaybeP<TaskItem | null>;
  updateTask: (id: string, patch: Partial<TaskItem>, label?: string) => void;
  decideApproval: (approvalId: string, decision: Exclude<ApprovalState, 'Pending'>, comment?: string) => void;
  /** True when the signed-in person may decide the current step now. On the server this comes from the database; the decision is checked again there. */
  canDecideApproval: (a: ApprovalRecord) => boolean;
  requestApproval: (docId: string, opts?: { due?: string }) => MaybeP<{ ok: boolean; error?: string }>;
  cancelApproval: (approvalId: string) => void;
  /** Server-backed approval delegations (empty in demo mode, which keeps its executive-office delegations). */
  approvalDelegations: aprsvc.ServerDelegation[];
  createApprovalDelegation: (delegateId: string, days: number, reason: string) => Promise<{ ok: boolean; error?: string }>;
  revokeApprovalDelegation: (id: string) => void;
  createMemo: (input: { to: string; subject: string; body: string; departmentId?: string; security: SecurityLevel }) => MaybeP<DocumentRecord | null>;
  registerEmail: (emailId: string, input: { departmentId?: string; assignedTo?: string; priority: Priority; responseDeadline?: string }) => void;
  archiveRecord: (kind: 'correspondence' | 'document' | 'matter' | 'meeting' | 'task', id: string) => void;
  restoreRecord: (kind: 'correspondence' | 'document' | 'matter' | 'meeting' | 'task', id: string) => void;
  addContact: (input: Omit<Contact, 'id' | 'orgId'>) => void;
  updateContact: (id: string, patch: Partial<Contact>) => void;
  addDepartment: (input: Omit<Department, 'id' | 'orgId'>) => MaybeP<{ ok: boolean; error?: string }>;
  updateDepartment: (id: string, patch: Partial<Department>) => void;
  addUser: (input: Omit<User, 'id' | 'orgId' | 'initials' | 'color' | 'pwdHash' | 'emailVerified' | 'pwdChangedAt' | 'aiEnabled' | 'photo'>) => MaybeP<{ ok: boolean; error?: string }>;
  updateUser: (id: string, patch: Partial<User>) => void;
  updateOrg: (patch: Partial<Organisation>) => void;
  setNotificationPrefs: (prefs: Organisation['notificationPrefs']) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  resetDemo: () => void;
  /* finance & operations */
  addFinanceTxn: (input: Partial<FinanceTxn> & Pick<FinanceTxn, 'kind' | 'party' | 'description' | 'amount' | 'category'>) => FinanceTxn | null;
  setFinanceStatus: (id: string, status: FinanceTxn['status'], note?: string) => void;
  recordDecision: (input: { decision: string; date?: string; responsibleId?: string; deadline?: string; matterId?: string; taskId?: string }) => void;
  saveOffice: (input: { id?: string; code: string; name: string; officeType: Office['officeType']; description?: string; parentId?: string; headUserId?: string; status?: 'Active' | 'Inactive' }) => void;
  setOfficeMember: (officeId: string, userId: string, role: OfficeMemberRole) => void;
  removeOfficeMember: (officeId: string, userId: string) => void;
  compileReport: (input: { title: string; kind: ReportPeriodKind; from: string; to: string; label?: string }) => void;
  saveReport: (id: string, title: string, sections: ReportSection[]) => void;
  approveReport: (id: string) => void;
  archiveReport: (id: string) => void;
  setDecisionStatus: (id: string, status: 'In Progress' | 'Completed' | 'Cancelled', note?: string) => void;
  addBudgetLine: (input: Omit<BudgetLine, 'id' | 'orgId'>) => void;
  addVendor: (input: Omit<Vendor, 'id' | 'orgId' | 'createdAt'>) => void;
  updateVendor: (id: string, patch: Partial<Vendor>) => void;
  addInvoice: (input: Omit<Invoice, 'id' | 'orgId' | 'ref' | 'createdAt'>) => Invoice | null;
  setInvoiceStatus: (id: string, status: Invoice['status']) => void;
  addAnnouncement: (input: Omit<Announcement, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => void;
  addAsset: (input: Omit<Asset, 'id' | 'orgId' | 'assetCode' | 'createdAt'> & { assetCode?: string }) => void;
  setAssetStatus: (id: string, status: Asset['status'], assignedToId?: string) => void;
  requestLoan: (input: opssvc.LoanInput) => Promise<LoanResult>;
  decideLoan: (id: string, approve: boolean, note?: string) => Promise<LoanResult>;
  handOverLoan: (id: string, conditionOut?: string, handOff?: string) => Promise<LoanResult>;
  returnLoan: (id: string, r: { conditionIn: string; quantity?: number; notes?: string; returnedOn?: string; needsRepair?: boolean }) => Promise<LoanResult>;
  markLoanLost: (id: string, note: string) => Promise<LoanResult>;
  cancelLoan: (id: string) => Promise<LoanResult>;
  editLoan: (id: string, input: Omit<opssvc.LoanInput, 'assetId' | 'borrowerId'>) => Promise<LoanResult>;
  loanableAssets: () => Promise<LoanableAsset[]>;
  fmtMoney: (amount: number) => string;
  budgetSpent: (budgetId: string) => number;
  pettyCashBalance: () => number;
  /* AI seats & feature flags & brand */
  setUserAI: (userId: string, enabled: boolean) => void;
  aiSeatsUsed: number;
  setFlags: (patch: Partial<FeatureFlags>) => void;
  setBrand: (patch: Partial<OrgBrand> & { website?: string; logoUrl?: string; currency?: Organisation['currency'] }) => void;
  setProfilePhoto: (dataUrl: string | undefined) => Promise<{ ok: boolean; error?: string }>;
  flag: (k: FlagKey) => boolean;
  /** Is this module on for the organisation? Always true in demo mode; server-reported in backend mode. */
  moduleOn: (key: string) => boolean;
  /** Reload the workspace from the server (backend mode); a no-op in demo mode. */
  reloadWorkspace: () => Promise<void>;
  /** Organisations the signed-in person belongs to (backend mode; empty in demo mode). */
  orgChoices: idn.OrgChoice[];
  /** Switch the active organisation. The server decides membership; client records are cleared first. */
  switchOrganisation: (orgId: string) => Promise<void>;
  /** The organisation's sector configuration (its own server copy in backend mode, the bundled one in demo mode). */
  sector: SectorConfig | null;
  myAI: boolean;
}

const Ctx = createContext<StoreCtx | null>(null);

export function useStore(): StoreCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('Store missing');
  return v;
}

/* ── persistence ──────────────────────────────────────────────────────── */

/* A snapshot saved by an older release may lack collections that newer screens
   read. Keep everything the person has, and fill only what is missing or the
   wrong shape from a fresh seed, so one missing list can never crash startup. */
export function healDb(saved: DB): DB {
  const fresh = buildSeed() as unknown as Record<string, unknown>;
  const out = saved as unknown as Record<string, unknown>;
  for (const k of Object.keys(fresh)) {
    const want = fresh[k]; const have = out[k];
    const bad = have === undefined || have === null || Array.isArray(want) !== Array.isArray(have) || (typeof want === 'object' && typeof have !== 'object');
    if (bad) out[k] = want;
  }
  return out as unknown as DB;
}

function loadDb(): DB {
  if (BACKEND_MODE) return emptyDb();
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      /* accept the snapshot only if the version matches AND the core
         collections are present — anything else reseeds cleanly */
      const ok =
        parsed &&
        parsed.version === SEED_VERSION &&
        Array.isArray(parsed.orgs) &&
        Array.isArray(parsed.users) &&
        Array.isArray(parsed.correspondence) &&
        Array.isArray(parsed.documents) &&
        Array.isArray(parsed.matters) &&
        Array.isArray(parsed.meetings) &&
        Array.isArray(parsed.tasks) &&
        parsed.session &&
        parsed.counters &&
        parsed.security;
      if (ok) return healDb(parsed);
    }
  } catch { /* corrupted — reseed */ }
  return buildSeed();
}

/* ── provider ─────────────────────────────────────────────────────────── */

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<DB>(loadDb);
  const [route, setRoute] = useState<Route>({ name: 'dashboard' });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dbRef = React.useRef(db);
  dbRef.current = db;
  const [authState, setAuthState] = useState<AuthState>({ status: BACKEND_MODE ? 'booting' : 'out' });

  useEffect(() => {
    if (BACKEND_MODE) return;
    try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch { /* storage full */ }
  }, [db]);

  const me = useMemo(() => db.users.find((u) => u.id === db.session.userId) ?? null, [db]);
  const org = useMemo(() => (me ? db.orgs.find((o) => o.id === me.orgId) ?? null : null), [db, me]);
  const departments = useMemo(() => db.departments.filter((x) => x.orgId === me?.orgId), [db, me]);
  const users = useMemo(() => db.users.filter((x) => x.orgId === me?.orgId), [db, me]);

  const toast = useCallback((msg: string, kind: Toast['kind'] = 'success') => {
    const id = uid('t');
    setToasts((t) => [...t.slice(-3), { id, msg, kind }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const mutate = useCallback((fn: (d: DB) => void) => {
    /* synchronous clone-mutate-commit so callers can read created records
       immediately. JSON clone is used (the DB is plain serialisable data) to
       avoid any dependency on structuredClone availability. */
    const next = JSON.parse(JSON.stringify(dbRef.current)) as DB;
    fn(next);
    dbRef.current = next;
    setDb(next);
  }, []);

  /* scoped helpers operating on the draft db */
  const audit = (d: DB, action: string, recordType: string, target: string, recordId?: string) => {
    const u = d.users.find((x) => x.id === d.session.userId);
    d.audit.unshift({
      id: uid('au'), orgId: u?.orgId ?? '', at: new Date().toISOString(),
      userId: u?.id ?? 'system', userName: u?.name ?? 'System',
      action, recordType, target, recordId, result: 'success',
    });
    if (d.audit.length > 600) d.audit.length = 600;
  };

  const notify = (d: DB, userId: string | undefined, category: NotificationItem['category'], title: string, body: string, link?: Route) => {
    if (!userId || !me) return;
    d.notifications.unshift({ id: uid('nt'), orgId: me.orgId, userId, category, title, body, at: new Date().toISOString(), read: false, link });
  };

  const matterEvent = (d: DB, matterId: string | undefined, text: string, kind: MatterEvent['kind']) => {
    if (!matterId) return;
    const m = d.matters.find((x) => x.id === matterId);
    if (!m) return;
    m.events.push({ id: uid('ev'), at: new Date().toISOString(), text, kind });
    m.updatedAt = new Date().toISOString();
  };

  const refNext = (d: DB, kind: string, deptCode: string): string => {
    const year = new Date().getFullYear();
    const key = `${me?.orgId}:${kind}:${deptCode}:${year}`;
    const n = (d.counters[key] || 0) + 1;
    d.counters[key] = n;
    return `${org?.refPrefix ?? 'ORG'}/${deptCode}/${year}/${pad(n)}`;
  };

  const nextRef = useCallback((kind: string, deptCode: string) => {
    const year = new Date().getFullYear();
    const key = `${me?.orgId}:${kind}:${deptCode}:${year}`;
    return `${org?.refPrefix ?? 'ORG'}/${deptCode}/${year}/${pad((db.counters[key] || 0) + 1)}`;
  }, [db, me, org]);

  const nav = useCallback((r: Route) => {
    setRoute(r);
    window.scrollTo({ top: 0 });
  }, []);

  /* A live temporary grant lets the matching screens show, for the few permissions that map onto a client capability.
     The server decides every action either way; this only stops a person being shown a locked screen they were just granted. */
  const [liveGrants, setLiveGrants] = useState<idn.AccessGrant[]>([]);
  const canUser = useCallback((cap: Capability) => can(me?.role, cap) || liveGrants.some((g) => idn.grantIsLive(g) && GRANT_CAPS[g.permission] === cap), [me, liveGrants]);

  /* org-scoped record lookup — the IDOR boundary. No mutation may touch a
     record unless it belongs to the caller's organisation. */
  const own = <T extends { id: string; orgId: string }>(d: DB, list: T[], id: string | undefined): T | undefined =>
    id ? list.find((x) => x.id === id && x.orgId === me?.orgId) : undefined;

  /* failed cross-tenant / forged-id access attempts are security events */
  const logDenied = (recordType: string, id: string) => {
    mutate((dd) => { secAudit(dd, `Denied access to ${recordType} (outside organisation)`, id, 'denied', me); });
    toast('That record is not in your organisation\u2019s register.', 'error');
  };

  const secAudit = (d: DB, action: string, target: string, result: 'success' | 'denied', user?: User | null) => {
    d.audit.unshift({
      id: uid('au'), orgId: user?.orgId ?? d.orgs[0]?.id ?? '', at: new Date().toISOString(),
      userId: user?.id ?? 'unknown', userName: user?.name ?? 'Unknown',
      action, recordType: 'security', target, result,
    });
    if (d.audit.length > 600) d.audit.length = 600;
  };

  const issueOtp = (d: DB, email: string, purpose: 'signup' | 'reset', signupId?: string): string => {
    const code = generateOtp();
    d.security.otp[email] = {
      hash: hashSecret(code, `otp::${email}`), email, expiresAt: otpExpiresAt(),
      attempts: 0, resends: (d.security.otp[email]?.resends ?? 0), lastSentAt: Date.now(),
      purpose, signupId,
    };
    d.security.lastCodeEcho[email] = code; // demo mail-relay outbox only — production: SMTP provider sees this, never the client
    return code;
  };

  const createSession = (d: DB, userId: string): string => {
    const sid = uid('sess');
    d.sessions.unshift({ id: sid, userId, createdAt: Date.now(), lastSeen: Date.now(), device: deviceLabel(), ip: '105.112.34.18' });
    if (d.sessions.length > 40) d.sessions.length = 40;
    d.session.userId = userId;
    d.session.sessionId = sid;
    return sid;
  };

  /* ── auth ── */

  const login = useCallback(async (email: string, password: string) => {
    const em = normalizeEmail(email);
    if (!isValidEmail(em)) return { ok: false, error: 'Enter a valid email address.' };
    if (BACKEND_MODE) {
      /* throttling and lockout are enforced by the authentication service */
      const r = await idn.signIn(em, password);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    }
    /* progressive lockout check */
    const pre = lockoutAfterFailures(db.security.loginAttempts[em]);
    if (pre.locked && (db.security.loginAttempts[em]?.lockedUntil ?? 0) > Date.now()) {
      return { ok: false, error: `Too many failed attempts. Try again in ${pre.waitS}s.`, lockedS: pre.waitS };
    }
    await new Promise((r) => setTimeout(r, 550)); // deliberate server-like latency + timing equalisation
    const u = db.users.find((x) => x.email.toLowerCase() === em && x.active);
    const hashOk = !!u && verifySecret(password, u.pwdHash ?? hashSecret('cortexa'));
    if (!u || !hashOk) {
      mutate((dd) => {
        const res = lockoutAfterFailures(dd.security.loginAttempts[em]);
        dd.security.loginAttempts[em] = res.next;
        secAudit(dd, res.locked ? `Sign-in locked for ${res.waitS}s after repeated failures` : 'Failed sign-in attempt (invalid credentials)', em, 'denied', u);
      });
      const st = db.security.loginAttempts[em];
      const fails = (st?.count ?? 0) + 1;
      if (fails >= 5) return { ok: false, error: 'Too many failed attempts. The account is temporarily locked.', lockedS: 30 };
      return { ok: false, error: 'Incorrect email or password. Demo accounts use the password shown on this screen.' };
    }
    if (!u.emailVerified) return { ok: false, error: 'This email address has not been verified yet. Complete verification to activate the account.' };
    mutate((dd) => {
      dd.security.loginAttempts[em] = { count: 0, lockedUntil: 0 };
      createSession(dd, u.id);
      secAudit(dd, 'User signed in', `${u.name} · ${deviceLabel()}`, 'success', u);
    });
    setRoute({ name: 'dashboard' });
    return { ok: true };
  }, [db, mutate]);

  /* documented development shortcut — still creates a real, revocable session */
  const demoLogin = useCallback((userId: string) => {
    if (!DEMO_MODE) return;
    const u = db.users.find((x) => x.id === userId);
    if (!u) return;
    mutate((dd) => {
      createSession(dd, u.id);
      secAudit(dd, 'User signed in (demo shortcut)', `${u.name} · ${deviceLabel()}`, 'success', u);
    });
    setRoute({ name: 'dashboard' });
    toast(`Signed in as ${u.name}`, 'info');
  }, [db, mutate, toast]);

  /* ── backend identity (Supabase) ── */

  const hydrating = React.useRef(false);
  const lastInviteEmailed = React.useRef(false);

  const applyWorkspace = useCallback((ws: idn.Workspace) => {
    mutate((dd) => {
      dd.orgs = [ws.org]; dd.users = ws.staff; dd.departments = ws.departments;
      if (dd.session.userId !== ws.me.id || !dd.session.sessionId) createSession(dd, ws.me.id);
    });
    setAuthState({ status: 'in', email: ws.me.email });
  }, [mutate]);

  /* ── Stage 9B: opening the app without a connection ── */
  const [offlineStart, setOfflineStart] = useState<{ savedAt: number } | null>(null);
  const restoreSnapshot = useCallback(async (userId: string): Promise<boolean> => {
    const snap = await snapLoad(userId);
    const d = snap?.data as Record<string, unknown> | undefined;
    if (!snap || !d || !Array.isArray(d.orgs) || !d.orgs[0] || !Array.isArray(d.users)) return false;
    const me0 = (d.users as User[]).find((u) => u.id === userId);
    if (!me0) return false;
    mutate((dd) => {
      dd.orgs = d.orgs as Organisation[]; dd.users = d.users as User[]; dd.departments = (d.departments as Department[]) ?? [];
      dd.tasks = (d.tasks as TaskItem[]) ?? []; dd.notes = (d.notes as NoteItem[]) ?? []; dd.notifications = (d.notifications as NotificationItem[]) ?? [];
      dd.meetings = (d.meetings as Meeting[]) ?? []; dd.announcements = (d.announcements as Announcement[]) ?? [];
      dd.documents = (d.documents as DocumentRecord[]) ?? []; dd.comments = (d.comments as CommentItem[]) ?? [];
      if (dd.session.userId !== userId || !dd.session.sessionId) createSession(dd, userId);
      if (opsRef.current.length) {
        const o = applyOverlay({ tasks: dd.tasks, notes: dd.notes ?? [], comments: dd.comments }, opsRef.current, { id: userId, orgId: (d.orgs as Organisation[])[0].id });
        dd.tasks = o.tasks; dd.notes = o.notes; dd.comments = o.comments;
      }
    });
    setOfflineStart({ savedAt: snap.savedAt });
    setAuthState({ status: 'in', email: me0.email });
    setRoute({ name: 'dashboard' });
    return true;
  }, [mutate]);

  const pendingUser = React.useRef<{ id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> } | null>(null);
  const hydrate = useCallback(async (user: { id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> }) => {
    if (hydrating.current) return;
    hydrating.current = true;
    try {
      if (!user.email_confirmed_at) { setAuthState({ status: 'out' }); return; }
      const email = (user.email ?? '').toLowerCase();
      /* Two devices at a time. The server counts; a third device is held at a chooser until one of the others is signed out. */
      const dv = await dev.registerDevice();
      if (dv.status === 'revoked') { toast('This device was signed out from another device. Sign in again.', 'info'); await idn.signOut(); setAuthState({ status: 'out' }); return; }
      if (dv.status === 'limit') { pendingUser.current = user; setAuthState({ status: 'device_limit', email, devices: dv.devices, max: dv.max }); return; }
      /* A deactivated account, or one waiting to be deleted, gets its own screen with a way back, never a workspace. */
      const acc = await acctSvc.myAccountStatus();
      if (acc.ok && acc.data && (acc.data.status === 'deactivated' || acc.data.status === 'deletion_pending')) { setAuthState({ status: 'account_hold', email, account: acc.data }); return; }
      const draft = user.user_metadata?.org_draft as idn.OrgDraft | undefined;
      const r = await idn.bootstrap(user.id, email, draft);
      if (!r.ok && idn.isNetworkFailure(r)) {
        /* No connection is not a reason to sign anyone out. Open the sealed copy saved on this device if there is one. */
        if (await restoreSnapshot(user.id)) return;
        setAuthState({ status: 'offline_unavailable' }); return;
      }
      if (!r.ok) { toast(r.error ?? 'Could not open your workspace.', 'error'); await idn.signOut(); setAuthState({ status: 'out' }); return; }
      if (!r.data) { setAuthState({ status: 'orphan', email }); return; }
      applyWorkspace(r.data);
      setRoute({ name: 'dashboard' });
    } finally { hydrating.current = false; }
  }, [applyWorkspace, restoreSnapshot, toast]);

  const refreshWorkspace = useCallback(async () => {
    const sess = await idn.currentSession();
    if (!sess) return;
    const r = await idn.loadWorkspace(sess.user.id, (sess.user.email ?? '').toLowerCase(), dbRef.current.orgs[0]?.id);
    if (r.ok && r.data) applyWorkspace(r.data);
  }, [applyWorkspace]);

  const [orgChoices, setOrgChoices] = useState<idn.OrgChoice[]>([]);
  useEffect(() => {
    const oid = db.orgs[0]?.id, uid = db.session.userId;
    if (!BACKEND_MODE || authState.status !== 'in' || !oid || !uid) { setLiveGrants([]); return; }
    let alive = true;
    const pull = () => void idn.listAccessGrants(oid).then((r) => { if (alive && r.ok && r.data) setLiveGrants(r.data.filter((g) => g.userId === uid && idn.grantIsLive(g))); });
    pull();
    const t = window.setInterval(pull, 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, [authState.status, db.orgs, db.session.userId]);

  const activeOrgId = db.orgs[0]?.id;
  const activeUserId = db.session.userId;
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeUserId) { setOrgChoices([]); return; }
    let alive = true;
    void idn.listMyOrganisations(activeUserId).then((r) => { if (alive && r.ok && r.data) setOrgChoices(r.data); });
    return () => { alive = false; };
  }, [authState.status, activeUserId, activeOrgId]);

  const switchOrganisation = useCallback(async (orgId: string) => {
    if (!BACKEND_MODE || orgId === dbRef.current.orgs[0]?.id) return;
    const sess = await idn.currentSession();
    if (!sess) return;
    const r = await idn.loadWorkspace(sess.user.id, (sess.user.email ?? '').toLowerCase(), orgId);
    if (!r.ok || !r.data || r.data.org.id !== orgId) { toast(r.error ?? 'You no longer have access to that organisation.', 'error'); return; }
    /* Business records are session-only in backend mode: drop them so nothing from one organisation is visible in another. */
    mutate((dd) => { const keep = dd.session; Object.assign(dd, emptyDb(), { session: keep }); });
    applyWorkspace(r.data);
    setRoute({ name: 'dashboard' });
    toast(`Switched to ${r.data.org.name}`, 'info');
  }, [applyWorkspace, mutate, toast]);

  /* Server-backed documents (Stage 3). Loaded for the active organisation; the server decides what each person may see. */
  const docsLoadedRef = React.useRef<string | undefined>(undefined);   // organisation whose document list was last loaded from the server
  const reloadDocuments = useCallback(async () => {
    if (!BACKEND_MODE) return;
    const orgId = dbRef.current.orgs[0]?.id;
    if (!orgId) return;
    const r = await docsvc.listDocuments(orgId, dbRef.current.users);
    if (dbRef.current.orgs[0]?.id !== orgId) return;          // organisation changed while loading
    if (!r.ok || !r.data) { if (typeof navigator === 'undefined' || navigator.onLine !== false) toast(r.error ?? 'Documents could not be loaded.', 'error'); return; }
    const c = await docsvc.listComments(orgId);
    docsLoadedRef.current = orgId;
    mutate((dd) => {
      dd.documents = r.data as DocumentRecord[];
      dd.comments = [...dd.comments.filter((x) => x.targetType !== 'document'), ...(c.ok && c.data ? c.data : [])];
    });
  }, [mutate, toast]);
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId) return;
    void reloadDocuments();
  }, [authState.status, activeOrgId, reloadDocuments]);

  /* Server-backed tasks, notes and notifications (Stage 4A). Refreshed every 30 seconds and whenever the tab regains focus. */
  const [approvalDelegations, setApprovalDelegations] = useState<aprsvc.ServerDelegation[]>([]);
  const opsRef = React.useRef<Op[]>([]);
  const reloadWork = useCallback(async () => {
    if (!BACKEND_MODE) return;
    const orgId = dbRef.current.orgs[0]?.id;
    const uid_ = dbRef.current.session.userId;
    if (!orgId || !uid_) return;
    const [t, tc, n, nt, co, cc, au, dl, mt, mg, ct, an, as_, al, fx, bg, vd, iv, dc, ofs, rps] = await Promise.all([tsk.listTasks(orgId), tsk.listTaskComments(orgId), tsk.listNotes(orgId), tsk.listNotifications(orgId, uid_),
      corrsvc.listCorrespondence(orgId), corrsvc.listCorrComments(orgId), aprsvc.myAuthority(orgId), aprsvc.listDelegations(orgId), matsvc.listMatters(orgId), matsvc.listMeetings(orgId), opssvc.listContacts(orgId), opssvc.listAnnouncements(orgId), opssvc.listAssets(orgId), opssvc.listAssetLoans(orgId), finsvc.listFinance(orgId), finsvc.listBudgets(orgId), finsvc.listVendors(orgId), finsvc.listInvoices(orgId), decsvc.listDecisions(orgId), execsvc.listOffices(orgId), execsvc.listReports(orgId)]);
    /* approvals depend on who I can act for, so they are read after the authority answer */
    const ap = await aprsvc.listApprovals(orgId, uid_, au.ok && au.data ? au.data : []);
    if (dbRef.current.orgs[0]?.id !== orgId) return;
    if (dl.ok && dl.data) setApprovalDelegations(dl.data);
    mutate((dd) => {
      if (t.ok && t.data) dd.tasks = t.data;
      if (tc.ok && tc.data) dd.comments = [...dd.comments.filter((x) => x.targetType !== 'task'), ...tc.data];
      if (n.ok && n.data) dd.notes = n.data;
      if (nt.ok && nt.data) dd.notifications = nt.data;
      if (co.ok && co.data) dd.correspondence = co.data;
      if (cc.ok && cc.data) dd.comments = [...dd.comments.filter((x) => x.targetType !== 'correspondence'), ...cc.data];
      if (ap.ok && ap.data) dd.approvals = ap.data;
      if (mt.ok && mt.data) dd.matters = mt.data;
      if (mg.ok && mg.data) dd.meetings = mg.data;
      if (ct.ok && ct.data) dd.contacts = ct.data;
      if (an.ok && an.data) dd.announcements = an.data;
      if (as_.ok && as_.data) dd.assets = as_.data;
      if (al.ok && al.data) dd.assetLoans = al.data;
      if (fx.ok && fx.data) dd.finance = fx.data;
      if (bg.ok && bg.data) dd.budgets = bg.data;
      if (vd.ok && vd.data) dd.vendors = vd.data;
      if (iv.ok && iv.data) dd.invoices = iv.data;
      if (dc.ok && dc.data) dd.decisions = dc.data;
      if (ofs.ok && ofs.data) dd.offices = ofs.data;
      if (rps.ok && rps.data) dd.reports = rps.data;
      /* changes made on this device that the server has not confirmed yet stay visible, and marked as waiting */
      if (opsRef.current.length) {
        const o = applyOverlay({ tasks: dd.tasks, notes: dd.notes ?? [], comments: dd.comments }, opsRef.current, { id: uid_, orgId });
        dd.tasks = o.tasks; dd.notes = o.notes; dd.comments = o.comments;
      }
    });
  }, [mutate]);
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId) return;
    void reloadWork();
    const iv = window.setInterval(() => { if (!document.hidden) void reloadWork(); }, 30000);
    const onFocus = () => { void reloadWork(); };
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(iv); window.removeEventListener('focus', onFocus); };
  }, [authState.status, activeOrgId, reloadWork]);
  /* Real-time inbox (Stage 8): the database pushes each new notification the moment it is written. Row-level security decides who hears
     what, so only my own rows arrive. The 30-second refresh above stays as a safety net for a dropped connection. */
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId) return;
    const userId = dbRef.current.session.userId;
    if (!userId) return;
    const client = supabase();
    const ch = client.channel(`inbox:${userId}`).on('postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        const n = tsk.mapNotification(payload.new as Record<string, unknown>);
        if (n.orgId !== activeOrgId) return;
        let fresh = false;
        mutate((dd) => { if (!dd.notifications.some((x) => x.id === n.id)) { dd.notifications.unshift(n); fresh = true; } });
        if (fresh) toast(n.title, 'info');
      }).subscribe();
    return () => { void client.removeChannel(ch); };
  }, [authState.status, activeOrgId, mutate, toast]);

  /* A link from an email or a push alert (/?n=<id>) opens the item it was about once the person is signed in.
     The server returns the notification only to its recipient, and the record opens through its own permission checks. */
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId) return;
    const open = (id: string) => {
      void tsk.getNotification(id).then((r) => {
        if (r.ok && r.data && r.data.userId === dbRef.current.session.userId) {
          void tsk.markNotificationsRead(r.data.orgId, r.data.id);
          if (r.data.link) nav(r.data.link);
        } else toast('That item is no longer available to you.', 'info');
      });
    };
    let id: string | null = null;
    try { id = sessionStorage.getItem(PENDING_NOTIFICATION); sessionStorage.removeItem(PENDING_NOTIFICATION); } catch { /* ignore */ }
    if (id) open(id);
    /* A tap on a phone alert while the app is already open (Stage 10C). */
    const onTap = (e: Event) => { const t = (e as CustomEvent<{ id?: string }>).detail?.id; if (t) open(t); };
    window.addEventListener(OPEN_NOTIFICATION_EVENT, onTap);
    return () => window.removeEventListener(OPEN_NOTIFICATION_EVENT, onTap);
  }, [authState.status, activeOrgId, nav, toast]);
  /* Phone notifications: keep this phone's registration current for whoever is signed in. */
  useEffect(() => {
    if (BACKEND_MODE && authState.status === 'in' && nativePushSupported()) void resumeNativePush();
  }, [authState.status]);
  const workAction = useCallback(async (run: () => Promise<{ ok: boolean; error?: string }>, okMsg?: string) => {
    const r = await run();
    await reloadWork();
    if (!r.ok) toast(r.error ?? 'That could not be done.', 'error');
    else if (okMsg) toast(okMsg);
    return r;
  }, [reloadWork, toast]);


  /* ── offline outbox (Stage 9A) ──
     Tasks, task comments and notes are written to an encrypted on-device outbox first and then sent to the server, which
     checks permissions again and recognises a change it has already seen. Nothing is called "synchronised" until the
     server has confirmed it. */
  const [syncOps, setSyncOps] = useState<Op[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [reachable, setReachable] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [netOnline, setNetOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  const refreshOps = useCallback(async (): Promise<Op[]> => {
    const uid_ = dbRef.current.session.userId, oid = dbRef.current.orgs[0]?.id;
    if (!BACKEND_MODE || !uid_ || !oid) { opsRef.current = []; setSyncOps([]); return []; }
    const ops = await loadOps(uid_, oid);
    opsRef.current = ops; setSyncOps(ops);
    return ops;
  }, []);

  const showWaiting = useCallback(() => {
    const uid_ = dbRef.current.session.userId, oid = dbRef.current.orgs[0]?.id;
    if (!uid_ || !oid) return;
    mutate((dd) => {
      const o = applyOverlay({ tasks: dd.tasks, notes: dd.notes ?? [], comments: dd.comments }, opsRef.current, { id: uid_, orgId: oid });
      dd.tasks = o.tasks; dd.notes = o.notes; dd.comments = o.comments;
    });
  }, [mutate]);

  const runFlush = useCallback(async (retryFailed = false) => {
    const uid_ = dbRef.current.session.userId, oid = dbRef.current.orgs[0]?.id;
    if (!BACKEND_MODE || !uid_ || !oid) return null;
    setSyncing(true);
    try {
      const rep = await flushOutbox(uid_, oid, applyOp, { retryFailed });
      await refreshOps();
      setReachable(rep.stopped !== 'network');
      if (!rep.stopped) setLastSyncedAt(new Date().toISOString());
      if (rep.stopped !== 'network') await reloadWork();
      return rep;
    } finally { setSyncing(false); }
  }, [refreshOps, reloadWork]);

  /** Queue a change, send it now if the server can be reached, and say honestly what happened. */
  const queueChange = useCallback(async (kind: OpKind, args: Record<string, unknown>, label: string, okMsg?: string): Promise<{ ok: boolean; queued?: boolean; error?: string; serverId?: string }> => {
    const uid_ = dbRef.current.session.userId, oid = dbRef.current.orgs[0]?.id;
    if (!uid_ || !oid) return { ok: false, error: 'Sign in again to continue.' };
    const target = String(args.task ?? args.id ?? '');
    const chain = !!target && hasWaiting(opsRef.current, target);
    const op = await addOp({ userId: uid_, orgId: oid, kind, args, label, chain });
    await refreshOps(); showWaiting();
    for (let i = 0; i < 2; i++) {
      await runFlush();
      const still = opsRef.current.find((o) => o.id === op.id);
      if (!still || still.state !== 'pending' || still.tries > 0 || !navigator.onLine) break;
    }
    const left = opsRef.current.find((o) => o.id === op.id);
    if (!left) {
      if (okMsg) toast(okMsg);
      return { ok: true, serverId: op.localId ? await serverIdFor(op.localId) : undefined };
    }
    if (left.state === 'conflict' || left.state === 'rejected') {
      /* the person is looking at this screen right now, so tell them at once instead of parking it */
      await removeOp(left.id); await refreshOps(); await reloadWork();
      const msg = left.state === 'conflict' ? 'Someone else changed this while you were working. It has been reloaded, so try again.' : (left.error ?? 'That could not be done.');
      toast(msg, 'error');
      return { ok: false, error: msg };
    }
    toast('Saved on this device. It will be sent when you are back online.', 'info');
    return { ok: true, queued: true };
  }, [refreshOps, showWaiting, runFlush, reloadWork, toast]);

  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId || !activeUserId) { opsRef.current = []; setSyncOps([]); return; }
    let alive = true;
    void refreshOps().then(() => { if (!alive) return; showWaiting(); void runFlush(); });
    const goOnline = () => { setNetOnline(true); void runFlush(); };
    const goOffline = () => setNetOnline(false);
    window.addEventListener('online', goOnline); window.addEventListener('offline', goOffline);
    const timer = window.setInterval(() => { if (!document.hidden && opsRef.current.some((o) => o.state === 'pending')) void runFlush(); }, 20000);
    const off = onOutboxChange(() => { void refreshOps(); });
    return () => { alive = false; window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); window.clearInterval(timer); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authState.status, activeOrgId, activeUserId]);

  const syncStatus: SyncStatus = useMemo(() => {
    const pending = syncOps.filter((o) => o.state === 'pending').length;
    const failed = syncOps.filter((o) => o.state === 'failed').length;
    const conflicts = syncOps.filter((o) => o.state === 'conflict').length;
    const rejected = syncOps.filter((o) => o.state === 'rejected').length;
    const offline = !netOnline || !reachable;
    const state: SyncStatus['state'] = syncing ? 'syncing' : failed ? 'failed' : conflicts ? 'attention' : offline ? 'offline' : pending ? 'pending' : rejected ? 'attention' : 'online';
    return { state, pending, failed, conflicts, rejected, lastSyncedAt, durable: isDurable() };
  }, [syncOps, syncing, reachable, netOnline, lastSyncedAt]);

  const retrySync = useCallback(async () => {
    for (const o of opsRef.current) if (o.state === 'failed') await requeue(o);
    await refreshOps();
    const rep = await runFlush(true);
    if (rep?.stopped === 'network') toast('Still no connection. Your changes are safe on this device.', 'info');
  }, [refreshOps, runFlush, toast]);

  const resolveSync = useCallback(async (opId: string, choice: 'mine' | 'theirs' | 'discard') => {
    const op = opsRef.current.find((o) => o.id === opId);
    if (!op) return;
    if (choice === 'mine' && op.state === 'conflict') await keepMine(op); else await removeOp(op.id);
    await refreshOps();
    if (choice === 'mine') await runFlush(); else await reloadWork();
  }, [refreshOps, runFlush, reloadWork]);

  const resendInvite = useCallback(async (invitationId: string) => {
    if (!me || !canUser('manageUsers')) return { ok: false, error: 'Only administrators can resend invitations.' };
    const r = await idn.resendInvitation(invitationId);
    return r.ok ? { ok: true, emailed: !!r.data?.emailed } : { ok: false, error: r.error };
  }, [me, canUser]);

  useEffect(() => {
    if (!BACKEND_MODE) return;
    let alive = true;
    idn.bootSession()
      .then(async ({ session: sess, remembered }) => {
        if (!alive) return;
        if (sess) { void hydrate(sess.user); return; }
        if (remembered && await restoreSnapshot(remembered.id)) return;
        setAuthState({ status: remembered ? 'offline_unavailable' : 'out' });
      })
      .catch(() => { if (alive) setAuthState({ status: 'out' }); });
    const { data: { subscription } } = supabase().auth.onAuthStateChange((ev, sess) => {
      /* defer: never call back into Supabase from inside this callback */
      if (ev === 'SIGNED_OUT') {
        window.setTimeout(() => {
          const fresh = emptyDb(); dbRef.current = fresh; setDb(fresh);
          setAuthState({ status: 'out' });
        }, 0);
      } else if (ev === 'SIGNED_IN' && sess) {
        window.setTimeout(() => { if (dbRef.current.session.userId !== sess.user.id) void hydrate(sess.user); }, 0);
      }
    });
    return () => { alive = false; subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createWorkspace = useCallback(async (d: { orgName: string; orgType: OrgType; country: string }) => {
    const sess = await idn.currentSession();
    if (!sess) return { ok: false, error: 'Sign in again to continue.' };
    const made = await idn.createOrganisation(d);
    if (!made.ok) return { ok: false, error: made.error };
    const ws = await idn.loadWorkspace(sess.user.id, (sess.user.email ?? '').toLowerCase(), made.data);
    if (!ws.ok || !ws.data) return { ok: false, error: ws.error ?? 'The organisation was created but could not be opened. Refresh the page.' };
    applyWorkspace(ws.data);
    setRoute({ name: 'dashboard' });
    return { ok: true };
  }, [applyWorkspace]);

  /* The person has just authenticated on this device. They pick which of the others to sign out; this one is then admitted. */
  const chooseDeviceToSignOut = useCallback(async (deviceId: string) => {
    const user = pendingUser.current;
    if (!user) return { ok: false, error: 'Sign in again to continue.' };
    const r = await dev.replaceDevice(deviceId);
    if (!r.ok) return r;
    pendingUser.current = null;
    await hydrate(user);
    return { ok: true };
  }, [hydrate]);

  /* While signed in: check in every minute and listen for this device being signed out from another one. */
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in') return;
    let alive = true; let ch: ReturnType<ReturnType<typeof supabase>['channel']> | null = null;
    const out = () => { if (alive) { alive = false; logoutRef.current?.('This device was signed out from another device.'); } };
    const ping = async () => { const r = await dev.registerDevice(); if (r.status === 'revoked') out(); };
    const timer = window.setInterval(() => { void ping(); }, 60_000);
    void (async () => {
      const sid = await dev.currentSessionId();
      const uid = dbRef.current.session.userId;
      if (!sid || !uid || !alive) return;
      ch = supabase().channel(`device:${sid}`).on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'device_sessions', filter: `user_id=eq.${uid}` },
        (payload) => { const n = payload.new as { session_id?: string; revoked_at?: string | null }; if (n.session_id === sid && n.revoked_at) out(); }).subscribe();
    })();
    return () => { alive = false; window.clearInterval(timer); if (ch) void supabase().removeChannel(ch); };
  }, [authState.status]);

  const recheckWorkspace = useCallback(async () => {
    const sess = await idn.currentSession();
    if (sess) { hydrating.current = false; await hydrate(sess.user); }
  }, [hydrate]);

  const logoutRef = React.useRef<((reason?: string) => void) | null>(null);
  const logout = useCallback((reason?: string) => {
    if (BACKEND_MODE && me) {
      /* Signing out yourself, or being signed out from another device, removes the on-device outbox. A timed sign-out keeps it,
         encrypted, so unsent work is not lost to a timer. */
      const unsent = opsRef.current.filter((o) => o.state === 'pending' || o.state === 'failed').length;
      if (!reason && unsent > 0 && typeof window !== 'undefined' &&
          !window.confirm(`${unsent} change${unsent === 1 ? ' has' : 's have'} not reached the server yet. Signing out will delete ${unsent === 1 ? 'it' : 'them'} from this device. Sign out anyway?`)) return;
      if (!reason || /another device/i.test(reason)) { const uidOut = me.id; void wipeUser(uidOut); void vaultWipe(uidOut); opsRef.current = []; setSyncOps([]); }
    }
    if (BACKEND_MODE) void (async () => { if (nativePushSupported()) await disableNativePush(true); await idn.signOut(); })();
    mutate((dd) => {
      const sid = dd.session.sessionId;
      if (sid) dd.sessions = dd.sessions.filter((s) => s.id !== sid);
      secAudit(dd, reason ?? 'User signed out', `${me?.name ?? 'User'} · ${deviceLabel()}`, 'success', me);
      dd.session.userId = null;
      dd.session.sessionId = null;
    });
    if (reason) toast(reason, 'info');
  }, [mutate, me, toast]);
  logoutRef.current = logout;

  /* ── signup, verification & onboarding ── */

  const registerLocal = useCallback((input: { firstName: string; lastName: string; orgName: string; orgType: OrgType; sector?: string; country: string; language?: string; email: string; password: string }) => {
    const em = normalizeEmail(input.email);
    if (!isValidEmail(em)) return { ok: false, error: 'Enter a valid email address.', field: 'email' };
    if (db.users.some((u) => u.email.toLowerCase() === em)) return { ok: false, error: 'An account with this email already exists. Sign in instead.', field: 'email' };
    if (db.pendingSignups.some((p) => p.email === em)) return { ok: false, error: 'A verification for this email is already in progress — enter the code below.', field: 'email' };
    const pw = checkPassword(input.password);
    if (!pw.ok) return { ok: false, error: pw.reason ?? 'Choose a stronger password.', field: 'password' };
    mutate((dd) => {
      dd.pendingSignups.push({
        id: uid('su'), firstName: input.firstName.trim(), lastName: input.lastName.trim(),
        orgName: input.orgName.trim(), orgType: input.orgType, sector: input.sector, country: input.country, language: input.language,
        email: em, pwdHash: hashSecret(input.password), termsAcceptedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      });
      issueOtp(dd, em, 'signup', dd.pendingSignups[dd.pendingSignups.length - 1].id);
      secAudit(dd, 'Verification code issued (signup)', em, 'success');
    });
    return { ok: true };
  }, [db, mutate]);

  const resendLocal = useCallback((email: string) => {
    const em = normalizeEmail(email);
    const rec = db.security.otp[em];
    const pending = db.pendingSignups.find((p) => p.email === em);
    if (!rec || !pending) return { ok: false, error: 'No verification in progress for this address.' };
    const waitMs = rec.lastSentAt + OTP_RULES.resendCooldownMs - Date.now();
    if (waitMs > 0) return { ok: false, error: `Wait ${Math.ceil(waitMs / 1000)}s before requesting another code.`, waitS: Math.ceil(waitMs / 1000) };
    if (rec.resends >= OTP_RULES.maxResends) return { ok: false, error: 'Resend limit reached for this address. Try again later.' };
    mutate((dd) => {
      const r = dd.security.otp[em];
      if (r) r.resends += 1;
      issueOtp(dd, em, 'signup', pending.id);
      dd.security.otp[em].resends = (rec.resends + 1);
      secAudit(dd, 'Verification code re-issued', em, 'success');
    });
    return { ok: true };
  }, [db, mutate]);

  const verifyLocal = useCallback((email: string, code: string) => {
    const em = normalizeEmail(email);
    const rec = db.security.otp[em];
    if (!rec) return { ok: false, error: 'No verification in progress for this address.' };
    if (Date.now() > rec.expiresAt) return { ok: false, error: 'Code expired', expired: true };
    if (rec.attempts >= OTP_RULES.maxAttempts) return { ok: false, error: 'Too many incorrect attempts. Request a new code.', expired: true };
    if (!verifySecret(code, rec.hash, `otp::${em}`)) {
      mutate((dd) => {
        const r = dd.security.otp[em];
        if (r) r.attempts += 1;
        secAudit(dd, 'Incorrect verification code entered', em, 'denied');
      });
      const left = OTP_RULES.maxAttempts - (rec.attempts + 1);
      return { ok: false, error: 'That code is incorrect. Please check your email and try again.', attemptsLeft: Math.max(0, left) };
    }
    /* success — provision organisation + admin, single-use invalidation */
    let adminId = '';
    mutate((dd) => {
      const su = dd.pendingSignups.find((p) => p.email === em);
      delete dd.security.otp[em];
      delete dd.security.lastCodeEcho[em];
      if (!su) return;
      const oid = uid('org');
      dd.orgs.push({
        id: oid, name: su.orgName, type: su.orgType, sector: su.sector ?? sectorForOrgType(su.orgType), logoInitials: su.orgName.slice(0, 2).toUpperCase(),
        address: '', email: em, phone: '', country: su.country, refPrefix: su.orgName.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X'),
        approvalChain: ['Department Head', 'Executive', 'Organisation Admin'],
        notificationPrefs: [
          { category: 'Meetings', inApp: true, email: true, browser: false },
          { category: 'Tasks', inApp: true, email: true, browser: false },
          { category: 'Approvals', inApp: true, email: true, browser: false },
          { category: 'Correspondence', inApp: true, email: false, browser: false },
          { category: 'Deadlines', inApp: true, email: true, browser: false },
          { category: 'System', inApp: true, email: false, browser: false },
        ],
        setupComplete: false,
        currency: { code: localeForCountry(su.country).currency, symbol: currencySymbol(localeForCountry(su.country).currency) }, language: su.language ?? localeForCountry(su.country).language,
        brand: { primary: '#146355', secondary: '#9C6B1E' },
        flags: { finance: true, assets: true, announcements: true, deadlines: true, ai: true, hr: false, procurement: true, projects: false, board: false },
        aiSeats: 100,
        pettyCashOpening: 0,
        budgetAlertPct: [70, 80, 90, 100],
        createdAt: new Date().toISOString(),
      });
      adminId = uid('u');
      const name = `${su.firstName} ${su.lastName}`;
      dd.users.push({
        id: adminId, orgId: oid, name, email: em, title: 'Administrator', role: 'Organisation Admin',
        active: true, initials: `${su.firstName[0] ?? ''}${su.lastName[0] ?? ''}`.toUpperCase(),
        color: '#146355', pwdHash: su.pwdHash, emailVerified: true, country: su.country,
        pwdChangedAt: new Date().toISOString(),
        aiEnabled: true,
      });
      dd.pendingSignups = dd.pendingSignups.filter((p) => p.email !== em);
      createSession(dd, adminId);
      secAudit(dd, 'Email verified — account activated', `${em} · ${name}`, 'success', dd.users[dd.users.length - 1]);
    });
    setRoute({ name: 'dashboard' });
    toast('Email verified — account activated');
    return { ok: true };
  }, [db, mutate, toast]);

  const registerSignup = useCallback((input: { firstName: string; lastName: string; orgName: string; orgType: OrgType; sector?: string; country: string; language?: string; email: string; password: string; invited?: boolean }) => {
    if (!BACKEND_MODE) return registerLocal(input);
    return (async () => {
      const em = normalizeEmail(input.email);
      if (!isValidEmail(em)) return { ok: false, error: 'Enter a valid email address.', field: 'email' };
      const pw = checkPassword(input.password);
      if (!pw.ok) return { ok: false, error: pw.reason ?? 'Choose a stronger password.', field: 'password' };
      const r = await idn.signUp({
        email: em, password: input.password, fullName: `${input.firstName} ${input.lastName}`.trim(),
        draft: input.invited ? undefined : { orgName: input.orgName.trim(), orgType: input.orgType, sector: input.sector, country: input.country, language: input.language },
      });
      if (!r.ok) return { ok: false, error: r.error, field: r.code === 'exists' ? 'email' : undefined };
      return { ok: true };
    })();
  }, [registerLocal]);

  const resendCode = useCallback((email: string) => {
    if (!BACKEND_MODE) return resendLocal(email);
    return idn.resendCode(normalizeEmail(email)).then((r) => ({ ok: r.ok, error: r.error, waitS: r.error?.includes('Too many') ? 60 : undefined }));
  }, [resendLocal]);

  const verifyEmail = useCallback((email: string, code: string) => {
    if (!BACKEND_MODE) return verifyLocal(email, code);
    return idn.verifyCode(normalizeEmail(email), code).then((r) => ({ ok: r.ok, error: r.error, expired: false }));
  }, [verifyLocal]);

  const changeSignupEmail = useCallback((oldEmail: string, newEmail: string) => {
    if (BACKEND_MODE) return { ok: false, error: 'To use a different address, go back and start the sign-up again.' };
    const oe = normalizeEmail(oldEmail);
    const ne = normalizeEmail(newEmail);
    if (!isValidEmail(ne)) return { ok: false, error: 'Enter a valid email address.' };
    if (db.users.some((u) => u.email.toLowerCase() === ne)) return { ok: false, error: 'An account with this email already exists.' };
    mutate((dd) => {
      const su = dd.pendingSignups.find((p) => p.email === oe);
      if (!su) return;
      su.email = ne;
      delete dd.security.otp[oe];
      delete dd.security.lastCodeEcho[oe];
      issueOtp(dd, ne, 'signup', su.id);
      secAudit(dd, 'Signup email changed & code re-issued', `${oe} → ${ne}`, 'success');
    });
    return { ok: true };
  }, [db, mutate]);

  const demoMailFor = useCallback((email: string) => {
    const em = normalizeEmail(email);
    const code = db.security.lastCodeEcho[em];
    const rec = db.security.otp[em];
    if (!code || !rec) return null;
    return { code, sentAt: rec.lastSentAt };
  }, [db]);

  const completeSetupLocal = useCallback((input: { address: string; phone: string; logoInitials: string; refPrefix: string; departments: { name: string; code: string }[]; inviteEmails: string[] }) => {
    if (!me) return { ok: false, error: 'Not signed in.' };
    const depCodes = new Set<string>();
    for (const dep of input.departments) {
      const c = dep.code.trim().toUpperCase();
      if (depCodes.has(c)) return { ok: false, error: `Duplicate department code "${c}".` };
      depCodes.add(c);
    }
    mutate((dd) => {
      const o = dd.orgs.find((x) => x.id === me.orgId);
      if (!o) return;
      o.address = input.address.trim();
      o.phone = input.phone.trim();
      o.logoInitials = (input.logoInitials || o.name.slice(0, 2)).toUpperCase().slice(0, 3);
      o.refPrefix = (input.refPrefix || 'ORG').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'ORG';
      o.setupComplete = true;
      const depIds: string[] = [];
      input.departments.forEach((dep) => {
        const did = uid('dep');
        depIds.push(did);
        dd.departments.push({ id: did, orgId: o.id, name: dep.name.trim(), code: dep.code.trim().toUpperCase(), description: '' });
      });
      const admin = dd.users.find((u) => u.id === me.id);
      if (admin && depIds[0]) admin.departmentId = depIds[0];
      const colors = ['#146355', '#9C6B1E', '#3E5C76', '#A8402C', '#2E7D4F'];
      input.inviteEmails.map(normalizeEmail).filter((em) => em && isValidEmail(em) && !dd.users.some((u) => u.orgId === o.id && u.email === em)).forEach((em, i) => {
        dd.users.push({
          id: uid('u'), orgId: o.id,
          name: em.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
          email: em, title: 'Staff', role: 'Staff', departmentId: depIds[i % Math.max(depIds.length, 1)],
          active: true, initials: em.slice(0, 2).toUpperCase(), color: colors[i % colors.length],
          pwdHash: hashSecret('cortexa'), emailVerified: false, pwdChangedAt: new Date().toISOString(),
          aiEnabled: false,
        });
      });
      audit(dd, 'Organisation setup completed', 'organisation', o.name, o.id);
      dd.notifications.unshift({ id: uid('nt'), orgId: o.id, userId: me.id, category: 'System', title: 'Workspace ready', body: `${o.name} is configured. Register your first correspondence to open the institutional register.`, at: new Date().toISOString(), read: false, link: { name: 'dashboard' } });
    });
    toast('Organisation configured — welcome to Cortexa');
    setRoute({ name: 'dashboard' });
    return { ok: true };
  }, [me, mutate, toast]);

  const completeSetup = useCallback((input: { address: string; phone: string; logoInitials: string; refPrefix: string; departments: { name: string; code: string }[]; inviteEmails: string[] }) => {
    if (!BACKEND_MODE) return completeSetupLocal(input);
    return (async () => {
      if (!me || !canUser('manageOrg')) return { ok: false, error: 'Only an administrator can finish organisation set-up.' };
      if (!input.departments.length) return { ok: false, error: 'Add at least one department to finish set-up.' };
      const codes = new Set<string>();
      for (const dep of input.departments) {
        const c = dep.code.trim().toUpperCase();
        if (codes.has(c)) return { ok: false, error: `Duplicate department code "${c}".` };
        codes.add(c);
      }
      const dr = await idn.createDepartments(me.orgId, input.departments);
      if (!dr.ok) return { ok: false, error: dr.error };
      const failed: string[] = [];
      for (const raw of input.inviteEmails.map(normalizeEmail).filter((e) => e && isValidEmail(e))) {
        const ir = await idn.sendInvitation(me.orgId, raw, 'staff', 'Staff', dr.data?.[0]?.id);
        if (!ir.ok) failed.push(raw);
      }
      /* address, phone, logo and reference prefix have no server columns yet: kept for this session only */
      mutate((dd) => {
        const o = dd.orgs.find((x) => x.id === me.orgId);
        if (!o) return;
        o.address = input.address.trim(); o.phone = input.phone.trim();
        o.logoInitials = (input.logoInitials || o.name.slice(0, 2)).toUpperCase().slice(0, 3);
        o.refPrefix = (input.refPrefix || 'ORG').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'ORG';
      });
      await refreshWorkspace();
      mutate((dd) => { const o = dd.orgs.find((x) => x.id === me.orgId); if (o) o.setupComplete = true; });
      toast(failed.length ? `Set up. ${failed.length} invitation(s) could not be recorded: ${failed.join(', ')}` : 'Organisation configured. Welcome to Cortexa', failed.length ? 'error' : 'success');
      setRoute({ name: 'dashboard' });
      return { ok: true };
    })();
  }, [me, canUser, completeSetupLocal, mutate, refreshWorkspace, toast]);

  /* ── account security ── */

  const changePassword = useCallback((current: string, next: string) => {
    if (!me) return { ok: false, error: 'Not signed in.' };
    if (BACKEND_MODE) {
      /* the server is the only record of a real password; the local copy used by the demo plays no part */
      const rule = checkPassword(next);
      if (!rule.ok) return { ok: false, error: rule.reason ?? 'Choose a stronger password.' };
      if (next === current) return { ok: false, error: 'Choose a password that differs from the current one.' };
      return idn.changePassword(me.email, current, next).then((r) => {
        if (r.ok) toast('Password changed. Other sessions were signed out.');
        return { ok: r.ok, error: r.error };
      });
    }
    if (!verifySecret(current, me.pwdHash ?? hashSecret('cortexa'))) return { ok: false, error: 'Current password is incorrect.' };
    const pw = checkPassword(next);
    if (!pw.ok) return { ok: false, error: pw.reason ?? 'Choose a stronger password.' };
    mutate((dd) => {
      const u = dd.users.find((x) => x.id === me.id && x.orgId === me.orgId);
      if (!u) return;
      u.pwdHash = hashSecret(next);
      u.pwdChangedAt = new Date().toISOString();
      /* invalidate every other session on password change */
      const keep = dd.session.sessionId;
      dd.sessions = dd.sessions.filter((s) => s.id === keep);
      secAudit(dd, 'Password changed — other sessions revoked', `${u.name} · ${deviceLabel()}`, 'success', u);
      dd.notifications.unshift({ id: uid('nt'), orgId: u.orgId, userId: u.id, category: 'System', title: 'Security notice', body: 'Your password was changed and other active sessions were signed out.', at: new Date().toISOString(), read: false });
    });
    toast('Password changed — other sessions signed out');
    return { ok: true };
  }, [me, mutate, toast]);

  const updateProfile = useCallback(async (patch: Partial<Pick<User, 'name' | 'title' | 'phone' | 'country'>>): Promise<{ ok: boolean; error?: string }> => {
    /* On the real backend the server is the record. Name, telephone and country are saved there first; the job title is set by the administrator. */
    if (BACKEND_MODE) {
      const r = await idn.saveMyProfile({ name: patch.name, phone: patch.phone ?? '', country: patch.country });
      if (!r.ok) { toast(r.error ?? 'Could not save your details.', 'error'); return { ok: false, error: r.error }; }
      const { title: _t, ...rest } = patch; void _t; patch = rest;
    }
    mutate((dd) => {
      const u = dd.users.find((x) => x.id === me?.id && x.orgId === me?.orgId);
      if (!u) return;
      Object.assign(u, patch);
      u.initials = u.name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
      audit(dd, 'Updated profile', 'user', u.name, u.id);
    });
    toast('Profile saved');
    return { ok: true };
  }, [me, mutate, toast]);

  const mySessions = useMemo(
    () => db.sessions.filter((s) => s.userId === me?.id).sort((a, b) => b.lastSeen - a.lastSeen),
    [db.sessions, me],
  );

  const revokeSession = useCallback((id: string) => {
    mutate((dd) => {
      const s = dd.sessions.find((x) => x.id === id && x.userId === me?.id);
      if (!s) return;
      dd.sessions = dd.sessions.filter((x) => x.id !== id);
      secAudit(dd, 'Session revoked', `${s.device} · ${s.ip}`, 'success', me);
    });
    toast('Session revoked', 'info');
  }, [me, mutate, toast]);

  const revokeOtherSessions = useCallback(() => {
    mutate((dd) => {
      const keep = dd.session.sessionId;
      const removed = dd.sessions.filter((s) => s.userId === me?.id && s.id !== keep).length;
      dd.sessions = dd.sessions.filter((s) => !(s.userId === me?.id && s.id !== keep));
      secAudit(dd, `Signed out ${removed} other session${removed === 1 ? '' : 's'}`, `${me?.name} · ${deviceLabel()}`, 'success', me);
    });
    toast('Signed out of all other sessions', 'info');
  }, [me, mutate, toast]);

  const touchSession = useCallback(() => {
    const sid = db.session.sessionId;
    if (!sid) return;
    const s = db.sessions.find((x) => x.id === sid);
    if (!s) return;
    if (Date.now() - s.lastSeen < 20000) return; // throttle writes
    mutate((dd) => {
      const cur = dd.sessions.find((x) => x.id === sid);
      if (cur) cur.lastSeen = Date.now();
    });
  }, [db, mutate]);

  /* session expiry enforcement — idle timeout + absolute lifetime.
     Checked on boot and every 30s; expired sessions are revoked with a
     security-audit entry and the user is returned to sign-in.            */
  useEffect(() => {
    const check = () => {
      const sid = db.session.sessionId;
      const uId = db.session.userId;
      if (!sid || !uId) return;
      const s = db.sessions.find((x) => x.id === sid);
      if (!s) return;
      const now = Date.now();
      const idleOut = now - s.lastSeen > SESSION_IDLE_MS;
      const absOut = now - s.createdAt > SESSION_ABS_MS;
      if (idleOut || absOut) {
        mutate((dd) => {
          const u = dd.users.find((x) => x.id === uId);
          secAudit(dd, 'Session expired', `${u?.email ?? 'user'} — ${idleOut ? 'idle timeout' : 'absolute lifetime reached'}`, 'denied');
          dd.session.userId = null;
          dd.session.sessionId = null;
        });
        toast('Your session expired — please sign in again.', 'info');
      }
      /* NB: no keep-alive here — activity touches come only from real user
         input (shell pointerdown/keydown), otherwise idle expiry would never fire */
    };
    check();
    const t = window.setInterval(check, 30000);
    return () => window.clearInterval(t);
  }, [db, mutate, toast]);

  const securityLog = useMemo(
    () => db.audit.filter((a) => a.recordType === 'security' && (!me || a.orgId === me.orgId || a.orgId === '')).slice(0, 30),
    [db.audit, me],
  );

  const logEvent = useCallback((action: string, recordType: string, target: string) => {
    mutate((dd) => { audit(dd, action, recordType, target); });
  }, [mutate]);

  /* ── correspondence ── */

  const registerCorrespondence = useCallback((input: Partial<Correspondence> & Pick<Correspondence, 'direction' | 'subject' | 'type'>) => {
    if (!canUser('register')) { toast('Your role cannot register correspondence.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await corrsvc.register(me!.orgId, input);
        await reloadWork();
        if (!r.ok || !r.data) { toast(r.error ?? 'The item could not be registered.', 'error'); return null; }
        toast(`${r.data.ref} registered`);
        return dbRef.current.correspondence.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    let created: Correspondence | null = null;
    mutate((dd) => {
      const dept = dd.departments.find((x) => x.id === input.departmentId);
      const code = input.direction === 'outgoing' ? 'OUT' : dept?.code ?? 'ADM';
      const kind = input.direction === 'outgoing' ? 'OUT' : 'IN';
      const c: Correspondence = {
        id: uid('cr'), orgId: me!.orgId, ref: refNext(dd, kind, code),
        direction: input.direction, dateReceived: new Date().toISOString(),
        recipient: input.recipient ?? 'The Secretariat', subject: input.subject, type: input.type,
        priority: input.priority ?? 'Routine', security: input.security ?? 'Internal',
        status: input.status ?? (input.direction === 'incoming' ? 'Registered' : 'Draft' as CorrStatus),
        responseRequired: input.responseRequired ?? false, notes: input.notes ?? '',
        attachments: input.attachments ?? [], departmentId: input.departmentId,
        externalRef: input.externalRef, dateOfLetter: input.dateOfLetter ?? new Date().toISOString(),
        sender: input.sender, senderOrg: input.senderOrg, assignedTo: input.assignedTo,
        responseDeadline: input.responseDeadline, responseStatus: input.type === 'Invitation' ? input.responseStatus ?? 'Pending' : undefined,
        matterId: input.matterId, dispatchMethod: input.dispatchMethod, dispatchDate: input.dispatchDate,
        deliveryStatus: input.deliveryStatus ?? (input.direction === 'outgoing' ? 'Draft' : undefined),
        authorId: input.authorId ?? me!.id, approverId: input.approverId, relatedCorrId: input.relatedCorrId,
        ocrText: input.ocrText, archived: false,
      } as Correspondence;
      if (input.direction === 'incoming' && (c.status as string) === 'Draft') c.status = 'Registered';
      dd.correspondence.unshift(c);
      created = c;
      audit(dd, input.direction === 'incoming' ? 'Registered incoming correspondence' : 'Created outgoing correspondence', 'correspondence', c.subject, c.id);
      if (c.assignedTo && c.assignedTo !== me!.id) {
        notify(dd, c.assignedTo, 'Correspondence', 'Correspondence assigned to you', `${c.ref} — ${c.subject}`, { name: 'correspondence', id: c.id });
      }
      if (input.matterId) matterEvent(dd, input.matterId, `${input.direction === 'incoming' ? 'Correspondence received' : 'Outgoing correspondence'} — ${c.subject}`, 'correspondence');
    });
    if (created) {
      if (offlineDraft('correspondence', (created as Correspondence).subject)) toast('Saved on this device (demonstration data is not sent anywhere)', 'info');
      else toast(`${(created as Correspondence).ref} registered`);
    }
    return created;
  }, [canUser, mutate, me, toast, reloadWork]);

  const updateCorrespondence = useCallback((id: string, patch: Partial<Correspondence>, label = 'Updated correspondence', notifyUserId?: string, notifyMsg?: string) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.correspondence.find((x) => x.id === id);
      if (!cur) { toast('That item is not available to you.', 'error'); return; }
      void workAction(() => corrsvc.update(cur, patch));      // the server notifies the officer; no local notification is made
      return;
    }
    if (!own(db, db.correspondence, id)) { logDenied('correspondence', id); return; }
    mutate((dd) => {
      const c = own(dd, dd.correspondence, id);
      if (!c) return;
      Object.assign(c, patch);
      audit(dd, label, 'correspondence', c.subject, c.id);
      if (notifyUserId && notifyMsg) notify(dd, notifyUserId, 'Correspondence', label, notifyMsg, { name: 'correspondence', id });
    });
  }, [mutate, toast, workAction]);

  const respondCorrespondence = useCallback((id: string, fields: { subject: string; recipient: string; recipientOrg?: string; method: Correspondence['dispatchMethod']; notes?: string }) => {
    if (!canUser('respond')) { toast('Your role cannot dispatch responses.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await corrsvc.respond(id, fields);
        await reloadWork();
        if (!r.ok || !r.data) { toast(r.error ?? 'The response could not be dispatched.', 'error'); return null; }
        toast(`Response ${r.data.ref} dispatched`);
        return dbRef.current.correspondence.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    let out: Correspondence | null = null;
    if (!own(db, db.correspondence, id)) { logDenied('correspondence', id); return null; }
    mutate((dd) => {
      const src = own(dd, dd.correspondence, id);
      if (!src) return;
      const c: Correspondence = {
        id: uid('cr'), orgId: me!.orgId, ref: refNext(dd, 'OUT', 'OUT'),
        direction: 'outgoing', dateReceived: new Date().toISOString(), dateOfLetter: new Date().toISOString(),
        recipient: fields.recipient, recipientOrg: fields.recipientOrg, subject: fields.subject,
        type: src.type === 'Invitation' ? 'Letter' : src.type, departmentId: src.departmentId,
        authorId: me!.id, approverId: me!.id, priority: src.priority, security: src.security,
        responseRequired: false, status: 'Responded', notes: fields.notes ?? '',
        attachments: [], relatedCorrId: src.id, matterId: src.matterId,
        dispatchMethod: fields.method, dispatchDate: new Date().toISOString(), deliveryStatus: 'Dispatched', archived: false,
      };
      dd.correspondence.unshift(c);
      src.status = 'Responded';
      out = c;
      audit(dd, 'Dispatched response', 'correspondence', `${c.ref} in reply to ${src.ref}`, c.id);
      if (src.matterId) matterEvent(dd, src.matterId, `Response dispatched — ${fields.subject}`, 'correspondence');
    });
    if (out) toast(`Response ${ (out as Correspondence).ref } dispatched`);
    return out;
  }, [canUser, mutate, me, toast, reloadWork]);

  /* ── documents ── */

  const addDocument = useCallback((input: Partial<DocumentRecord> & Pick<DocumentRecord, 'title' | 'category' | 'fileName'> & { file?: File }): MaybeP<DocumentRecord | null> => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await docsvc.createDocument(me!.orgId, {
          title: input.title, category: input.category, departmentId: input.departmentId, security: input.security ?? 'Internal',
          body: input.body, file: input.file,
        });
        if (!r.ok || !r.data) { toast(r.error ?? 'The document could not be registered.', 'error'); await reloadDocuments(); return null; }
        await reloadDocuments();
        toast(`${r.data.fileNumber} · ${input.title} registered`);
        return dbRef.current.documents.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    /* server-layer upload validation — never trust the client-supplied filename */
    const safeName = sanitizeFilename(input.fileName);
    const ext = (safeName.split('.').pop() ?? '').toLowerCase();
    const ALLOWED = [...(input.editorContent ? ['json'] : []), 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'tiff', 'tif', 'txt', 'csv'];
    if (!ALLOWED.includes(ext)) { toast(`"${ext || 'unknown'}" files are not accepted by the records vault.`, 'error'); return null; }
    if ((input.sizeKb ?? 0) > 15 * 1024) { toast('File exceeds the 15 MB institutional upload limit.', 'error'); return null; }
    let created: DocumentRecord | null = null;
    mutate((dd) => {
      const dept = dd.departments.find((x) => x.id === input.departmentId && x.orgId === me!.orgId);
      const rec: DocumentRecord = {
        id: uid('doc'), orgId: me!.orgId, fileNumber: refNext(dd, 'DOC', dept?.code ?? 'GEN'),
        title: input.title, category: input.category, departmentId: input.departmentId,
        ownerId: me!.id, security: input.security ?? 'Internal',
        status: input.status ?? (input.category === 'Memo' ? 'Draft' : 'Approved'),
        fileName: safeName, storageKey: storageKey(me!.orgId, ext),
        sizeKb: input.sizeKb ?? 240, mime: input.mime ?? 'application/pdf',
        versions: [{ version: '1.0', authorId: me!.id, at: new Date().toISOString(), note: input.versions?.[0]?.note ?? 'Registered copy', fileName: input.fileName, sizeKb: input.sizeKb ?? 240 }],
        body: input.body, editorContent: input.editorContent, ocr: input.ocr ?? false, matterId: input.matterId,
        retention: 'Active', archived: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      dd.documents.unshift(rec);
      created = rec;
      audit(dd, input.ocr ? 'Uploaded scanned document (OCR indexed)' : 'Uploaded document', 'document', rec.title, rec.id);
      if (input.matterId) matterEvent(dd, input.matterId, `Document uploaded — ${rec.title}`, 'document');
    });
    if (created) {
      if (offlineDraft('document', input.title)) toast('Saved on this device (demonstration data is not sent anywhere)', 'info');
      else toast(`${(created as DocumentRecord).fileNumber} · ${input.title} uploaded`);
    }
    return created;
  }, [canUser, mutate, me, toast, reloadDocuments]);

  /* Runs one server action on a document, reloads the register, and tells the person plainly what happened. */
  const docAction = useCallback((run: () => Promise<{ ok: boolean; error?: string }>, okMsg?: string) => {
    void run().then(async (r) => {
      await reloadDocuments();
      if (!r.ok) toast(r.error ?? 'That could not be done.', 'error');
      else if (okMsg) toast(okMsg);
    });
  }, [reloadDocuments, toast]);
  const srvDoc = (id: string) => dbRef.current.documents.find((x) => x.id === id) as docsvc.ServerDoc | undefined;

  const docDownload = useCallback(async (docId: string, version?: string) => {
    const sd = srvDoc(docId);
    if (!sd) return;
    const vid = version ? sd.versionIds[version] : sd.currentVersionId;
    if (!vid || !sd.storageKey) { toast('This record has no stored file. Its text can be copied from the record.', 'info'); return; }
    const r = await docsvc.downloadUrl(vid);
    if (!r.ok || !r.data) { toast(r.error ?? 'The download could not be prepared.', 'error'); return; }
    const a = document.createElement('a');
    a.href = r.data.url; a.download = r.data.fileName; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    toast('Download started. It has been recorded in the audit trail.', 'info');
  }, [toast]);

  /* ── Stage 9B: offline copies ── */
  const [offlineCopies, setOfflineCopies] = useState<VaultMeta[]>([]);
  const [offlinePolicy, setOfflinePolicy] = useState<offdocs.OfflinePolicy | null>(null);
  const refreshCopies = useCallback(async () => {
    const uid = dbRef.current.session.userId; const oid = dbRef.current.orgs[0]?.id;
    if (!BACKEND_MODE || !uid || !oid) { setOfflineCopies([]); return; }
    setOfflineCopies(await vaultList(uid, oid));
  }, []);
  /** Applies the organisation's policy to what is already on this device, and drops copies of documents this person can no longer see. */
  const enforceCopies = useCallback(async (visible: Map<string, string> | null) => {
    const uid = dbRef.current.session.userId; const oid = dbRef.current.orgs[0]?.id;
    if (!BACKEND_MODE || !uid || !oid) return;
    const pol = await offdocs.getPolicy(oid);
    if (pol.ok && pol.data) setOfflinePolicy(pol.data);
    const have = await vaultList(uid, oid);
    for (const c of offdocs.copiesToDrop(have, pol.ok && pol.data ? pol.data : null, visible)) await offdocs.dropCopy(oid, c.docId);
    await refreshCopies();
  }, [refreshCopies]);
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || !activeOrgId) return;
    const visible = new Map(db.documents.map((d) => [d.id, d.security as string]));
    void enforceCopies(docsLoadedRef.current === activeOrgId ? visible : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authState.status, activeOrgId, db.documents]);
  /* Keep a sealed snapshot fresh, so the app can open without a connection. Only data the server has just confirmed is saved
     (never a snapshot of an offline start), the document list follows the organisation's offline policy, and bodies are left out. */
  useEffect(() => {
    if (!BACKEND_MODE || authState.status !== 'in' || offlineStart || !activeOrgId || !activeUserId || !netOnline) return;
    const t = window.setTimeout(() => {
      const d = dbRef.current; const org = d.orgs[0]; if (!org || org.id !== activeOrgId) return;
      const allow = offlinePolicy?.enabled ? offlinePolicy : null;
      const docs = allow && docsLoadedRef.current === activeOrgId
        ? d.documents.filter((x) => offdocs.securityRank(x.security) <= offdocs.securityRank(allow.maxSecurity)).map((x) => ({ ...x, body: undefined, minutes: [], shares: [], lock: null }))
        : [];
      const days = offlinePolicy?.expiryDays ?? 14;
      void snapSave(activeUserId, activeOrgId, {
        orgs: [org], users: d.users, departments: d.departments, tasks: d.tasks.filter((x) => !x.syncState), notes: (d.notes ?? []).filter((x) => !x.syncState),
        notifications: d.notifications.slice(0, 100), meetings: d.meetings, announcements: d.announcements, documents: docs,
        comments: d.comments.filter((x) => x.targetType === 'task' && !x.syncState),
      }, Date.now() + days * 86400000);
    }, 4000);
    return () => window.clearTimeout(t);
  }, [authState.status, offlineStart, activeOrgId, activeUserId, netOnline, offlinePolicy, db.tasks, db.notes, db.notifications, db.meetings, db.announcements, db.documents, db.users, db.departments]);
  /* When the connection returns after an offline start: refresh the session, load the real workspace, and only then drop the notice. */
  useEffect(() => {
    if (!BACKEND_MODE || !offlineStart || !netOnline) return;
    let alive = true;
    void (async () => {
      const sess = await idn.currentSession();
      if (!alive || !sess) return;
      const r = await idn.loadWorkspace(sess.user.id, (sess.user.email ?? '').toLowerCase(), dbRef.current.orgs[0]?.id);
      if (!alive || !r.ok || !r.data) return;
      applyWorkspace(r.data); setOfflineStart(null);
      void reloadWork(); void reloadDocuments();
    })();
    return () => { alive = false; };
  }, [offlineStart, netOnline, applyWorkspace, reloadWork, reloadDocuments]);
  const saveOffline = useCallback(async (docId: string) => {
    const sd = srvDoc(docId); const uid = dbRef.current.session.userId; const oid = dbRef.current.orgs[0]?.id;
    if (!sd || !uid || !oid) return;
    if (!sd.currentVersionId || !sd.storageKey) { toast('This record has no stored file. Only stored files can be kept offline.', 'info'); return; }
    const r = await offdocs.takeCopy(uid, oid, sd.currentVersionId);
    if (!r.ok) { toast(r.error ?? 'An offline copy could not be made.', 'error'); return; }
    await refreshCopies();
    toast(`Available offline until ${new Date(r.data!.expiresAt).toLocaleDateString()}. Your organisation can remove it sooner.`, 'success');
  }, [refreshCopies, toast]);
  const removeOffline = useCallback(async (docId: string) => {
    const oid = dbRef.current.orgs[0]?.id; if (!oid) return;
    await offdocs.dropCopy(oid, docId); await refreshCopies();
    toast('Offline copy removed. The record in the register is untouched.', 'info');
  }, [refreshCopies, toast]);
  const openOffline = useCallback(async (docId: string) => {
    const uid = dbRef.current.session.userId; const oid = dbRef.current.orgs[0]?.id; if (!uid || !oid) return;
    const r = await offdocs.openCopy(uid, oid, docId);
    if (!r) { toast('The offline copy is no longer available on this device.', 'error'); await refreshCopies(); return; }
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement('a'); a.href = url; a.download = r.meta.fileName; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }, [refreshCopies, toast]);
  const savePolicy = useCallback(async (p: offdocs.OfflinePolicy) => {
    const oid = dbRef.current.orgs[0]?.id; if (!oid) return false;
    const r = await offdocs.setPolicy(oid, p);
    if (!r.ok) { toast(r.error ?? 'The policy could not be saved.', 'error'); return false; }
    setOfflinePolicy(p); toast('Offline policy saved. Devices apply it the next time they connect.', 'success');
    await enforceCopies(null); return true;
  }, [enforceCopies, toast]);

  const beginExternalEdit = useCallback(async (docId: string) => {
    const sd = srvDoc(docId);
    if (!BACKEND_MODE || !sd || !sd.currentVersionId || !sd.storageKey) return { ok: false, error: 'This record has no stored file to edit.' };
    const l = await docsvc.lock(docId);
    if (!l.ok) { await reloadDocuments(); return { ok: false, error: l.error }; }
    try {
      const d = await docsvc.downloadUrl(sd.currentVersionId);
      if (!d.ok || !d.data) throw new Error(d.error ?? 'The file could not be prepared.');
      const blob = await xedit.fetchBlob(d.data.url);
      const copy = await xedit.saveLocalCopy(blob, d.data.fileName);
      if (!copy) { await docsvc.unlock(docId); await reloadDocuments(); return { ok: true, copy: null }; }
      await reloadDocuments();
      return { ok: true, copy };
    } catch (e) {
      await docsvc.unlock(docId);
      await reloadDocuments();
      return { ok: false, error: (e as Error).message || 'The file could not be prepared.' };
    }
  }, [reloadDocuments]);

  const finishExternalEdit = useCallback(async (docId: string, file: File, note: string) => {
    await reloadDocuments();
    const sd = srvDoc(docId);
    if (!sd) return { ok: false, error: 'That document is no longer available to you.' };
    const r = await docsvc.addVersion(sd, note, file);
    if (!r.ok) { await reloadDocuments(); return { ok: false, error: r.error }; }
    await docsvc.unlock(docId);
    await reloadDocuments();
    toast('Your edited file is back in CORTEXA as a new version');
    return { ok: true };
  }, [reloadDocuments, toast]);

  const addServerVersion = useCallback(async (docId: string, file: File, note: string) => {
    await reloadDocuments();
    const sd = srvDoc(docId);
    if (!sd) return { ok: false, error: 'That document is no longer available to you.' };
    const r = await docsvc.addVersion(sd, note, file);
    await reloadDocuments();
    if (!r.ok) return { ok: false, error: r.error };
    toast('The file is now a new version of this document');
    return { ok: true };
  }, [reloadDocuments, toast]);

  /* CORTEXA Word saves against the row version the editor opened, so a colleague's newer work is never overwritten. */
  const saveEditorVersion = useCallback(async (docId: string, input: { expectedRowVersion: number; title: string; file: File; content: string; text: string; note: string }) => {
    if (!canUser('create')) return { ok: false, error: 'Your role is read-only.' };
    if (BACKEND_MODE) {
      const sd = srvDoc(docId);
      if (!sd) return { ok: false, error: 'That document is no longer available to you.' };
      const r = await docsvc.addVersion({ ...sd, rowVersion: input.expectedRowVersion }, input.note, input.file, input.text);
      if (!r.ok) { await reloadDocuments(); return { ok: false, error: r.error }; }
      let rowVersion = input.expectedRowVersion + 1;
      if (input.title !== sd.title) {
        const m = await docsvc.updateMeta({ ...sd, rowVersion }, { title: input.title });
        if (m.ok) rowVersion += 1;
      }
      await reloadDocuments();
      return { ok: true, rowVersion };
    }
    if (!own(dbRef.current, dbRef.current.documents, docId)) return { ok: false, error: 'That document is not available to you.' };
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      const last = rec.versions[rec.versions.length - 1];
      const label = (parseFloat(last?.version ?? '0.9') + 0.1).toFixed(1);
      const sizeKb = Math.max(1, Math.ceil(input.file.size / 1024));
      rec.versions.push({ version: label, authorId: me!.id, at: new Date().toISOString(), note: input.note, fileName: input.file.name, sizeKb });
      Object.assign(rec, { title: input.title, fileName: input.file.name, mime: input.file.type, sizeKb, body: input.text, editorContent: input.content, updatedAt: new Date().toISOString() });
      audit(dd, `Saved in CORTEXA Word (v${label})`, 'document', rec.title, rec.id);
    });
    return { ok: true };
  }, [canUser, mutate, me, reloadDocuments]);

  const abandonExternalEdit = useCallback(async (docId: string) => {
    await docsvc.unlock(docId);
    await reloadDocuments();
  }, [reloadDocuments]);

  const renewEditLock = useCallback(async (docId: string) => { await docsvc.lock(docId); }, []);

  const addDocumentVersion = useCallback((docId: string, input: { fileName?: string; sizeKb?: number; note: string; body?: string; file?: File }) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) {
      const sd = dbRef.current.documents.find((x) => x.id === docId) as docsvc.ServerDoc | undefined;
      if (!sd) return;
      void docsvc.addVersion(sd, input.note, input.file, input.body).then(async (r) => {
        await reloadDocuments();
        toast(r.ok ? 'New version recorded' : r.error ?? 'The version could not be recorded.', r.ok ? 'success' : 'error');
      });
      return;
    }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      const last = rec.versions[rec.versions.length - 1];
      const nv = (parseFloat(last.version) + 0.1).toFixed(1);
      rec.versions.push({ version: nv, authorId: me!.id, at: new Date().toISOString(), note: input.note, fileName: input.fileName ?? rec.fileName, sizeKb: input.sizeKb ?? rec.sizeKb });
      rec.fileName = input.fileName ?? rec.fileName;
      rec.sizeKb = input.sizeKb ?? rec.sizeKb;
      if (input.body) rec.body = input.body;
      rec.updatedAt = new Date().toISOString();
      if (rec.status === 'Draft') rec.status = 'In Review';
      audit(dd, `Uploaded new version (v${nv})`, 'document', rec.title, rec.id);
      if (rec.matterId) matterEvent(dd, rec.matterId, `New document version v${nv} — ${rec.title}`, 'document');
    });
    toast('New version recorded');
  }, [mutate, me, toast, db, reloadDocuments]);

  const updateDocument = useCallback((id: string, patch: Partial<DocumentRecord>, label = 'Updated document metadata') => {
    if (!own(db, db.documents, id)) { logDenied('document', id); return; }
    if (BACKEND_MODE) {
      const sd = srvDoc(id);
      if (!sd) return;
      docAction(() => docsvc.updateMeta(sd, { title: patch.title, category: patch.category, security: patch.security, tags: patch.tags, retention: patch.retention,
        departmentId: 'departmentId' in patch ? (patch.departmentId ?? null) : undefined }));
      return;
    }
    mutate((dd) => {
      const rec = own(dd, dd.documents, id);
      if (!rec) return;
      Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
      audit(dd, label, 'document', rec.title, rec.id);
    });
  }, [mutate, db, docAction]);

  /* ── tagging ── */
  const addDocTag = useCallback((docId: string, tag: string) => {
    const t = tag.trim().toLowerCase();
    if (!t) return;
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) {
      const sd = srvDoc(docId);
      if (sd) docAction(() => docsvc.updateMeta(sd, { tags: Array.from(new Set([...(sd.tags ?? []), t])).slice(0, 20) }));
      return;
    }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      rec.tags = Array.from(new Set([...(rec.tags ?? []), t]));
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Tagged document "${t}"`, 'document', rec.title, rec.id);
    });
  }, [mutate, db, docAction]);

  const removeDocTag = useCallback((docId: string, tag: string) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) {
      const sd = srvDoc(docId);
      if (sd) docAction(() => docsvc.updateMeta(sd, { tags: (sd.tags ?? []).filter((x) => x !== tag) }));
      return;
    }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      rec.tags = (rec.tags ?? []).filter((x) => x !== tag);
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Removed tag "${tag}"`, 'document', rec.title, rec.id);
    });
  }, [mutate, db, docAction]);

  /* ── edit locking ── */
  const lockDocument = useCallback((docId: string) => {
    if (!me) return;
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) { docAction(() => docsvc.lock(docId), 'Document locked for 30 minutes. Others can view but not edit.'); return; }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      rec.lock = { userId: me.id, userName: me.name, at: new Date().toISOString() };
      rec.updatedAt = new Date().toISOString();
      audit(dd, 'Locked document for editing', 'document', rec.title, rec.id);
    });
    toast('Document locked — others can view but not edit');
  }, [mutate, me, toast, db, docAction]);

  const unlockDocument = useCallback((docId: string) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) { docAction(() => docsvc.unlock(docId), 'Edit lock released'); return; }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      rec.lock = null;
      rec.updatedAt = new Date().toISOString();
      audit(dd, 'Released edit lock', 'document', rec.title, rec.id);
    });
    toast('Edit lock released');
  }, [mutate, toast, db, docAction]);

  /* ── sharing within the organisation ── */
  const shareDocument = useCallback((docId: string, share: { userId?: string; departmentId?: string; name: string }) => {
    if (!me) return;
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) { docAction(() => docsvc.share(docId, share.userId, share.departmentId), `Shared with ${share.name}`); return; }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      rec.shares = [
        ...(rec.shares ?? []).filter((s) => s.userId !== share.userId || !share.userId),
        { id: uid('shr'), userId: share.userId, departmentId: share.departmentId, name: share.name, grantedBy: me.name, at: new Date().toISOString() },
      ];
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Shared document with ${share.name}`, 'document', rec.title, rec.id);
      if (share.userId && share.userId !== me.id) {
        notify(dd, share.userId, 'System', 'A document was shared with you', `${rec.title} — shared by ${me.name}`, { name: 'documents', id: rec.id });
      }
    });
    toast(`Shared with ${share.name}`);
  }, [mutate, me, toast, db, docAction]);

  const unshareDocument = useCallback((docId: string, shareId: string) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) { docAction(() => docsvc.unshare(shareId), 'Share revoked'); return; }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      const gone = (rec.shares ?? []).find((s) => s.id === shareId);
      rec.shares = (rec.shares ?? []).filter((s) => s.id !== shareId);
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Revoked share${gone ? ` from ${gone.name}` : ''}`, 'document', rec.title, rec.id);
    });
    toast('Share revoked');
  }, [mutate, toast, db, docAction]);

  /* ── compression ── */
  const compressDocument = useCallback((docId: string) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) { toast('Compression of stored files is not available yet.', 'info'); return; }
    let saved = 0;
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      if (rec.originalKb) return; /* already optimised */
      const original = rec.sizeKb;
      /* large files compress more aggressively; small files barely change */
      const ratio = original > 2048 ? 0.38 : original > 512 ? 0.55 : 0.8;
      rec.originalKb = original;
      rec.sizeKb = Math.max(8, Math.round(original * ratio));
      saved = original - rec.sizeKb;
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Compressed document (saved ${saved} KB)`, 'document', rec.title, rec.id);
    });
    if (saved > 0) toast(`Compressed — saved ${saved} KB`, 'success');
    else toast('Already optimised', 'info');
  }, [mutate, toast]);

  /* ── secure (password-gated) deletion of sensitive files ── */
  const secureDeleteDocument = useCallback((docId: string, password: string): MaybeP<{ ok: boolean; error?: string }> => {
    if (!me) return { ok: false, error: 'Not signed in.' };
    if (BACKEND_MODE) {
      return (async () => {
        const re = await idn.signIn(me.email, password);                 // password check by the authentication service
        if (!re.ok) return { ok: false, error: 'Incorrect password. The document was not removed.' };
        const r = await docsvc.remove(docId);
        await reloadDocuments();
        if (!r.ok) return { ok: false, error: r.error };
        toast('Document removed from the register. Its history is retained in the audit trail.');
        return { ok: true };
      })();
    }
    if (!verifySecret(password, me.pwdHash ?? hashSecret('cortexa'))) {
      /* record the blocked attempt without touching live React state */
      mutate((dd) => { secAudit(dd, 'Secure delete blocked — incorrect password', `${me.name} attempted to delete a sensitive file`, 'denied', me); });
      return { ok: false, error: 'Incorrect password. The file was not deleted.' };
    }
    const rec = db.documents.find((x) => x.id === docId && x.orgId === me.orgId);
    if (!rec) return { ok: false, error: 'File not found.' };
    mutate((dd) => {
      dd.documents = dd.documents.filter((x) => x.id !== docId);
      secAudit(dd, `Secure-deleted sensitive file "${rec.title}"`, `${me.name} · password verified`, 'success', me);
      audit(dd, 'Secure-deleted sensitive file (password verified)', 'document', rec.title, rec.id);
    });
    toast('File securely deleted and logged to the audit trail');
    return { ok: true };
  }, [db, me, mutate, toast, reloadDocuments]);

  const restoreVersion = useCallback((docId: string, version: string) => {
    if (!own(db, db.documents, docId)) { logDenied('document', docId); return; }
    if (BACKEND_MODE) {
      const sd = srvDoc(docId);
      if (sd) docAction(() => docsvc.restoreVersion(sd, version), `Restored to version ${version} as a new version`);
      return;
    }
    mutate((dd) => {
      const rec = own(dd, dd.documents, docId);
      if (!rec) return;
      const v = rec.versions.find((x) => x.version === version);
      if (!v) return;
      const nv = (parseFloat(rec.versions[rec.versions.length - 1].version) + 0.1).toFixed(1);
      rec.versions.push({ version: nv, authorId: me!.id, at: new Date().toISOString(), note: `Restored from v${version}`, fileName: v.fileName, sizeKb: v.sizeKb });
      rec.fileName = v.fileName;
      rec.updatedAt = new Date().toISOString();
      audit(dd, `Restored document to v${version}`, 'document', rec.title, rec.id);
    });
    toast(`Restored to version ${version}`);
  }, [mutate, me, toast, db, docAction]);

  /* Digital minuting. One entry appended to the document's trail. A minute
     that names a recipient forwards the document: the holder (routeToUserId)
     changes, the recipient is notified and the move is audited. All checks
     below mirror what the server must enforce (RLS plus an RPC) later. */
  const minuteDocument = useCallback((docId: string, input: { kind: MinuteKind; text: string; toUserId?: string; dueDate?: string; urgent?: boolean; attachments?: MinuteAttachment[] }) => {
    if (!me) return { ok: false, error: 'Sign in again to continue.' };
    if (!canUser('create')) return { ok: false, error: 'Your role is read-only and cannot minute documents.' };
    const text = input.text.trim();
    if (!text) return { ok: false, error: 'Write the minute before saving.' };
    if (text.length > 4000) return { ok: false, error: 'A minute is limited to 4,000 characters.' };
    if (BACKEND_MODE) {
      return (async () => {
        const r = await docsvc.minute(docId, { kind: input.kind, text, toUserId: input.toUserId, dueDate: input.dueDate, urgent: input.urgent });
        await reloadDocuments();
        if (!r.ok) return { ok: false, error: r.error ?? 'The minute could not be saved.' };
        const to = dbRef.current.users.find((u) => u.id === input.toUserId);
        toast(to ? `Forwarded to ${to.name}` : 'Minute recorded');
        return { ok: true };
      })();
    }
    const doc = dbRef.current.documents.find((x) => x.id === docId && x.orgId === me.orgId);
    if (!doc || !canSee(me, doc.security)) return { ok: false, error: 'You do not have access to this document.' };
    if (doc.lock && doc.lock.userId !== me.id) return { ok: false, error: `${doc.lock.userName} holds the edit lock on this file.` };
    const needsTo = input.kind === 'Instruction' || input.kind === 'Returned';
    let target: User | undefined;
    if (input.toUserId) {
      target = dbRef.current.users.find((u) => u.id === input.toUserId && u.orgId === me.orgId && u.active);
      if (!target) return { ok: false, error: 'That officer is not an active member of this organisation.' };
      if (target.id === me.id) return { ok: false, error: 'Choose a different officer to forward to.' };
      if (!canSee(target, doc.security)) return { ok: false, error: `${target.name} is not cleared for ${doc.security} documents.` };
    } else if (needsTo) return { ok: false, error: 'Choose the officer this goes to.' };
    mutate((dd) => {
      const rec = dd.documents.find((x) => x.id === docId);
      if (!rec) return;
      const at = new Date().toISOString();
      const entry: MinuteEntry = {
        id: uid('mn'), kind: input.kind, authorId: me.id, authorName: me.name, authorTitle: me.title,
        toUserId: target?.id, toUserName: target?.name, text,
        dueDate: input.kind === 'Instruction' ? input.dueDate || undefined : undefined,
        urgent: input.urgent || undefined,
        attachments: input.attachments?.length ? input.attachments.slice(0, 8) : undefined, at,
      };
      rec.minutes = [...(rec.minutes ?? []), entry];
      if (target) rec.routeToUserId = target.id;
      if (input.kind === 'Closed') rec.routeToUserId = undefined;
      if (input.kind === 'Instruction' && rec.status === 'Draft') rec.status = 'In Review';
      rec.updatedAt = at;
      const verb = input.kind === 'Closed' ? 'Closed minuting on' : target ? `${input.kind === 'Instruction' ? 'Minuted and forwarded' : input.kind === 'Returned' ? 'Returned' : 'Responded on'} ${rec.fileNumber} to ${target.name}` : `Minuted ${rec.fileNumber}`;
      audit(dd, verb, 'document', rec.title, rec.id);
      if (target) notify(dd, target.id, 'Correspondence', `${input.urgent ? 'Urgent: ' : ''}${me.name} ${input.kind === 'Returned' ? 'returned' : input.kind === 'Response' ? 'responded on' : 'minuted'} ${rec.fileNumber}`, text.slice(0, 140), { name: 'documents', id: rec.id });
      matterEvent(dd, rec.matterId, `${rec.fileNumber} ${target ? `forwarded to ${target.name}` : 'minuted'}`, 'document');
    });
    toast(target ? `Forwarded to ${target.name}` : 'Minute recorded');
    return { ok: true };
  }, [mutate, me, canUser, toast, reloadDocuments]);

  /* ── notes & reminders ── */

  const saveNote = useCallback((input: { id?: string; title: string; body: string; visibility: NoteVisibility; departmentId?: string; remindAt?: string; pinned?: boolean }) => {
    if (!me) return { ok: false, error: 'Sign in again to continue.' };
    const title = input.title.trim(); const body = input.body.trim();
    if (!title && !body) return { ok: false, error: 'Write a title or some text first.' };
    if (title.length > 160 || body.length > 8000) return { ok: false, error: 'That note is too long.' };
    if (input.visibility === 'Department' && !dbRef.current.departments.some((x) => x.id === input.departmentId && x.orgId === me.orgId)) return { ok: false, error: 'Choose the department to share with.' };
    if (input.remindAt && Number.isNaN(Date.parse(input.remindAt))) return { ok: false, error: 'That reminder time is not valid.' };
    const existing = input.id ? (dbRef.current.notes ?? []).find((n) => n.id === input.id) : undefined;
    if (input.id && (!existing || existing.orgId !== me.orgId || existing.authorId !== me.id)) return { ok: false, error: 'Only the author can change a note.' };
    if (BACKEND_MODE) {
      const remind = input.remindAt ? new Date(input.remindAt).toISOString() : undefined;
      return queueChange('note.save', noteSaveArgs({ ...input, base: existing?.updatedAt, title, body, remindAt: remind }), `${existing ? 'Edit' : 'Save'} note: ${title || body.slice(0, 30)}`, existing ? 'Note updated' : 'Note saved')
        .then((r) => ({ ok: r.ok, error: r.error }));
    }
    mutate((dd) => {
      dd.notes = dd.notes ?? [];
      const now = new Date().toISOString();
      const remindAt = input.remindAt ? new Date(input.remindAt).toISOString() : undefined;
      if (existing) {
        const n = dd.notes.find((x) => x.id === existing.id)!;
        const changedTime = n.remindAt !== remindAt;
        Object.assign(n, { title, body, visibility: input.visibility, departmentId: input.visibility === 'Department' ? input.departmentId : undefined, remindAt, updatedAt: now });
        if (changedTime) { n.reminded = false; n.done = false; }
        if (input.pinned !== undefined) n.pinned = input.pinned;
      } else {
        dd.notes.unshift({ id: uid('nt'), orgId: me.orgId, authorId: me.id, title, body, visibility: input.visibility,
          departmentId: input.visibility === 'Department' ? input.departmentId : undefined, pinned: !!input.pinned, remindAt, createdAt: now, updatedAt: now });
      }
      audit(dd, existing ? 'Edited note' : 'Created note', 'note', title || 'Untitled note');
    });
    toast(existing ? 'Note updated' : 'Note saved');
    return { ok: true };
  }, [mutate, me, toast, workAction, queueChange]);

  const setNoteFlag = useCallback((id: string, patch: { pinned?: boolean; done?: boolean }) => {
    if (BACKEND_MODE) { void queueChange('note.flags', { id, pinned: patch.pinned ?? null, done: patch.done ?? null }, patch.pinned !== undefined ? 'Pin a note' : 'Complete a reminder'); return; }
    mutate((dd) => {
      const n = (dd.notes ?? []).find((x) => x.id === id && x.orgId === me?.orgId && x.authorId === me?.id);
      if (n) Object.assign(n, patch);
    });
  }, [mutate, me, workAction, queueChange]);

  const deleteNote = useCallback((id: string) => {
    if (BACKEND_MODE) { void queueChange('note.delete', { id }, 'Delete a note', 'Note deleted'); return; }
    mutate((dd) => {
      const n = (dd.notes ?? []).find((x) => x.id === id && x.orgId === me?.orgId && x.authorId === me?.id);
      if (!n) return;
      dd.notes = (dd.notes ?? []).filter((x) => x.id !== id);
      audit(dd, 'Deleted note', 'note', n.title || 'Untitled note');
    });
    toast('Note deleted', 'info');
  }, [mutate, me, toast, workAction]);

  /* due reminders become a notification once, for the author only */
  useEffect(() => {
    if (!me) return;
    const tick = () => {
      const now = Date.now();
      const due = (dbRef.current.notes ?? []).filter((n) => n.orgId === me.orgId && n.authorId === me.id && n.remindAt && !n.reminded && Date.parse(n.remindAt) <= now);
      if (!due.length) return;
      if (BACKEND_MODE) { void tsk.fireNoteReminders(me.orgId).then(() => reloadWork()); return; }
      mutate((dd) => {
        for (const n of dd.notes ?? []) {
          if (due.some((x) => x.id === n.id)) {
            n.reminded = true;
            notify(dd, me.id, 'Deadlines', 'Reminder', n.title || n.body.slice(0, 80), { name: 'notes', id: n.id });
          }
        }
      });
    };
    tick();
    const iv = window.setInterval(tick, 30000);
    return () => window.clearInterval(iv);
  }, [me, mutate, reloadWork]);

  const addComment = useCallback((targetType: CommentItem['targetType'], targetId: string, text: string) => {
    if (BACKEND_MODE && targetType === 'document') { docAction(() => docsvc.comment(targetId, text)); return; }
    if (BACKEND_MODE && targetType === 'correspondence') { void workAction(() => corrsvc.comment(targetId, text)); return; }
    if (BACKEND_MODE && targetType === 'task') { void queueChange('task.comment', { task: targetId, text }, `Comment on a task: ${text.slice(0, 40)}`); return; }
    mutate((dd) => {
      dd.comments.unshift({ id: uid('cm'), orgId: me!.orgId, targetType, targetId, userId: me!.id, text, at: new Date().toISOString() });
      audit(dd, 'Added comment', targetType, text.slice(0, 60), targetId);
    });
  }, [mutate, me, docAction, workAction, queueChange]);

  const replyComment = useCallback((docId: string, commentId: string, text: string) => {
    if (BACKEND_MODE) { docAction(() => docsvc.replyToComment(commentId, text)); return; }
    mutate((dd) => {
      dd.comments.unshift({ id: uid('cm'), orgId: me!.orgId, targetType: 'document', targetId: docId, parentId: commentId, userId: me!.id, text, at: new Date().toISOString() });
      audit(dd, 'Replied to a comment', 'document', text.slice(0, 60), docId);
    });
  }, [mutate, me, docAction]);

  /* ── matters ── */

  const createMatter = useCallback((input: Partial<Matter> & Pick<Matter, 'title'>) => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await matsvc.createMatter(me!.orgId, input);
        await reloadWork();
        if (!r.ok || !r.data) { toast(r.error ?? 'The matter could not be opened.', 'error'); return null; }
        toast(`Matter ${r.data.fileNumber} opened`);
        return dbRef.current.matters.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    let created: Matter | null = null;
    mutate((dd) => {
      const dept = dd.departments.find((x) => x.id === input.departmentId);
      const m: Matter = {
        id: uid('m'), orgId: me!.orgId, fileNumber: refNext(dd, 'FILE', dept?.code ?? 'ADM'),
        title: input.title, description: input.description ?? '', category: input.category ?? 'General',
        departmentId: input.departmentId, ownerId: me!.id, status: 'Active',
        security: input.security ?? 'Internal', retention: 'Active',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        events: [{ id: uid('ev'), at: new Date().toISOString(), text: 'Matter opened', kind: 'note' }],
      };
      dd.matters.unshift(m);
      created = m;
      audit(dd, 'Created matter', 'matter', m.title, m.id);
    });
    if (created) toast(`Matter ${(created as Matter).fileNumber} opened`);
    return created;
  }, [canUser, mutate, me, toast, reloadWork]);

  const updateMatter = useCallback((id: string, patch: Partial<Matter>, label = 'Updated matter') => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.matters.find((x) => x.id === id);
      if (cur) void workAction(() => matsvc.updateMatter(cur, patch));
      return;
    }
    if (!own(db, db.matters, id)) { logDenied('matter', id); return; }
    mutate((dd) => {
      const m = own(dd, dd.matters, id);
      if (!m) return;
      Object.assign(m, patch, { updatedAt: new Date().toISOString() });
      audit(dd, label, 'matter', m.title, m.id);
    });
  }, [mutate, workAction]);

  const addMatterNote = useCallback((id: string, text: string) => {
    if (BACKEND_MODE) { void workAction(() => matsvc.addMatterNote(id, text), 'Note added to the matter'); return; }
    mutate((dd) => {
      const m = own(dd, dd.matters, id);
      if (!m) return;
      m.events.push({ id: uid('ev'), at: new Date().toISOString(), text, kind: 'note' });
      m.updatedAt = new Date().toISOString();
      audit(dd, 'Note added to matter', 'matter', m.title, m.id);
    });
  }, [mutate, me, workAction]);

  const linkToMatter = useCallback((recordType: 'correspondence' | 'document' | 'meeting' | 'task', recordId: string, matterId: string) => {
    if (BACKEND_MODE) {
      void (async () => {
        const r = await matsvc.linkToMatter(recordType, recordId, matterId);
        await Promise.all([reloadWork(), reloadDocuments()]);
        if (!r.ok) toast(r.error ?? 'That could not be linked.', 'error'); else toast('Linked to matter');
      })();
      return;
    }
    if (!own(db, db.matters, matterId)) { logDenied('matter', matterId); return; }
    mutate((dd) => {
      let title = '';
      if (recordType === 'correspondence') { const r = dd.correspondence.find((x) => x.id === recordId); if (r) { r.matterId = matterId; title = r.subject; } }
      if (recordType === 'document') { const r = dd.documents.find((x) => x.id === recordId); if (r) { r.matterId = matterId; title = r.title; } }
      if (recordType === 'meeting') { const r = dd.meetings.find((x) => x.id === recordId); if (r) { r.matterId = matterId; title = r.title; } }
      if (recordType === 'task') { const r = dd.tasks.find((x) => x.id === recordId); if (r) { r.relatedType = 'matter'; r.relatedId = matterId; title = r.title; } }
      const m = dd.matters.find((x) => x.id === matterId);
      audit(dd, `Linked ${recordType} to matter`, 'matter', `${title} → ${m?.title ?? ''}`, matterId);
      matterEvent(dd, matterId, `${recordType === 'document' ? 'Document' : recordType === 'meeting' ? 'Meeting' : recordType === 'task' ? 'Task' : 'Correspondence'} linked — ${title}`, recordType === 'correspondence' ? 'correspondence' : recordType);
    });
    toast('Linked to matter');
  }, [mutate, toast, workAction, reloadWork, reloadDocuments]);

  /* ── meetings ── */

  const createMeeting = useCallback((input: Partial<Meeting> & Pick<Meeting, 'title' | 'date' | 'startTime' | 'endTime' | 'venue'>) => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await matsvc.createMeeting(me!.orgId, input);
        await reloadWork();
        if (!r.ok || !r.data) { toast(r.error ?? 'The meeting could not be scheduled.', 'error'); return null; }
        toast('Meeting scheduled');
        return dbRef.current.meetings.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    let created: Meeting | null = null;
    mutate((dd) => {
      const m: Meeting = {
        id: uid('mt'), orgId: me!.orgId, ref: refNext(dd, 'MTG', 'GEN'),
        title: input.title, date: input.date, startTime: input.startTime, endTime: input.endTime,
        venue: input.venue, virtualLink: input.virtualLink, organiserId: me!.id,
        participantIds: input.participantIds ?? [], externalOrgs: input.externalOrgs ?? [],
        description: input.description ?? '', agenda: input.agenda ?? [],
        status: input.status ?? 'Scheduled', isInvitation: input.isInvitation ?? false,
        response: input.response ?? 'Accepted', relatedCorrId: input.relatedCorrId, matterId: input.matterId, archived: false,
      };
      dd.meetings.unshift(m);
      created = m;
      audit(dd, 'Created meeting', 'meeting', m.title, m.id);
      m.participantIds.forEach((pid) => {
        if (pid !== me!.id) notify(dd, pid, 'Meetings', 'Meeting invitation', `${m.title} — ${m.date} at ${m.startTime}`, { name: 'meeting', id: m.id });
      });
      if (m.matterId) matterEvent(dd, m.matterId, `Meeting scheduled — ${m.title}`, 'meeting');
      if (m.relatedCorrId) {
        const c = dd.correspondence.find((x) => x.id === m.relatedCorrId);
        if (c) audit(dd, 'Linked meeting to correspondence', 'meeting', `${m.title} ↔ ${c.ref}`, m.id);
      }
    });
    if (created) {
      if (offlineDraft('meeting', (created as Meeting).title)) toast('Saved on this device (demonstration data is not sent anywhere)', 'info');
      else toast('Meeting scheduled');
    }
    return created;
  }, [canUser, mutate, me, toast, reloadWork]);

  const updateMeeting = useCallback((id: string, patch: Partial<Meeting>, label = 'Updated meeting') => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.meetings.find((x) => x.id === id);
      if (cur) void workAction(() => matsvc.updateMeeting(cur, patch));
      return;
    }
    if (!own(db, db.meetings, id)) { logDenied('meeting', id); return; }
    mutate((dd) => {
      const m = own(dd, dd.meetings, id);
      if (!m) return;
      Object.assign(m, patch);
      audit(dd, label, 'meeting', m.title, m.id);
      if (patch.status === 'Rescheduled') m.participantIds.forEach((pid) => notify(dd, pid, 'Meetings', 'Meeting rescheduled', m.title, { name: 'meeting', id }));
    });
  }, [mutate, workAction]);

  const setMeetingResponse = useCallback((id: string, response: ResponseOption) => {
    if (BACKEND_MODE) { void workAction(() => matsvc.respondMeeting(id, response), `Response recorded: ${response}`); return; }
    if (!own(db, db.meetings, id)) { logDenied('meeting', id); return; }
    mutate((dd) => {
      const m = own(dd, dd.meetings, id);
      if (!m) return;
      m.response = response;
      if (response === 'Accepted') m.status = m.status === 'Scheduled' ? 'Confirmed' : m.status;
      if (response === 'Declined') m.status = 'Cancelled';
      audit(dd, `Responded to invitation: ${response}`, 'meeting', m.title, m.id);
      notify(dd, m.organiserId === me!.id ? undefined : m.organiserId, 'Meetings', `Invitation ${response.toLowerCase()}`, m.title, { name: 'meeting', id });
      if (m.matterId) matterEvent(dd, m.matterId, `Invitation ${response.toLowerCase()} — ${m.title}`, 'meeting');
    });
    toast(`Response recorded: ${response}`, 'info');
  }, [mutate, me, toast, workAction]);

  const completeMeeting = useCallback((id: string, minutes: { title: string; body: string }) => {
    if (BACKEND_MODE) {
      void (async () => {
        const r = await matsvc.completeMeeting(id, minutes.title, minutes.body);
        await Promise.all([reloadWork(), reloadDocuments()]);
        if (!r.ok) toast(r.error ?? 'The meeting could not be completed.', 'error'); else toast('Meeting completed, minutes filed');
      })();
      return;
    }
    if (!own(db, db.meetings, id)) { logDenied('meeting', id); return; }
    mutate((dd) => {
      const m = own(dd, dd.meetings, id);
      if (!m) return;
      m.status = 'Completed';
      const dept = dd.departments.find((x) => x.id === 'dep_adm');
      const rec: DocumentRecord = {
        id: uid('doc'), orgId: me!.orgId, fileNumber: refNext(dd, 'DOC', dept?.code ?? 'GEN'),
        title: minutes.title, category: 'Minutes', departmentId: dept?.id, ownerId: me!.id,
        security: 'Internal', status: 'Circulated', fileName: `${minutes.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
        sizeKb: 148, mime: 'application/pdf',
        versions: [{ version: '1.0', authorId: me!.id, at: new Date().toISOString(), note: 'Minutes from completed meeting', fileName: 'minutes.pdf', sizeKb: 148 }],
        body: minutes.body, ocr: false, matterId: m.matterId, retention: 'Active', archived: false,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      dd.documents.unshift(rec);
      m.minutesDocId = rec.id;
      audit(dd, 'Completed meeting & uploaded minutes', 'meeting', m.title, m.id);
      matterEvent(dd, m.matterId, `Meeting completed — minutes uploaded`, 'meeting');
    });
    toast('Meeting completed — minutes filed');
  }, [mutate, me, toast, reloadWork, reloadDocuments]);

  /* ── tasks ── */

  const createTask = useCallback((input: Partial<TaskItem> & Pick<TaskItem, 'title'>) => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const r = await queueChange('task.create', taskCreateArgs(input), `Create task: ${input.title}`, 'Task created');
        if (!r.ok) return null;
        const t = dbRef.current.tasks;
        const found = (r.serverId ? t.find((x) => x.id === r.serverId) : undefined) ?? t.find((x) => x.syncState === 'pending' && x.title === input.title);
        if (found) return found;
        return {
          id: r.serverId ?? uid('tsk'),
          orgId: me!.orgId,
          ref: 'TSK/SYNC',
          title: input.title,
          description: input.description ?? '',
          assigneeId: input.assigneeId,
          createdById: me!.id,
          departmentId: input.departmentId,
          priority: input.priority ?? 'Routine',
          dueDate: input.dueDate,
          status: 'Not Started' as TaskItem['status'],
          archived: false,
          createdAt: new Date().toISOString(),
        };
      })();
    }
    let created: TaskItem | null = null;
    mutate((dd) => {
      const t: TaskItem = {
        id: uid('tsk'), orgId: me!.orgId, ref: refNext(dd, 'TSK', 'GEN'),
        title: input.title, description: input.description ?? '', assigneeId: input.assigneeId,
        createdById: me!.id, departmentId: input.departmentId, priority: input.priority ?? 'Routine',
        dueDate: input.dueDate, status: 'Not Started', relatedType: input.relatedType, relatedId: input.relatedId,
        archived: false, createdAt: new Date().toISOString(),
      };
      dd.tasks.unshift(t);
      created = t;
      audit(dd, input.assigneeId ? 'Task assigned' : 'Task created', 'task', t.title, t.id);
      if (t.assigneeId && t.assigneeId !== me!.id) {
        notify(dd, t.assigneeId, 'Tasks', 'Task assigned to you', t.title, { name: 'tasks', id: t.id });
      }
      if (t.relatedType === 'matter') matterEvent(dd, t.relatedId, `Task assigned — ${t.title}`, 'task');
    });
    if (created) {
      if (offlineDraft('task', (created as TaskItem).title)) toast('Saved on this device (demonstration data is not sent anywhere)', 'info');
      else toast('Task created');
    }
    return created;
  }, [canUser, mutate, me, toast, queueChange]);

  const updateTask = useCallback((id: string, patch: Partial<TaskItem>, label = 'Updated task') => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.tasks.find((x) => x.id === id);
      if (!cur) { toast('That task is not available to you.', 'error'); return; }
      void queueChange('task.update', taskUpdateArgs(cur, patch), `${label === 'Status changed' && patch.status ? `Mark ${patch.status.toLowerCase()}` : 'Update task'}: ${cur.title}`);
      return;
    }
    if (!own(db, db.tasks, id)) { logDenied('task', id); return; }
    mutate((dd) => {
      const t = own(dd, dd.tasks, id);
      if (!t) return;
      const wasDone = t.status === 'Completed';
      Object.assign(t, patch);
      if (patch.status === 'Completed' && !wasDone) t.completedAt = new Date().toISOString();
      if (label === 'Status changed' && patch.status) audit(dd, `Task ${patch.status.toLowerCase()}`, 'task', t.title, t.id);
      else audit(dd, label, 'task', t.title, t.id);
      if (patch.status === 'Completed' && t.createdById !== me!.id) {
        notify(dd, t.createdById, 'Tasks', 'Delegated task completed', t.title, { name: 'tasks', id });
      }
      if (patch.status === 'Completed' && t.relatedType === 'matter') matterEvent(dd, t.relatedId, `Task completed — ${t.title}`, 'task');
    });
  }, [mutate, me, toast, queueChange, db]);

  /* ── approvals ── */

  const canDecideApproval = useCallback((a: ApprovalRecord) => {
    if (!me || a.overall !== 'Pending' || a.orgId !== me.orgId) return false;
    if (BACKEND_MODE) return !!a.mine;
    const ap = approvalRolesFor(dbRef.current, me);
    if (!canUser('approve') && ap.onBehalfOf.size === 0) return false;
    const st = a.chain[a.currentStep];
    return !!st && (ap.roles.includes(st.role) || me.role === 'Organisation Admin' || me.role === 'Super Admin');
  }, [me, canUser]);

  const decideApproval = useCallback((approvalId: string, decision: Exclude<ApprovalState, 'Pending'>, comment?: string) => {
    if (BACKEND_MODE) {
      const a = dbRef.current.approvals.find((x) => x.id === approvalId);
      if (!a) return;
      void (async () => {
        const r = await aprsvc.decide(a, decision, comment);
        await Promise.all([reloadWork(), reloadDocuments()]);
        if (!r.ok) toast(r.error ?? 'The decision could not be recorded.', 'error');
        else toast(`Approval ${decision.toLowerCase()}`, decision === 'Rejected' ? 'error' : 'success');
      })();
      return;
    }
    const ap = approvalRolesFor(dbRef.current, me);
    if (!canUser('approve') && ap.onBehalfOf.size === 0) { toast('Your role cannot decide approvals.', 'error'); return; }
    if (!own(db, db.approvals, approvalId)) { logDenied('approval', approvalId); return; }
    mutate((dd) => {
      const a = own(dd, dd.approvals, approvalId);
      if (!a || a.overall !== 'Pending') return;
      const step = a.chain[a.currentStep];
      const live = approvalRolesFor(dd, me);
      const mayDecide = live.roles.includes(step.role) || me!.role === 'Organisation Admin' || me!.role === 'Super Admin';
      if (!mayDecide) { secAudit(dd, 'Denied approval decision (not the assigned role)', a.id, 'denied', me); return; }
      const behalf = step.role !== me!.role ? live.onBehalfOf.get(step.role) : undefined;
      if (behalf) { comment = `${comment ? comment + ' ' : ''}(Decided by ${me!.name} on behalf of ${behalf} under a recorded delegation.)`; }
      step.state = decision;
      step.userId = me!.id;
      step.decidedAt = new Date().toISOString();
      step.comment = comment;
      if (decision === 'Approved' && a.currentStep < a.chain.length - 1) {
        a.currentStep += 1;
        audit(dd, `Approved (step ${a.currentStep} of ${a.chain.length})`, 'approval', a.title, a.id);
      } else {
        a.overall = decision;
        audit(dd, decision === 'Approved' ? 'Approved (final step)' : decision === 'Rejected' ? 'Rejected approval' : 'Requested changes', 'approval', a.title, a.id);
        const rec = dd.documents.find((x) => x.id === a.recordId);
        if (rec) {
          rec.status = decision === 'Approved' ? 'Approved' : decision === 'Rejected' ? 'Draft' : 'Draft';
          rec.updatedAt = new Date().toISOString();
        }
      }
      notify(dd, a.requestedById === me!.id ? undefined : a.requestedById, 'Approvals',
        decision === 'Approved' && a.overall === 'Pending' ? 'Approval progressed' : `Approval ${decision.toLowerCase()}`,
        a.title, { name: 'documents' });
      const m = dd.documents.find((x) => x.id === a.recordId);
      if (m?.matterId) matterEvent(dd, m.matterId, `Approval ${decision.toLowerCase()} — ${a.title}`, 'approval');
    });
    toast(`Approval ${decision.toLowerCase()}`, decision === 'Rejected' ? 'error' : 'success');
  }, [canUser, mutate, me, toast, reloadWork, reloadDocuments]);

  const requestApproval = useCallback((docId: string, opts?: { due?: string }): MaybeP<{ ok: boolean; error?: string }> => {
    if (BACKEND_MODE) {
      return (async () => {
        const r = await aprsvc.requestApproval(docId, undefined, opts?.due);
        await Promise.all([reloadWork(), reloadDocuments()]);
        if (!r.ok) { toast(r.error ?? 'The approval could not be requested.', 'error'); return { ok: false, error: r.error }; }
        toast(`Sent for approval · ${r.data?.ref ?? ''}`.trim());
        return { ok: true };
      })();
    }
    const rec = dbRef.current.documents.find((x) => x.id === docId && x.orgId === me?.orgId);
    if (!rec || rec.status !== 'Draft') { toast('Only a draft can be sent for approval.', 'error'); return { ok: false, error: 'Only a draft can be sent for approval.' }; }
    mutate((dd) => {
      const d0 = dd.documents.find((x) => x.id === docId);
      if (!d0) return;
      d0.status = 'In Review';
      const chain = (org?.approvalChain ?? ['Department Head', 'Executive']).filter((r) => r !== 'Staff' && r !== 'Viewer').map((role) => ({ role, state: 'Pending' as ApprovalState }));
      dd.approvals.unshift({ id: uid('apr'), orgId: me!.orgId, recordType: 'document', recordId: d0.id, title: d0.title, requestedById: me!.id, chain, currentStep: 0, overall: 'Pending', createdAt: new Date().toISOString(), dueAt: opts?.due });
      audit(dd, 'Sent for approval', 'document', d0.title, d0.id);
    });
    toast('Sent for approval');
    return { ok: true };
  }, [mutate, me, org, toast, reloadWork, reloadDocuments]);

  const cancelApproval = useCallback((approvalId: string) => {
    if (!BACKEND_MODE) {
      mutate((dd) => {
        const a = own(dd, dd.approvals, approvalId);
        if (!a || a.overall !== 'Pending' || a.requestedById !== me?.id) return;
        a.overall = 'Rejected';
        const rec = dd.documents.find((x) => x.id === a.recordId);
        if (rec) rec.status = 'Draft';
        audit(dd, 'Withdrew approval request', 'approval', a.title, a.id);
      });
      toast('Approval request withdrawn', 'info');
      return;
    }
    void (async () => {
      const r = await aprsvc.cancel(approvalId);
      await Promise.all([reloadWork(), reloadDocuments()]);
      if (!r.ok) toast(r.error ?? 'The request could not be withdrawn.', 'error'); else toast('Approval request withdrawn', 'info');
    })();
  }, [mutate, me, toast, reloadWork, reloadDocuments]);

  const createApprovalDelegation = useCallback(async (delegateId: string, days: number, reason: string) => {
    if (!me) return { ok: false, error: 'Sign in again to continue.' };
    const r = await aprsvc.createDelegation(me.orgId, delegateId, days, reason);
    await reloadWork();
    if (!r.ok) return { ok: false, error: r.error };
    toast('Delegation recorded');
    return { ok: true };
  }, [me, reloadWork, toast]);
  const revokeApprovalDelegation = useCallback((id: string) => {
    void (async () => {
      const r = await aprsvc.revokeDelegation(id);
      await reloadWork();
      if (!r.ok) toast(r.error ?? 'The delegation could not be revoked.', 'error'); else toast('Delegation revoked', 'info');
    })();
  }, [reloadWork, toast]);

  /* ── memos & email ── */

  const createMemo = useCallback((input: { to: string; subject: string; body: string; departmentId?: string; security: SecurityLevel }): MaybeP<DocumentRecord | null> => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return null; }
    if (BACKEND_MODE) {
      return (async () => {
        const text = `INTERNAL MEMORANDUM\nTo: ${input.to}\nFrom: ${me!.name}${me!.title ? ` (${me!.title})` : ''}\nDate: ${new Date().toLocaleDateString('en-GB')}\nSubject: ${input.subject}\n\n${input.body}`;
        const r = await docsvc.createDocument(me!.orgId, { title: `Internal Memorandum: ${input.subject}`, category: 'Memo', departmentId: input.departmentId, security: input.security, body: text });
        if (!r.ok || !r.data) { toast(r.error ?? 'The memorandum could not be created.', 'error'); return null; }
        const a = await aprsvc.requestApproval(r.data.id);
        await Promise.all([reloadDocuments(), reloadWork()]);
        if (!a.ok) toast(`Memorandum ${r.data.fileNumber} saved as a draft. It was not sent for approval: ${a.error}`, 'info');
        else toast(`Memorandum ${r.data.fileNumber} drafted and sent for approval`);
        return dbRef.current.documents.find((x) => x.id === r.data!.id) ?? null;
      })();
    }
    let created: DocumentRecord | null = null;
    mutate((dd) => {
      const dept = dd.departments.find((x) => x.id === input.departmentId);
      const ref = refNext(dd, 'MEMO', dept?.code ?? 'ADM');
      const rec: DocumentRecord = {
        id: uid('doc'), orgId: me!.orgId, fileNumber: ref,
        title: `Internal Memorandum — ${input.subject}`, category: 'Memo', departmentId: input.departmentId,
        ownerId: me!.id, security: input.security, status: 'Draft',
        fileName: `memo-${Date.now().toString(36)}.docx`, sizeKb: 96, mime: 'application/docx',
        versions: [{ version: '1.0', authorId: me!.id, at: new Date().toISOString(), note: `Draft memo to ${input.to}`, fileName: 'memo.docx', sizeKb: 96 }],
        body: `INTERNAL MEMORANDUM\nRef: ${ref}\nTo: ${input.to}\nFrom: ${me!.name} (${me!.title})\nDate: ${new Date().toLocaleDateString()}\nSubject: ${input.subject}\n\n${input.body}`,
        ocr: false, retention: 'Active', archived: false,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      dd.documents.unshift(rec);
      const chain = (org?.approvalChain ?? ['Department Head', 'Executive']).filter((r) => r !== 'Staff' && r !== 'Viewer').map((role) => ({ role, state: 'Pending' as ApprovalState }));
      dd.approvals.unshift({
        id: uid('apr'), orgId: me!.orgId, recordType: 'memo', recordId: rec.id,
        title: rec.title, requestedById: me!.id, chain, currentStep: 0, overall: 'Pending',
        createdAt: new Date().toISOString(),
      });
      created = rec;
      audit(dd, 'Created internal memorandum', 'document', rec.title, rec.id);
    });
    if (created) {
      if (offlineDraft('memo', input.subject)) toast('Saved on this device (demonstration data is not sent anywhere)', 'info');
      else toast('Memorandum drafted — approval workflow started');
    }
    return created;
  }, [canUser, mutate, me, org, toast, reloadDocuments, reloadWork]);

  const registerEmail = useCallback((emailId: string, input: { departmentId?: string; assignedTo?: string; priority: Priority; responseDeadline?: string }) => {
    if (!canUser('register')) { toast('Your role cannot register correspondence.', 'error'); return; }
    if (!own(db, db.emails, emailId)) { logDenied('email', emailId); return; }
    mutate((dd) => {
      const em = own(dd, dd.emails, emailId);
      if (!em || em.registeredCorrId) return;
      const dept = dd.departments.find((x) => x.id === input.departmentId);
      const c: Correspondence = {
        id: uid('cr'), orgId: me!.orgId, ref: refNext(dd, 'IN', dept?.code ?? 'ADM'),
        direction: 'incoming', externalRef: 'EMAIL', dateReceived: em.receivedAt, dateOfLetter: em.receivedAt,
        sender: em.from, senderOrg: em.from.split('—')[1]?.trim() ?? em.from, recipient: 'The Secretariat',
        subject: em.subject, type: em.subject.toLowerCase().includes('invitation') ? 'Invitation' : 'Letter',
        departmentId: input.departmentId, assignedTo: input.assignedTo, priority: input.priority,
        security: 'Internal', responseRequired: !!input.responseDeadline, responseDeadline: input.responseDeadline,
        status: 'Registered', notes: `Registered from email (${em.fromEmail}).`, attachments: [],
        ocrText: em.body, archived: false,
      };
      dd.correspondence.unshift(c);
      em.registeredCorrId = c.id;
      audit(dd, 'Registered email as official correspondence', 'correspondence', `${c.ref} — ${em.subject}`, c.id);
      if (c.assignedTo) notify(dd, c.assignedTo, 'Correspondence', 'Email registered & assigned', c.subject, { name: 'correspondence', id: c.id });
    });
    toast('Email registered as official correspondence');
  }, [canUser, mutate, me, toast]);

  /* ── archive ── */

  const archiveRecord = useCallback((kind: 'correspondence' | 'document' | 'matter' | 'meeting' | 'task', id: string) => {
    if (!canUser('archive')) { toast('Your role cannot archive records.', 'error'); return; }
    if (BACKEND_MODE && kind === 'document') { docAction(() => docsvc.archive(id, true), 'Record moved to institutional archive'); return; }
    if (BACKEND_MODE && kind === 'correspondence') { void workAction(() => corrsvc.archive(id, true), 'Record moved to institutional archive'); return; }
    if (!(own(db, (db as unknown as Record<string, { id: string; orgId: string }[]>)[kind === 'correspondence' ? 'correspondence' : kind === 'document' ? 'documents' : kind === 'matter' ? 'matters' : kind === 'meeting' ? 'meetings' : 'tasks'] as { id: string; orgId: string }[], id))) { logDenied(kind, id); return; }
    mutate((dd) => {
      const map: Record<string, { id: string; orgId: string; archived?: boolean; title?: string; subject?: string }[]> = {
        correspondence: dd.correspondence, document: dd.documents, matter: dd.matters, meeting: dd.meetings, task: dd.tasks,
      };
      const r = map[kind].find((x) => x.id === id && x.orgId === me?.orgId);
      if (!r) return;
      r.archived = true;
      if (kind === 'document') (r as unknown as DocumentRecord).status = 'Archived';
      if (kind === 'matter') (r as unknown as Matter).status = 'Archived';
      if (kind === 'correspondence') (r as unknown as Correspondence).status = 'Archived';
      audit(dd, `Archived ${kind}`, kind, (r as { title?: string; subject?: string }).title ?? (r as { subject?: string }).subject ?? id, id);
    });
    toast('Record moved to institutional archive', 'info');
  }, [canUser, mutate, toast, workAction]);

  const restoreRecord = useCallback((kind: 'correspondence' | 'document' | 'matter' | 'meeting' | 'task', id: string) => {
    if (BACKEND_MODE && kind === 'document') { docAction(() => docsvc.archive(id, false), 'Restored from the archive'); return; }
    if (BACKEND_MODE && kind === 'correspondence') { void workAction(() => corrsvc.archive(id, false), 'Restored from the archive'); return; }
    mutate((dd) => {
      const map: Record<string, { id: string; orgId: string; archived?: boolean; title?: string; subject?: string }[]> = {
        correspondence: dd.correspondence, document: dd.documents, matter: dd.matters, meeting: dd.meetings, task: dd.tasks,
      };
      const r = map[kind].find((x) => x.id === id && x.orgId === me?.orgId);
      if (!r) return;
      r.archived = false;
      if (kind === 'matter') (r as unknown as Matter).status = 'Active';
      if (kind === 'document') (r as unknown as DocumentRecord).status = 'Approved';
      if (kind === 'correspondence') (r as unknown as Correspondence).status = 'Closed';
      audit(dd, `Restored ${kind} from archive`, kind, (r as { title?: string; subject?: string }).title ?? id, id);
    });
    toast('Record restored to the active register');
  }, [mutate, toast, workAction]);

  /* ── directory & admin ── */

  const addContact = useCallback((input: Omit<Contact, 'id' | 'orgId'>) => {
    if (!canUser('create')) { toast('Your role is read-only.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => opssvc.createContact(me!.orgId, input), 'Contact added to the directory'); return; }
    mutate((dd) => {
      dd.contacts.unshift({ id: uid('ct'), orgId: me!.orgId, ...input });
      audit(dd, 'Added contact', 'contact', input.name);
    });
    toast('Contact added to the directory');
  }, [canUser, mutate, me, toast, workAction]);

  const updateContact = useCallback((id: string, patch: Partial<Contact>) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.contacts.find((x) => x.id === id);
      if (cur) void workAction(() => opssvc.updateContact(cur, patch), 'Contact updated');
      return;
    }
    if (!own(db, db.contacts, id)) { logDenied('contact', id); return; }
    mutate((dd) => {
      const c = own(dd, dd.contacts, id);
      if (c) { Object.assign(c, patch); audit(dd, 'Updated contact', 'contact', c.name, c.id); }
    });
  }, [db, mutate, workAction]);

  const addDepartmentLocal = useCallback((input: Omit<Department, 'id' | 'orgId'>) => {
    if (!canUser('manageDept')) return { ok: false, error: 'Only administrators can manage departments.' };
    if (db.departments.some((x) => x.orgId === me?.orgId && x.code.toLowerCase() === input.code.toLowerCase())) {
      return { ok: false, error: `Department code "${input.code}" already exists.` };
    }
    mutate((dd) => {
      dd.departments.push({ id: uid('dep'), orgId: me!.orgId, ...input });
      audit(dd, 'Created department', 'department', input.name);
    });
    return { ok: true };
  }, [canUser, db, me, mutate]);

  const addDepartment = useCallback((input: Omit<Department, 'id' | 'orgId'>) => {
    if (!BACKEND_MODE) return addDepartmentLocal(input);
    return (async () => {
      if (!me || !canUser('manageDept')) return { ok: false, error: 'Only administrators can manage departments.' };
      const r = await idn.createDepartments(me.orgId, [{ name: input.name, code: input.code }]);
      if (!r.ok) return { ok: false, error: r.code === '23505' ? 'A department with that name already exists.' : r.error };
      await refreshWorkspace();
      return { ok: true };
    })();
  }, [addDepartmentLocal, me, canUser, refreshWorkspace]);

  const updateDepartment = useCallback((id: string, patch: Partial<Department>) => {
    if (!own(db, db.departments, id)) { logDenied('department', id); return; }
    mutate((dd) => {
      const dep = own(dd, dd.departments, id);
      if (dep) { Object.assign(dep, patch); audit(dd, 'Updated department', 'department', dep.name, dep.id); }
    });
  }, [db, mutate]);

  const addUserLocal = useCallback((input: Omit<User, 'id' | 'orgId' | 'initials' | 'color' | 'pwdHash' | 'emailVerified' | 'pwdChangedAt' | 'aiEnabled' | 'photo'>) => {
    if (!canUser('manageUsers')) return { ok: false, error: 'Only administrators can manage users.' };
    const em = normalizeEmail(input.email);
    if (!isValidEmail(em)) return { ok: false, error: 'Enter a valid email address.' };
    if (db.users.filter((u) => u.orgId === me?.orgId && u.active).length >= 20) {
      return { ok: false, error: 'User limit reached (20 seats on this plan).' };
    }
    if (db.users.some((u) => u.orgId === me?.orgId && u.email.toLowerCase() === em)) {
      return { ok: false, error: 'A user with this email already exists.' };
    }
    mutate((dd) => {
      const colors = ['#146355', '#9C6B1E', '#3E5C76', '#A8402C', '#2E7D4F'];
      dd.users.push({
        ...input, email: em, id: uid('u'), orgId: me!.orgId,
        initials: input.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(),
        color: colors[dd.users.length % colors.length],
        pwdHash: hashSecret('cortexa'),      // temp credential — rotated on first sign-in in production
        emailVerified: false,                 // invited users verify by email before activation
        pwdChangedAt: new Date().toISOString(),
        aiEnabled: false,                     // AI seats are granted explicitly by the admin
      });
      audit(dd, 'Invited user', 'user', `${input.name} (${input.role})`);
      secAudit(dd, 'User account created (invite pending verification)', em, 'success', me);
      notify(dd, dd.users[dd.users.length - 1].id, 'System', 'Welcome to Cortexa', `You have been added to ${org?.name ?? 'the organisation'}.`, { name: 'dashboard' });
    });
    return { ok: true };
  }, [canUser, db, me, mutate, org]);

  const updateUserLocal = useCallback((id: string, patch: Partial<User>) => {
    if (!own(db, db.users, id)) { logDenied('user', id); return; }
    const suspendedHolder: { user: { id: string; name: string } | null } = { user: null };
    mutate((dd) => {
      const u = own(dd, dd.users, id);
      if (!u) return;
      /* privilege guard — role changes are an admin action even via direct call */
      if (patch.role && patch.role !== u.role && !canUser('manageUsers')) {
        secAudit(dd, 'Denied role change (insufficient permission)', `${u.email} → ${patch.role}`, 'denied', me);
        return;
      }
      /* anti-escalation: nobody may grant or change a role above their own,
         and an active admin must always remain */
      const isAdmin = (r: Role) => r === 'Organisation Admin' || r === 'Super Admin';
      if ((patch.role === 'Super Admin' && me!.role !== 'Super Admin') || (u.role === 'Super Admin' && me!.role !== 'Super Admin' && (patch.role || patch.active === false))) {
        secAudit(dd, 'Denied role change (cannot affect a higher role)', `${u.email}`, 'denied', me);
        return;
      }
      const losingAdmin = isAdmin(u.role) && u.active && ((patch.role && !isAdmin(patch.role)) || patch.active === false);
      if (losingAdmin && dd.users.filter((x) => x.orgId === u.orgId && x.active && isAdmin(x.role)).length <= 1) {
        secAudit(dd, 'Denied change (last active administrator)', `${u.email}`, 'denied', me);
        return;
      }
      Object.assign(u, patch);
      if (patch.active === false) {
        dd.sessions = dd.sessions.filter((x) => x.userId !== u.id);
        suspendedHolder.user = { id: u.id, name: u.name };
      }
      audit(dd, patch.active === false ? 'Suspended user' : patch.role ? `Changed role to ${patch.role}` : 'Updated user', 'user', u.name, u.id);
      if (patch.role) secAudit(dd, `Role changed to ${patch.role}`, `${u.email}`, 'success', me);
    });
    if (suspendedHolder.user) {
      const evicted = evictUserFromAllChatSpaces(suspendedHolder.user.id, me?.name ?? 'Administrator', 'Account suspended');
      if (evicted.channelsRemoved > 0 || evicted.tokensRevoked > 0) {
        toast(`${suspendedHolder.user.name} suspended — removed from ${evicted.channelsRemoved} chat/Connect room(s) and revoked ${evicted.tokensRevoked} token(s).`, 'info');
      }
    }
  }, [db, mutate, canUser, me, toast]);

  const addUser = useCallback((input: Omit<User, 'id' | 'orgId' | 'initials' | 'color' | 'pwdHash' | 'emailVerified' | 'pwdChangedAt' | 'aiEnabled' | 'photo'>) => {
    if (!BACKEND_MODE) return addUserLocal(input);
    return (async () => {
      if (!me || !canUser('manageUsers')) return { ok: false, error: 'Only administrators can manage users.' };
      const key = idn.ROLE_KEY[input.role];
      if (!key) return { ok: false, error: 'That role has no secure equivalent yet. Choose Staff, Secretary, Records Officer, Executive or Organisation Admin.' };
      const em = normalizeEmail(input.email);
      if (!isValidEmail(em)) return { ok: false, error: 'Enter a valid email address.' };
      const r = await idn.sendInvitation(me.orgId, em, key, input.title, input.departmentId);
      if (!r.ok) return { ok: false, error: r.error };
      lastInviteEmailed.current = !!r.data?.emailed;
      return { ok: true };
    })();
  }, [addUserLocal, me, canUser]);

  const updateUser = useCallback((id: string, patch: Partial<User>) => {
    if (!BACKEND_MODE) return updateUserLocal(id, patch);
    if (!me || !canUser('manageUsers')) { logDenied('user', id); return; }
    void (async () => {
      let r: idn.Result = { ok: true };
      if (patch.role) {
        const key = idn.ROLE_KEY[patch.role];
        r = key ? await idn.changeMemberRole(me.orgId, id, key) : { ok: false, error: 'That role has no secure equivalent yet.' };
      } else if (patch.active !== undefined) {
        r = await idn.setMemberStatus(me.orgId, id, patch.active ? 'active' : 'suspended');
      } else { toast('Department changes for existing staff arrive with the Administration Centre.', 'info'); return; }
      if (!r.ok) { toast(r.error ?? 'The change was refused.', 'error'); return; }
      await refreshWorkspace();
      toast('Change saved');
    })();
  }, [updateUserLocal, me, canUser, refreshWorkspace, toast]);

  /* ── delegation & offboarding ── */

  const createDelegation = useCallback((input: { executiveId: string; delegateUserId: string; grants: ExecGrant[]; days: number }) => {
    if (!me) return { ok: false, error: 'Sign in again to continue.' };
    const ex = dbRef.current.executives.find((e) => e.id === input.executiveId && e.orgId === me.orgId);
    if (!ex) return { ok: false, error: 'That executive office was not found.' };
    if (ex.userId !== me.id && !canUser('manageUsers')) return { ok: false, error: 'Only the executive or an administrator can delegate this office.' };
    const delegate = dbRef.current.users.find((u) => u.id === input.delegateUserId && u.orgId === me.orgId && u.active);
    if (!delegate) return { ok: false, error: 'Choose an active member of the organisation.' };
    if (delegate.id === ex.userId) return { ok: false, error: 'You cannot delegate to the office holder.' };
    if (!input.grants.length) return { ok: false, error: 'Choose at least one permission to delegate.' };
    if (!Number.isFinite(input.days) || input.days < 1 || input.days > 90) return { ok: false, error: 'A delegation lasts between 1 and 90 days.' };
    const starts = new Date();
    mutate((dd) => {
      dd.delegations.push({
        id: uid('del'), orgId: me.orgId, executiveId: ex.id, delegateUserId: delegate.id, grants: input.grants,
        startsAt: starts.toISOString(), expiresAt: new Date(starts.getTime() + input.days * 86400000).toISOString(),
        acting: false, revoked: false, createdAt: starts.toISOString(),
      });
      audit(dd, `Delegated ${input.grants.length} permission${input.grants.length === 1 ? '' : 's'} for ${input.days} day${input.days === 1 ? '' : 's'}`, 'delegation', `${ex.title} to ${delegate.name}`);
      notify(dd, delegate.id, 'System', 'You have been given delegated authority', `${ex.title}: ${input.grants.length} permission(s) for ${input.days} day(s).`, { name: 'dashboard' });
    });
    toast('Delegation recorded');
    return { ok: true };
  }, [mutate, me, canUser, toast]);

  const revokeDelegation = useCallback((id: string) => {
    mutate((dd) => {
      const dl = dd.delegations.find((x) => x.id === id && x.orgId === me?.orgId);
      const ex = dl && dd.executives.find((e) => e.id === dl.executiveId);
      if (!dl || !ex || dl.revoked) return;
      if (ex.userId !== me?.id && !canUser('manageUsers')) return;
      dl.revoked = true;
      audit(dd, 'Revoked delegation', 'delegation', `${ex.title} to ${dd.users.find((u) => u.id === dl.delegateUserId)?.name ?? 'delegate'}`);
      notify(dd, dl.delegateUserId, 'System', 'A delegation was withdrawn', ex.title, { name: 'dashboard' });
    });
    toast('Delegation revoked', 'info');
  }, [mutate, me, canUser, toast]);

  const offboardPreview = useCallback((userId: string) => {
    const d0 = dbRef.current;
    return {
      tasks: d0.tasks.filter((t) => t.assigneeId === userId && !t.archived && !['Completed', 'Cancelled'].includes(t.status)).length,
      documents: d0.documents.filter((x) => x.routeToUserId === userId && !x.archived).length,
      owned: d0.documents.filter((x) => x.ownerId === userId && !x.archived).length,
      delegations: d0.delegations.filter((x) => !x.revoked && (x.delegateUserId === userId || d0.executives.find((e) => e.id === x.executiveId)?.userId === userId)).length,
      sessions: d0.sessions.filter((x) => x.userId === userId).length,
      chatRooms: countUserChatMemberships(userId),
      tokens: getActiveTokensForUser(userId).length,
    };
  }, []);

  /* Offboarding moves the work, not just the login: open tasks, documents on
     the person's desk and documents they own go to a named successor; their
     delegations end; sessions are revoked; the account is suspended. Nothing
     is deleted, so the institution keeps its memory. */
  const offboardLocal = useCallback((userId: string, successorId: string, reason: string) => {
    if (!me || !canUser('manageUsers')) return { ok: false, error: 'Only administrators can offboard staff.' };
    const u = dbRef.current.users.find((x) => x.id === userId && x.orgId === me.orgId);
    const succ = dbRef.current.users.find((x) => x.id === successorId && x.orgId === me.orgId && x.active);
    if (!u) return { ok: false, error: 'That person is not in this organisation.' };
    if (u.id === me.id) return { ok: false, error: 'You cannot offboard yourself.' };
    if (!succ || succ.id === u.id) return { ok: false, error: 'Choose an active successor to receive the work.' };
    if (!reason.trim()) return { ok: false, error: 'Record the reason for offboarding.' };
    const isAdmin = (r: Role) => r === 'Organisation Admin' || r === 'Super Admin';
    if (u.role === 'Super Admin' && me.role !== 'Super Admin') return { ok: false, error: 'Only a Super Admin can offboard a Super Admin.' };
    if (isAdmin(u.role) && u.active && dbRef.current.users.filter((x) => x.orgId === u.orgId && x.active && isAdmin(x.role)).length <= 1) return { ok: false, error: 'This is the last active administrator. Appoint another first.' };
    const pre = offboardPreview(userId);
    mutate((dd) => {
      const user = dd.users.find((x) => x.id === userId)!;
      dd.tasks.forEach((t) => { if (t.assigneeId === userId && !t.archived && !['Completed', 'Cancelled'].includes(t.status)) t.assigneeId = succ.id; });
      dd.documents.forEach((x) => {
        if (x.routeToUserId === userId && !x.archived) x.routeToUserId = succ.id;
        if (x.ownerId === userId) x.ownerId = succ.id;
      });
      dd.delegations.forEach((x) => {
        const boss = dd.executives.find((e) => e.id === x.executiveId)?.userId;
        if (!x.revoked && (x.delegateUserId === userId || boss === userId)) x.revoked = true;
      });
      dd.executives.forEach((e) => { e.officeTeam = e.officeTeam.filter((m) => m.userId !== userId); });
      dd.sessions = dd.sessions.filter((x) => x.userId !== userId);
      user.active = false;
      user.aiEnabled = false;
      audit(dd, `Offboarded ${user.name}: ${pre.tasks} task(s), ${pre.documents} desk item(s), ${pre.owned} owned document(s) moved to ${succ.name}. Reason: ${reason.trim().slice(0, 200)}`, 'user', user.name, user.id);
      secAudit(dd, 'Staff offboarded', user.email, 'success', me);
      notify(dd, succ.id, 'System', `Work handed over from ${user.name}`, `${pre.tasks} task(s), ${pre.documents} document(s) on the desk and ${pre.owned} owned document(s).`, { name: 'tasks' });
    });
    const evicted = evictUserFromAllChatSpaces(userId, me.name, reason.trim());
    toast(`${u.name} offboarded. Work moved to ${succ.name}; removed from ${evicted.channelsRemoved} chat/Connect room(s) and revoked ${evicted.tokensRevoked} token(s).`);
    return { ok: true };
  }, [me, canUser, mutate, offboardPreview, toast]);

  const offboardUser = useCallback((userId: string, successorId: string, reason: string) => {
    if (!BACKEND_MODE) return offboardLocal(userId, successorId, reason);
    return (async () => {
      if (!me || !canUser('manageUsers')) return { ok: false, error: 'Only administrators can offboard staff.' };
      if (!reason.trim()) return { ok: false, error: 'Record the reason for offboarding.' };
      const r = await idn.setMemberStatus(me.orgId, userId, 'removed', reason.trim().slice(0, 200));
      if (!r.ok) return { ok: false, error: r.error };
      const local = offboardLocal(userId, successorId, reason);
      await refreshWorkspace();
      return local;
    })();
  }, [me, canUser, offboardLocal, refreshWorkspace]);

  const updateOrg = useCallback((patch: Partial<Organisation>) => {
    if (!canUser('manageOrg')) { toast('Only administrators can change organisation settings.', 'error'); return; }
    if (BACKEND_MODE) {
      // Saved on the server; the screen then reloads what the server accepted.
      const cur = dbRef.current.orgs.find((x) => x.id === me!.orgId);
      if (!cur) return;
      const m = { ...cur, ...patch };
      void idn.updateOrgProfile(cur.id, { name: m.name, address: m.address ?? '', email: m.email ?? '', phone: m.phone ?? '', logoInitials: m.logoInitials ?? '', refPrefix: m.refPrefix ?? '' })
        .then(async (r) => {
          if (!r.ok) return toast(r.error ?? 'Could not save organisation settings.', 'error');
          await refreshWorkspace(); toast('Organisation settings saved');
        });
      return;
    }
    mutate((dd) => {
      const o = dd.orgs.find((x) => x.id === me!.orgId);
      if (o) { Object.assign(o, patch); audit(dd, 'Updated organisation settings', 'organisation', o.name, o.id); }
    });
    toast('Organisation settings saved');
  }, [canUser, mutate, me, toast, refreshWorkspace]);

  const setNotificationPrefs = useCallback((prefs: Organisation['notificationPrefs']) => {
    mutate((dd) => {
      const o = dd.orgs.find((x) => x.id === me!.orgId);
      if (o) { o.notificationPrefs = prefs; audit(dd, 'Updated notification settings', 'organisation', o.name, o.id); }
    });
    toast('Notification preferences saved');
  }, [mutate, me, toast]);

  const markNotificationRead = useCallback((id: string) => {
    if (BACKEND_MODE) {
      mutate((dd) => { const n = dd.notifications.find((x) => x.id === id); if (n) n.read = true; });
      if (me) void tsk.markNotificationsRead(me.orgId, id);
      return;
    }
    mutate((dd) => {
      const n = dd.notifications.find((x) => x.id === id && x.userId === me?.id);
      if (n) n.read = true;
    });
  }, [mutate, me]);

  const markAllNotificationsRead = useCallback(() => {
    if (BACKEND_MODE) {
      mutate((dd) => { dd.notifications.forEach((n) => { n.read = true; }); });
      if (me) void tsk.markNotificationsRead(me.orgId);
      return;
    }
    mutate((dd) => {
      dd.notifications.forEach((n) => { if (n.userId === me?.id) n.read = true; });
    });
  }, [mutate, me]);

  /* ── reset ── */

  const resetDemo = useCallback(() => {
    localStorage.removeItem(LS_KEY);
    const fresh = buildSeed();
    dbRef.current = fresh; /* keep the mutation ref in sync before re-render */
    setDb(fresh);
    setRoute({ name: 'dashboard' });
    toast('Demo data restored to its original state', 'info');
  }, [toast]);

  /* ── search ── */

  const searchAll = useCallback((q: string): SearchResults => {
    const empty: SearchResults = { correspondence: [], documents: [], matters: [], meetings: [], tasks: [], contacts: [] };
    const query = q.trim().toLowerCase();
    if (!query || !me) return empty;
    const has = (...fields: (string | undefined)[]) => fields.some((f) => f && f.toLowerCase().includes(query));
    const inOrg = <T extends { orgId: string }>(x: T) => x.orgId === me.orgId;
    return {
      correspondence: db.correspondence.filter((c) => inOrg(c) && !c.archived && canSee(me, c.security) &&
        has(c.ref, c.subject, c.sender, c.senderOrg, c.recipient, c.recipientOrg, c.externalRef, c.notes, c.ocrText, c.type, c.status)),
      documents: db.documents.filter((doc) => inOrg(doc) && !doc.archived && canSee(me, doc.security) &&
        has(doc.title, doc.fileNumber, doc.fileName, doc.body, doc.category, doc.status)),
      matters: db.matters.filter((m) => inOrg(m) && !m.archived && canSee(me, m.security) &&
        has(m.title, m.fileNumber, m.description, m.category)),
      meetings: db.meetings.filter((m) => inOrg(m) && !m.archived &&
        has(m.title, m.ref, m.venue, m.description, m.status, ...m.externalOrgs)),
      tasks: db.tasks.filter((t) => inOrg(t) && !t.archived &&
        has(t.title, t.description, t.ref, t.status)),
      contacts: db.contacts.filter((c) => inOrg(c) &&
        has(c.name, c.organisation, c.position, c.email, c.notes, ...c.tags)),
    };
  }, [db, me]);

  /* ── assistant ── */

  const askAssistant = useCallback((q: string): { answer: string; links: { label: string; route: Route }[] } => {
    const question = q.trim().toLowerCase();
    if (!me) return { answer: 'Sign in to query the institutional register.', links: [] };
    const res = searchAll(q.replace(/^(show|find|list|get)\s+(me\s+)?(all\s+)?/i, ''));
    const total = res.correspondence.length + res.documents.length + res.matters.length + res.meetings.length + res.tasks.length + res.contacts.length;
    const links: { label: string; route: Route }[] = [];

    /* overdue tasks */
    if (/(overdue).*(task|action)/.test(question) || /(task|action).*overdue/.test(question)) {
      const overdue = db.tasks.filter((t) => t.orgId === me.orgId && !t.archived && t.status !== 'Completed' && t.status !== 'Cancelled' && t.dueDate && daysUntil(t.dueDate) < 0);
      return {
        answer: overdue.length === 0
          ? 'No overdue tasks. Every open action is within its deadline.'
          : `${overdue.length} overdue task${overdue.length > 1 ? 's' : ''}: ${overdue.slice(0, 4).map((t) => `${t.title} (${Math.abs(daysUntil(t.dueDate!))}d late${t.assigneeId ? ', ' + (db.users.find((u) => u.id === t.assigneeId)?.name ?? 'unassigned') : ''})`).join('; ')}${overdue.length > 4 ? '…' : ''}.`,
        links: overdue.slice(0, 3).map((t) => ({ label: t.title, route: { name: 'tasks' as const, id: t.id } })),
      };
    }
    /* pending invitations */
    if (/invitation/.test(question) && /(pending|await|unanswered|open)/.test(question)) {
      const pend = db.correspondence.filter((c) => c.orgId === me.orgId && !c.archived && c.type === 'Invitation' && c.responseStatus === 'Pending');
      const mt = db.meetings.filter((m) => m.orgId === me.orgId && m.isInvitation && m.response === 'Pending');
      return {
        answer: pend.length + mt.length === 0
          ? 'No pending invitations. All received invitations have been answered.'
          : `${pend.length} invitation${pend.length === 1 ? '' : 's'} awaiting response${pend.length ? `: ${pend.slice(0, 3).map((c) => c.subject).join('; ')}` : ''}.${mt.length ? ` ${mt.length} meeting invitation${mt.length === 1 ? '' : 's'} also pending: ${mt.slice(0, 2).map((m) => m.title).join('; ')}.` : ''}`,
        links: [
          ...pend.slice(0, 2).map((c) => ({ label: c.subject, route: { name: 'correspondence' as const, id: c.id } })),
          ...mt.slice(0, 2).map((m) => ({ label: m.title, route: { name: 'meeting' as const, id: m.id } })),
        ],
      };
    }
    /* unresolved older than N days */
    const olderMatch = question.match(/older than (\d+) days/);
    if (olderMatch || /unresolved/.test(question)) {
      const n = olderMatch ? parseInt(olderMatch[1], 10) : 14;
      const open = db.correspondence.filter((c) => c.orgId === me.orgId && !c.archived && canSee(me, c.security) &&
        !['Responded', 'Closed', 'Archived'].includes(c.status) && daysUntil(c.dateReceived) <= -n);
      return {
        answer: open.length === 0
          ? `No unresolved correspondence older than ${n} days. The register is current.`
          : `${open.length} unresolved record${open.length > 1 ? 's' : ''} older than ${n} days: ${open.slice(0, 4).map((c) => `${c.ref} "${c.subject}" (${c.status})`).join('; ')}${open.length > 4 ? '…' : ''}.`,
        links: open.slice(0, 3).map((c) => ({ label: `${c.ref} — ${c.subject}`, route: { name: 'correspondence' as const, id: c.id } })),
      };
    }
    /* matter summary */
    if (/summar|history/.test(question)) {
      const kw = question.replace(/.*(summarise|summarize|summary|history)\s*(of|for)?\s*(this\s+)?(matter\s+)?/, '').trim();
      const m = db.matters.find((x) => x.orgId === me.orgId && canSee(me, x.security) && (kw ? x.title.toLowerCase().includes(kw) || kw.includes(x.title.toLowerCase().split(' ')[0]) : false))
        ?? db.matters.find((x) => x.orgId === me.orgId && canSee(me, x.security) && kw && x.title.toLowerCase().split(' ').some((w) => w.length > 3 && kw.includes(w)));
      if (m) {
        const cor = db.correspondence.filter((c) => c.matterId === m.id).length;
        const docs = db.documents.filter((x) => x.matterId === m.id).length;
        const mts = db.meetings.filter((x) => x.matterId === m.id).length;
        const tks = db.tasks.filter((x) => x.relatedType === 'matter' && x.relatedId === m.id).length;
        const owner = db.users.find((u) => u.id === m.ownerId)?.name ?? 'unassigned';
        return {
          answer: `${m.title} (${m.fileNumber}) — owned by ${owner}, status ${m.status}. Institutional record so far: ${cor} correspondence, ${docs} documents, ${mts} meetings, ${tks} linked tasks. Latest activity: ${[...m.events].sort((a, b) => b.at.localeCompare(a.at))[0]?.text ?? '—'}.`,
          links: [{ label: `Open matter file ${m.fileNumber}`, route: { name: 'matter' as const, id: m.id } }],
        };
      }
      return { answer: 'I could not match a matter from that question. Try a keyword from the matter title, e.g. "Summarise the housing matter".', links: [] };
    }
    /* briefing for meeting */
    if (/brief/.test(question)) {
      const target = /tomorrow/.test(question) ? 1 : /today/.test(question) ? 0 : null;
      const list = db.meetings.filter((m) => m.orgId === me.orgId && !m.archived && m.status !== 'Cancelled' && m.status !== 'Completed')
        .filter((m) => (target === null ? true : daysUntil(m.date) === target))
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!list.length) return { answer: target === null ? 'No upcoming meetings to brief you on.' : `No meetings ${target === 0 ? 'today' : 'tomorrow'} on the institutional calendar.` , links: [] };
      const m = list[0];
      const parts = db.meetings.filter((x) => x.orgId === me.orgId && !x.archived && daysUntil(x.date) === (target ?? daysUntil(m.date)));
      const rel = m.relatedCorrId ? db.correspondence.find((c) => c.id === m.relatedCorrId) : undefined;
      return {
        answer: `${parts.length} meeting${parts.length > 1 ? 's' : ''} ${target === 0 ? 'today' : target === 1 ? 'tomorrow' : 'coming up'}: ${m.title}, ${m.date} at ${m.startTime}, ${m.venue}. ${m.agenda.length ? `Agenda has ${m.agenda.length} items, opening with "${m.agenda[0].text}". ` : ''}${rel ? `Related correspondence: ${rel.ref} (${rel.status}).` : ''} ${m.participantIds.length} internal participant${m.participantIds.length === 1 ? '' : 's'}${m.externalOrgs.length ? `, external: ${m.externalOrgs.join(', ')}` : ''}.`,
        links: parts.slice(0, 3).map((x) => ({ label: x.title, route: { name: 'meeting' as const, id: x.id } })),
      };
    }
    /* responsibility */
    if (/who.*(responsible|owns|handling|assigned)|responsible for/.test(question)) {
      const kw = question.replace(/.*?(responsible for|owns|handling|assigned to)\s*/, '').replace(/[?."']/g, '').trim();
      const t = db.tasks.find((x) => x.orgId === me.orgId && kw && x.title.toLowerCase().includes(kw)) ??
        db.tasks.find((x) => x.orgId === me.orgId && kw && kw.split(' ').some((w) => w.length > 3 && x.title.toLowerCase().includes(w)));
      if (t) {
        const who = db.users.find((u) => u.id === t.assigneeId);
        return {
          answer: `"${t.title}" is ${t.status.toLowerCase()} and ${who ? `assigned to ${who.name} (${who.title})` : 'currently unassigned'}${t.dueDate ? `, due in ${daysUntil(t.dueDate) >= 0 ? daysUntil(t.dueDate) + ' days' : Math.abs(daysUntil(t.dueDate!)) + ' days (overdue)'}` : ''}.`,
          links: [{ label: t.title, route: { name: 'tasks' as const, id: t.id } }],
        };
      }
      return { answer: 'I could not match that to a task. Search works best with a phrase from the task title.', links: [] };
    }
    /* correspondence from org */
    const fromMatch = question.match(/from\s+(?:the\s+)?(.+?)[\?.]*$/);
    if (fromMatch && fromMatch[1].split(' ').some((w) => w.length > 3)) {
      const kw = fromMatch[1].trim();
      const words = kw.split(/\s+/).filter((w) => w.length > 3);
      const hits = db.correspondence.filter((c) => c.orgId === me.orgId && !c.archived && canSee(me, c.security) &&
        ((c.senderOrg ?? '').toLowerCase().includes(kw) || words.some((w) => (c.senderOrg ?? '').toLowerCase().includes(w))));
      if (hits.length) {
        const open = hits.filter((c) => !['Responded', 'Closed', 'Archived'].includes(c.status)).length;
        return {
          answer: `${hits.length} correspondence record${hits.length > 1 ? 's' : ''} from ${kw}: ${open} still open. Most recent: ${hits.slice(0, 3).map((c) => `"${c.subject}" (${c.status})`).join('; ')}.`,
          links: hits.slice(0, 3).map((c) => ({ label: `${c.ref} — ${c.subject}`, route: { name: 'correspondence' as const, id: c.id } })),
        };
      }
      return { answer: `No correspondence on record from "${kw}". Check the Contacts directory for the organisation's profile.`, links: [{ label: 'Open contacts', route: { name: 'contacts' as const } }] };
    }
    /* fallback: structured search summary */
    if (total === 0) {
      return { answer: `No institutional records match "${q}". Try a reference number, a sender organisation, or a subject keyword — OCR-extracted scan text is also searchable.`, links: [] };
    }
    const bits: string[] = [];
    if (res.correspondence.length) bits.push(`${res.correspondence.length} correspondence`);
    if (res.documents.length) bits.push(`${res.documents.length} documents`);
    if (res.matters.length) bits.push(`${res.matters.length} matters`);
    if (res.meetings.length) bits.push(`${res.meetings.length} meetings`);
    if (res.tasks.length) bits.push(`${res.tasks.length} tasks`);
    if (res.contacts.length) bits.push(`${res.contacts.length} contacts`);
    if (res.correspondence[0]) links.push({ label: `${res.correspondence[0].ref} — ${res.correspondence[0].subject}`, route: { name: 'correspondence', id: res.correspondence[0].id } });
    if (res.documents[0]) links.push({ label: res.documents[0].title, route: { name: 'documents', id: res.documents[0].id } });
    if (res.matters[0]) links.push({ label: `Matter: ${res.matters[0].title}`, route: { name: 'matter', id: res.matters[0].id } });
    if (res.meetings[0]) links.push({ label: res.meetings[0].title, route: { name: 'meeting', id: res.meetings[0].id } });
    return { answer: `Across the register I found ${bits.join(', ')} matching "${q}".`, links: links.slice(0, 4) };
  }, [db, me, searchAll]);

  /* ── finance & operations ── */

  const fmtMoney = useCallback((amount: number): string => {
    const sym = org?.currency?.symbol ?? '$';
    return `${sym}${amount.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  }, [org]);

  const budgetSpent = useCallback((budgetId: string): number =>
    db.finance.filter((t) => t.orgId === me?.orgId && t.kind === 'expenditure' && t.budgetId === budgetId && !['Rejected', 'Cancelled', 'Draft'].includes(t.status)).reduce((s, t) => s + t.amount, 0),
  [db.finance, me]);

  const pettyCashBalance = useCallback((): number => {
    const pc = db.finance.filter((t) => t.orgId === me?.orgId && t.category === 'Petty Cash');
    const inflow = pc.filter((t) => t.kind === 'income' && t.status === 'Paid').reduce((s, t) => s + t.amount, 0);
    const outflow = pc.filter((t) => t.kind === 'expenditure' && t.status === 'Paid').reduce((s, t) => s + t.amount, 0);
    return (org?.pettyCashOpening ?? 0) + inflow - outflow;
  }, [db.finance, me, org]);

  const finRef = useCallback((d: DB, kind: 'INC' | 'EXP'): string => {
    const year = new Date().getFullYear();
    const key = `${me?.orgId}:${kind}:${year}`;
    const n = (d.counters[key] || 0) + 1;
    d.counters[key] = n;
    return `${kind}/${year}/${pad(n)}`;
  }, [me]);

  const addFinanceTxn = useCallback((input: Partial<FinanceTxn> & Pick<FinanceTxn, 'kind' | 'party' | 'description' | 'amount' | 'category'>): FinanceTxn | null => {
    if (!canUser('finance')) { toast('Your role cannot record financial transactions.', 'error'); return null; }
    if (BACKEND_MODE) {
      void workAction(() => finsvc.recordTxn(me!.orgId, { kind: input.kind, date: input.date, party: input.party, description: input.description, amount: input.amount, departmentId: input.departmentId,
        category: input.category, budgetId: input.budgetId, paymentMethod: input.paymentMethod, notes: input.notes }), input.kind === 'income' ? 'Income recorded' : 'Expenditure recorded');
      return null;
    }
    let created: FinanceTxn | null = null;
    mutate((dd) => {
      const t: FinanceTxn = {
        id: uid('fin'), orgId: me!.orgId, ref: finRef(dd, input.kind === 'income' ? 'INC' : 'EXP'),
        kind: input.kind, date: input.date ?? dateOnly(0), party: input.party, description: input.description,
        amount: input.amount, currency: org?.currency?.code ?? 'NGN', departmentId: input.departmentId,
        category: input.category, budgetId: input.budgetId, paymentMethod: input.paymentMethod,
        status: input.kind === 'income' ? 'Pending Approval' : 'Submitted',
        requestedById: me!.id, notes: input.notes, createdAt: new Date().toISOString(),
      };
      dd.finance.unshift(t);
      created = t;
      audit(dd, input.kind === 'income' ? 'Recorded income' : 'Submitted expenditure', 'finance', `${t.ref} · ${t.party} · ${t.description}`, t.id);
      if (input.kind === 'expenditure') {
        notify(dd, undefined, 'Approvals', 'Expense submitted', `${t.description} — ${fmtMoney(t.amount)} awaiting approval`, { name: 'finance' });
      }
    });
    if (created) toast(`${input.kind === 'income' ? 'Income' : 'Expenditure'} recorded · ${(created as FinanceTxn).ref}`);
    return created;
  }, [canUser, mutate, me, org, finRef, fmtMoney, toast, workAction]);

  const setFinanceStatus = useCallback((id: string, status: FinanceTxn['status'], note?: string) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.finance.find((x) => x.id === id);
      if (!cur) { toast('That record is not available to you.', 'error'); return; }
      void workAction(() => finsvc.setTxnStatus(cur, status, note), status === 'Approved' ? 'Approved' : status === 'Paid' ? 'Payment recorded' : status === 'Rejected' ? 'Rejected' : 'Cancelled');
      return;
    }
    mutate((dd) => {
      const t = own(dd, dd.finance, id);
      if (!t) return;
      if ((status === 'Approved' || status === 'Rejected') && t.requestedById === me!.id) { toast('You cannot decide a transaction you recorded. Another authorised officer must approve it.', 'error'); return; }
      if (status === 'Paid' && t.approvedById === me!.id) { toast('You cannot mark paid what you approved. Another finance officer must record the payment.', 'error'); return; }
      t.status = status;
      if (status === 'Approved') t.approvedById = me!.id;
      if (status === 'Paid') t.paidById = me!.id;
      audit(dd, `Marked ${t.kind} ${status.toLowerCase()}`, 'finance', `${t.ref} · ${t.party}`, t.id);
    });
    toast(`${status === 'Approved' || status === 'Paid' ? status : 'Status'} recorded`, status === 'Rejected' ? 'error' : 'success');
  }, [mutate, me, toast, workAction]);

  const recordDecision = useCallback((input: { decision: string; date?: string; responsibleId?: string; deadline?: string; matterId?: string; taskId?: string }) => {
    if (!me) return;
    if (!canUser('approve')) { toast('Only an authorised approver can record a decision.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => decsvc.recordDecision(me.orgId, input), 'Decision recorded'); return; }
    mutate((dd) => {
      const yr = new Date().getFullYear();
      const n = dd.decisions.filter((x) => x.orgId === me.orgId && x.ref.startsWith(`DEC/${yr}/`)).length + 1;
      const ex = dd.executives.find((e) => e.orgId === me.orgId && e.userId === me.id) ?? dd.executives.find((e) => e.orgId === me.orgId);
      const rec: ExecutiveDecision = { id: uid('dec'), orgId: me.orgId, ref: `DEC/${yr}/${String(n).padStart(3, '0')}`, date: input.date ?? dateOnly(0), executiveId: ex?.id ?? '',
        decision: input.decision, responsibleId: input.responsibleId, deadline: input.deadline, matterId: input.matterId, taskId: input.taskId, status: 'Pending', supportingDocIds: [], createdAt: new Date().toISOString(), decidedById: me.id };
      dd.decisions.unshift(rec);
      audit(dd, 'Recorded a decision', 'decision', `${rec.ref} · ${rec.decision.slice(0, 80)}`, rec.id);
      if (input.responsibleId) notify(dd, input.responsibleId, 'Tasks', 'A decision needs your action', `${rec.ref}: ${rec.decision.slice(0, 120)}`, { name: 'desk-executive' });
    });
    toast('Decision recorded');
  }, [me, canUser, mutate, toast, workAction]);

  const setDecisionStatus = useCallback((id: string, status: 'In Progress' | 'Completed' | 'Cancelled', note?: string) => {
    if (!me) return;
    if (BACKEND_MODE) {
      const cur = dbRef.current.decisions.find((x) => x.id === id);
      if (!cur) { toast('That decision is not available to you.', 'error'); return; }
      void workAction(() => decsvc.setDecisionStatus(cur, status, note), status === 'Completed' ? 'Decision completed' : status === 'Cancelled' ? 'Decision cancelled' : 'Decision in progress');
      return;
    }
    mutate((dd) => {
      const d = own(dd, dd.decisions, id);
      if (!d || ['Completed', 'Cancelled'].includes(d.status)) return;
      const isOwner = d.decidedById === me.id || canUser('manageUsers');
      const isResp = d.responsibleId === me.id;
      if (status === 'Cancelled' ? !isOwner : !(isOwner || isResp)) { toast('You cannot make that change to this decision.', 'error'); return; }
      if (status !== 'In Progress' && !note?.trim()) { toast(status === 'Completed' ? 'Say what was done before completing the decision.' : 'Give a reason for cancelling the decision.', 'error'); return; }
      d.status = status; if (note?.trim()) d.outcomeNote = note.trim();
      audit(dd, `Decision ${status.toLowerCase()}`, 'decision', d.ref, d.id);
    });
  }, [me, canUser, mutate, toast, workAction]);

  const saveOffice = useCallback((input: { id?: string; code: string; name: string; officeType: Office['officeType']; description?: string; parentId?: string; headUserId?: string; status?: 'Active' | 'Inactive' }) => {
    if (!me) return;
    if (!canUser('manageOrg')) { toast('Only an administrator can manage offices.', 'error'); return; }
    if (BACKEND_MODE) {
      const cur = input.id ? dbRef.current.offices.find((x) => x.id === input.id) : undefined;
      void workAction(() => cur
        ? execsvc.updateOffice(cur, { name: input.name, officeType: input.officeType, description: input.description, parentId: input.parentId, headUserId: input.headUserId, status: input.status ?? cur.status })
        : execsvc.createOffice(me.orgId, { code: input.code, name: input.name, officeType: input.officeType, description: input.description, parentId: input.parentId, headUserId: input.headUserId }), input.id ? 'Office updated' : 'Office created');
      return;
    }
    mutate((dd) => {
      if (input.id) {
        const x = own(dd, dd.offices, input.id); if (!x) return;
        x.name = input.name; x.officeType = input.officeType; x.description = input.description ?? ''; x.parentOfficeId = input.parentId; x.headUserId = input.headUserId; x.status = input.status ?? x.status;
        audit(dd, 'Updated an office', 'office', x.name, x.id);
      } else {
        if (dd.offices.some((x) => x.orgId === me.orgId && x.code.toUpperCase() === input.code.trim().toUpperCase())) { toast('That office code is already in use. Choose another.', 'error'); return; }
        const rec: Office = { id: uid('off'), orgId: me.orgId, name: input.name, code: input.code.trim().toUpperCase(), description: input.description ?? '', officeType: input.officeType, parentOfficeId: input.parentId, headUserId: input.headUserId, status: 'Active', createdAt: new Date().toISOString(), members: input.headUserId ? [{ userId: input.headUserId, officeRole: 'Head' }] : [] };
        dd.offices.unshift(rec); audit(dd, 'Created an office', 'office', rec.name, rec.id);
      }
    });
    toast(input.id ? 'Office updated' : 'Office created');
  }, [me, canUser, mutate, toast, workAction]);

  const setOfficeMember = useCallback((officeId: string, userId: string, role: OfficeMemberRole) => {
    if (!me) return;
    if (!canUser('manageOrg')) { toast('Only an administrator can manage offices.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => execsvc.setOfficeMember(officeId, userId, role), 'Office team updated'); return; }
    mutate((dd) => {
      const x = own(dd, dd.offices, officeId); if (!x) return;
      x.members = [...(x.members ?? []).filter((m) => m.userId !== userId), { userId, officeRole: role }];
      audit(dd, 'Changed an office team', 'office', x.name, x.id);
    });
    toast('Office team updated');
  }, [me, canUser, mutate, toast, workAction]);

  const removeOfficeMember = useCallback((officeId: string, userId: string) => {
    if (!me) return;
    if (!canUser('manageOrg')) { toast('Only an administrator can manage offices.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => execsvc.removeOfficeMember(officeId, userId), 'Removed from the office team'); return; }
    mutate((dd) => {
      const x = own(dd, dd.offices, officeId); if (!x) return;
      x.members = (x.members ?? []).filter((m) => m.userId !== userId);
      if (x.headUserId === userId) x.headUserId = undefined;
      audit(dd, 'Changed an office team', 'office', x.name, x.id);
    });
    toast('Removed from the office team');
  }, [me, canUser, mutate, toast, workAction]);

  const compileReport = useCallback((input: { title: string; kind: ReportPeriodKind; from: string; to: string; label?: string }) => {
    if (!me) return;
    if (!canUser('approve') && !canUser('manageOrg')) { toast('Only an executive or administrator can compile a report.', 'error'); return; }
    if (!input.title.trim() || !input.from || !input.to || input.to < input.from) { toast('Give the report a title and a period that ends after it starts.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => execsvc.compileReport(me.orgId, input), 'Draft report compiled from your records'); return; }
    mutate((dd) => {
      const inP = (iso?: string) => !!iso && iso.slice(0, 10) >= input.from && iso.slice(0, 10) <= input.to;
      const corr = dd.correspondence.filter((c) => c.orgId === me.orgId && inP(c.dateReceived));
      const cIn = corr.filter((c) => c.direction === 'incoming').length, cOut = corr.filter((c) => c.direction === 'outgoing').length;
      const docs = dd.documents.filter((d) => d.orgId === me.orgId && inP(d.createdAt)).length;
      const tasks = dd.tasks.filter((t) => t.orgId === me.orgId);
      const tNew = tasks.filter((t) => inP(t.createdAt)).length, tDone = tasks.filter((t) => inP(t.completedAt)).length;
      const tOver = tasks.filter((t) => !t.archived && !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && t.dueDate.slice(0, 10) <= input.to).length;
      const meet = dd.meetings.filter((m) => m.orgId === me.orgId && m.status === 'Completed' && m.date >= input.from && m.date <= input.to).length;
      const decs = dd.decisions.filter((x) => x.orgId === me.orgId);
      const dNew = decs.filter((x) => x.date >= input.from && x.date <= input.to).length, dDone = decs.filter((x) => x.status === 'Completed').length;
      const dOver = decs.filter((x) => ['Pending', 'In Progress'].includes(x.status) && x.deadline && x.deadline <= input.to).length;
      const counts: Record<string, number> = { correspondence_in: cIn, correspondence_out: cOut, documents_created: docs, tasks_created: tNew, tasks_completed: tDone, tasks_overdue: tOver, meetings_held: meet, decisions_recorded: dNew, decisions_completed: dDone, decisions_overdue: dOver };
      const yr = new Date().getFullYear(); const n = dd.reports.filter((x) => x.orgId === me.orgId).length + 1;
      const now = new Date().toISOString();
      dd.reports.unshift({ id: uid('rep'), orgId: me.orgId, ref: `REP/${yr}/${String(n).padStart(3, '0')}`, title: input.title.trim(), periodKind: input.kind, periodFrom: input.from, periodTo: input.to,
        periodLabel: input.label?.trim() || `${input.from} to ${input.to}`, status: 'Draft', autoCompiled: true, createdBy: me.id, createdAt: now, updatedAt: now, sections: [
          { key: 'highlights', label: 'Highlights and commentary', body: '' },
          { key: 'correspondence', label: 'Correspondence', body: `${cIn} incoming and ${cOut} outgoing items were registered in the period.` },
          { key: 'documents', label: 'Documents', body: `${docs} documents were created in the period.` },
          { key: 'tasks', label: 'Tasks', body: `${tNew} tasks were created and ${tDone} were completed. ${tOver} open tasks were past their due date at the end of the period.` },
          { key: 'meetings', label: 'Meetings', body: `${meet} meetings were held and closed with minutes.` },
          { key: 'decisions', label: 'Executive decisions', body: `${dNew} decisions were recorded and ${dDone} were completed. ${dOver} open decisions were past their deadline at the end of the period.` }] });
      (dd.reports[0] as ExecutiveReport & { counts?: Record<string, number> }).counts = counts;
      audit(dd, 'Compiled a report', 'report', input.title.trim(), dd.reports[0].id);
    });
    toast('Draft report compiled from your records');
  }, [me, canUser, mutate, toast, workAction]);

  const saveReport = useCallback((id: string, title: string, sections: ReportSection[]) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.reports.find((x) => x.id === id);
      if (!cur) { toast('That report is not available to you.', 'error'); return; }
      void workAction(() => execsvc.saveReport(cur, title, sections), 'Report saved'); return;
    }
    mutate((dd) => { const r = own(dd, dd.reports, id); if (!r || r.status !== 'Draft') return; r.title = title; r.sections = sections; r.updatedAt = new Date().toISOString(); audit(dd, 'Edited a report', 'report', r.ref, r.id); });
    toast('Report saved');
  }, [mutate, toast, workAction]);

  const approveReport = useCallback((id: string) => {
    if (!me) return;
    if (BACKEND_MODE) {
      const cur = dbRef.current.reports.find((x) => x.id === id);
      if (!cur) { toast('That report is not available to you.', 'error'); return; }
      void workAction(() => execsvc.approveReportRow(cur), 'Report approved and frozen'); return;
    }
    mutate((dd) => {
      const r = own(dd, dd.reports, id); if (!r || r.status !== 'Draft') return;
      if (r.createdBy === me.id) { toast('You cannot approve a report you prepared. Another authorised officer must approve it.', 'error'); return; }
      if (!canUser('approve')) { toast('Only an authorised approver can approve a report.', 'error'); return; }
      const now = new Date().toISOString();
      r.status = 'Approved'; r.autoCompiled = false; r.approvedBy = me.id; r.approvedAt = now;
      r.snapshot = { compiledAt: r.createdAt, approvedAt: now, approvedBy: me.id, sourceDataAt: r.createdAt, counts: (r as ExecutiveReport & { counts?: Record<string, number> }).counts ?? {} };
      audit(dd, 'Approved a report', 'report', r.ref, r.id);
    });
  }, [me, canUser, mutate, toast, workAction]);

  const archiveReport = useCallback((id: string) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.reports.find((x) => x.id === id);
      if (!cur) { toast('That report is not available to you.', 'error'); return; }
      void workAction(() => execsvc.archiveReportRow(cur), 'Report archived'); return;
    }
    mutate((dd) => { const r = own(dd, dd.reports, id); if (!r || r.status !== 'Approved') return; r.status = 'Archived'; audit(dd, 'Archived a report', 'report', r.ref, r.id); });
    toast('Report archived');
  }, [mutate, toast, workAction]);

  const addBudgetLine = useCallback((input: Omit<BudgetLine, 'id' | 'orgId'>) => {
    if (!canUser('finance')) { toast('Your role cannot manage budgets.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => finsvc.createBudget(me!.orgId, input), 'Budget line added'); return; }
    mutate((dd) => {
      dd.budgets.push({ id: uid('bdg'), orgId: me!.orgId, ...input });
      audit(dd, 'Created budget line', 'finance', `${input.category} · ${fmtMoney(input.allocated)}`);
    });
    toast('Budget line added');
  }, [canUser, mutate, me, fmtMoney, toast, workAction]);

  const addVendor = useCallback((input: Omit<Vendor, 'id' | 'orgId' | 'createdAt'>) => {
    if (!canUser('finance')) { toast('Your role cannot manage vendors.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => finsvc.createVendor(me!.orgId, input), 'Vendor added to the directory'); return; }
    mutate((dd) => {
      dd.vendors.unshift({ id: uid('vnd'), orgId: me!.orgId, createdAt: new Date().toISOString(), ...input });
      audit(dd, 'Added vendor', 'finance', input.name);
    });
    toast('Vendor added to the directory');
  }, [canUser, mutate, me, toast, workAction]);

  const updateVendor = useCallback((id: string, patch: Partial<Vendor>) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.vendors.find((x) => x.id === id);
      if (cur) void workAction(() => finsvc.updateVendorRow(cur, patch), 'Vendor updated');
      return;
    }
    mutate((dd) => {
      const v = own(dd, dd.vendors, id);
      if (v) { Object.assign(v, patch); audit(dd, 'Updated vendor', 'finance', v.name, v.id); }
    });
  }, [mutate, workAction]);

  const addInvoice = useCallback((input: Omit<Invoice, 'id' | 'orgId' | 'ref' | 'createdAt'>): Invoice | null => {
    if (!canUser('finance')) { toast('Your role cannot register invoices.', 'error'); return null; }
    if (BACKEND_MODE) { void workAction(() => finsvc.registerInvoiceRow(me!.orgId, { vendorId: input.vendorId, date: input.date, dueDate: input.dueDate, amount: input.amount, expenseId: input.expenseId }), 'Invoice registered'); return null; }
    let created: Invoice | null = null;
    mutate((dd) => {
      const year = new Date().getFullYear();
      const key = `${me?.orgId}:INV:${year}`;
      const n = (dd.counters[key] || 0) + 1;
      dd.counters[key] = n;
      const inv: Invoice = { id: uid('inv'), orgId: me!.orgId, ref: `INV/${year}/${pad(n, 3)}`, createdAt: new Date().toISOString(), registeredById: me!.id, ...input };
      dd.invoices.unshift(inv);
      created = inv;
      audit(dd, 'Registered invoice', 'finance', `${inv.ref} · ${fmtMoney(inv.amount)}`, inv.id);
    });
    if (created) toast(`Invoice ${(created as Invoice).ref} registered`);
    return created;
  }, [canUser, mutate, me, fmtMoney, toast, workAction]);

  const setInvoiceStatus = useCallback((id: string, status: Invoice['status']) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.invoices.find((x) => x.id === id);
      if (!cur) { toast('That record is not available to you.', 'error'); return; }
      void workAction(() => finsvc.setInvoiceStatusRow(cur, status), `Invoice marked ${status.toLowerCase()}`);
      return;
    }
    mutate((dd) => {
      const inv = own(dd, dd.invoices, id);
      if (!inv) return;
      if (status === 'Approved' && inv.registeredById === me!.id) { toast('You cannot approve an invoice you registered.', 'error'); return; }
      if ((status === 'Paid' || status === 'Partially Paid') && inv.approvedById === me!.id) { toast('You cannot pay an invoice you approved.', 'error'); return; }
      if (status === 'Approved') inv.approvedById = me!.id;
      inv.status = status;
      audit(dd, `Invoice marked ${status.toLowerCase()}`, 'finance', inv.ref, inv.id);
    });
    toast(`Invoice marked ${status}`, status === 'Disputed' || status === 'Cancelled' ? 'error' : 'success');
  }, [mutate, toast, me, workAction]);

  const addAnnouncement = useCallback((input: Omit<Announcement, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => {
    if (!canUser('announce')) { toast('Your role cannot publish announcements.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => opssvc.publishAnnouncement(me!.orgId, input), 'Announcement published'); return; }
    mutate((dd) => {
      dd.announcements.unshift({ id: uid('ann'), orgId: me!.orgId, createdBy: me!.id, createdAt: new Date().toISOString(), ...input });
      audit(dd, 'Published announcement', 'announcement', input.title);
      dd.users.filter((u) => u.orgId === me!.orgId && u.active).forEach((u) => {
        if (input.targetDepartmentId && u.departmentId !== input.targetDepartmentId) return;
        notify(dd, u.id, 'System', `Announcement: ${input.title}`, input.body, { name: 'dashboard' });
      });
    });
    toast('Announcement published');
  }, [canUser, mutate, me, toast, workAction]);

  const addAsset = useCallback((input: Omit<Asset, 'id' | 'orgId' | 'assetCode' | 'createdAt'> & { assetCode?: string }) => {
    if (!canUser('finance')) { toast('Your role cannot manage assets.', 'error'); return; }
    if (BACKEND_MODE) { void workAction(() => opssvc.registerAsset(me!.orgId, input), 'Asset registered'); return; }
    mutate((dd) => {
      const dept = dd.departments.find((x) => x.id === input.departmentId);
      const code = input.assetCode?.trim() || `${dept?.code ?? 'GEN'}/${input.category.slice(0, 3).toUpperCase()}/${new Date().getFullYear()}/${pad(Math.floor(Math.random() * 900) + 100, 3)}`;
      dd.assets.unshift({ id: uid('ast'), orgId: me!.orgId, assetCode: code, createdAt: new Date().toISOString(), ...input });
      audit(dd, 'Registered asset', 'asset', `${code} · ${input.name}`);
    });
    toast('Asset registered');
  }, [canUser, mutate, me, toast, workAction]);

  const setAssetStatus = useCallback((id: string, status: Asset['status'], assignedToId?: string) => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assets.find((x) => x.id === id);
      if (cur) void workAction(() => opssvc.setAssetStatus(cur, status, assignedToId), `Asset marked ${status}`);
      return;
    }
    mutate((dd) => {
      const a = own(dd, dd.assets, id);
      if (!a) return;
      a.status = status;
      if (status === 'Assigned') a.assignedToId = assignedToId;
      if (status === 'Available') a.assignedToId = undefined;
      audit(dd, `Asset ${status.toLowerCase()}`, 'asset', `${a.assetCode} · ${a.name}`, a.id);
    });
    toast(`Asset marked ${status}`, 'info');
  }, [mutate, toast, workAction]);


  /* ── asset loans and custody ── */
  const loanOk: LoanResult = { ok: true };
  const loanNo = (error: string): LoanResult => { toast(error, 'error'); return { ok: false, error }; };
  const loanApprovers = (d: DB) => d.users.filter((u) => u.orgId === me?.orgId && u.active && can(u.role, 'approveLoans'));

  const loanableAssets = useCallback(async (): Promise<LoanableAsset[]> => {
    if (!me) return [];
    if (BACKEND_MODE) { const r = await opssvc.listLoanableAssets(me.orgId); return r.ok && r.data ? r.data : []; }
    const busy = new Set((db.assetLoans ?? []).filter((l) => ['Requested', 'Approved', 'Out'].includes(l.status)).map((l) => l.assetId));
    return db.assets.filter((a) => a.orgId === me.orgId && a.status === 'Available' && !busy.has(a.id))
      .map((a) => ({ id: a.id, assetCode: a.assetCode, name: a.name, category: a.category, serial: a.serial, condition: a.condition, location: a.location }));
  }, [db, me]);

  const requestLoan = useCallback(async (input: opssvc.LoanInput): Promise<LoanResult> => {
    if (!me) return loanNo('Sign in first.');
    if (BACKEND_MODE) {
      const r = await workAction(() => opssvc.requestAssetLoan(me.orgId, input), 'Loan request sent');
      return { ok: r.ok, error: r.error };
    }
    const name = input.itemName.trim();
    if (!name) return loanNo('Say what is being taken out.');
    if (!(input.quantity >= 1)) return loanNo('Check the quantity.');
    if (input.handOffDate && input.expectedReturn && input.expectedReturn < input.handOffDate) return loanNo('The return date cannot be before the hand-off date.');
    const who = input.borrowerId ?? me.id;
    if (who !== me.id && !can(me.role, 'approveLoans')) return loanNo('Your role cannot do that.');
    const a = input.assetId ? dbRef.current.assets.find((x) => x.id === input.assetId && x.orgId === me.orgId) : undefined;
    if (input.assetId && !a) return loanNo('That asset is not available to you.');
    if (a && (a.status !== 'Available' || (dbRef.current.assetLoans ?? []).some((l) => l.assetId === a.id && ['Requested', 'Approved', 'Out'].includes(l.status)))) return loanNo('That asset is already requested or not available.');
    mutate((dd) => {
      dd.assetLoans ??= [];
      const ref = refNext(dd, 'loan', 'GEN');
      dd.assetLoans.unshift({ id: uid('ln'), orgId: me.orgId, loanRef: ref, assetId: a?.id, itemName: name, serial: input.serial?.trim() || a?.serial, quantity: a ? 1 : input.quantity, returnedQuantity: 0,
        purpose: input.purpose, destination: input.destination?.trim() || undefined, borrowerId: who, requestedBy: me.id, handOffDate: input.handOffDate || undefined, expectedReturn: input.expectedReturn || undefined,
        conditionOut: input.conditionOut?.trim() || undefined, status: 'Requested', createdAt: new Date().toISOString() });
      audit(dd, 'Requested equipment loan', 'asset_loan', `${ref} · ${name}`);
      loanApprovers(dd).forEach((u) => notify(dd, u.id, 'System', 'Equipment loan request', `${ref}: ${name}`, { name: 'assets' }));
    });
    toast('Loan request sent');
    return loanOk;
  }, [me, mutate, toast, workAction]);

  /* one guarded change to a loan, shared by the demo actions below */
  const loanStep = (id: string, need: LoanStatus[], bad: string, change: (l: AssetLoan, dd: DB) => string | void, done: string, approverOnly = true): LoanResult => {
    const cur = dbRef.current.assetLoans?.find((x) => x.id === id && x.orgId === me?.orgId);
    if (!cur) return loanNo('That loan is not available to you.');
    if (approverOnly && !can(me?.role, 'approveLoans')) return loanNo('Your role cannot do that. Loans are approved by an administrator or secretary.');
    if (!need.includes(cur.status)) return loanNo(bad);
    let err: string | undefined;
    mutate((dd) => { const l = dd.assetLoans?.find((x) => x.id === id); if (l) { const e = change(l, dd); if (typeof e === 'string') err = e; } });
    if (err) return loanNo(err);
    toast(done);
    return loanOk;
  };

  const decideLoan = useCallback(async (id: string, approve: boolean, note?: string): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const r = await workAction(() => opssvc.decideAssetLoan(cur, approve, note), approve ? 'Loan approved' : 'Loan declined');
      return { ok: r.ok, error: r.error };
    }
    if (!approve && !note?.trim()) return loanNo('Give a reason when declining a request.');
    return loanStep(id, ['Requested'], 'This request has already been decided.', (l, dd) => {
      if (l.borrowerId === me?.id && l.requestedBy === me?.id && !can(me?.role, 'manageOrg')) return 'You cannot approve your own loan request.';
      l.status = approve ? 'Approved' : 'Rejected'; l.decidedBy = me?.id; l.decisionNote = note?.trim() || undefined;
      audit(dd, approve ? 'Approved equipment loan' : 'Declined equipment loan', 'asset_loan', `${l.loanRef} · ${l.itemName}`, l.id);
      notify(dd, l.borrowerId, 'System', approve ? 'Your equipment loan was approved' : 'Your equipment loan was declined', `${l.loanRef}: ${l.itemName}`, { name: 'assets' });
    }, approve ? 'Loan approved' : 'Loan declined');
  }, [me, mutate, toast, workAction]);

  const handOverLoan = useCallback(async (id: string, conditionOut?: string, handOff?: string): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const r = await workAction(() => opssvc.handOverAssetLoan(cur, conditionOut, handOff), 'Handed over');
      return { ok: r.ok, error: r.error };
    }
    return loanStep(id, ['Approved'], 'Only an approved loan can be handed over.', (l, dd) => {
      const d = handOff || dateOnly(0);
      if (l.expectedReturn && l.expectedReturn < d) return 'The return date cannot be before the hand-off date.';
      if (l.assetId) {
        const a = dd.assets.find((x) => x.id === l.assetId);
        if (!a || a.status !== 'Available') return 'That asset is not available to hand over.';
        a.status = 'Assigned'; a.assignedToId = l.borrowerId;
      }
      l.status = 'Out'; l.handOffDate = d; l.handedOverBy = me?.id; if (conditionOut?.trim()) l.conditionOut = conditionOut.trim();
      audit(dd, 'Handed over equipment', 'asset_loan', `${l.loanRef} · ${l.itemName}`, l.id);
      notify(dd, l.borrowerId, 'System', 'Equipment handed over to you', `${l.loanRef}: ${l.itemName}`, { name: 'assets' });
    }, 'Handed over');
  }, [me, mutate, toast, workAction]);

  const returnLoan = useCallback(async (id: string, r: { conditionIn: string; quantity?: number; notes?: string; returnedOn?: string; needsRepair?: boolean }): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const res = await workAction(() => opssvc.returnAssetLoan(cur, r), 'Return recorded');
      return { ok: res.ok, error: res.error };
    }
    if (!r.conditionIn.trim()) return loanNo('Record the condition of the item as it comes back.');
    return loanStep(id, ['Out'], 'Only an item that is out can be returned.', (l, dd) => {
      const got = r.quantity ?? l.quantity - l.returnedQuantity;
      if (got < 1 || got > l.quantity - l.returnedQuantity) return 'Check the quantity.';
      l.returnedQuantity += got; l.conditionIn = r.conditionIn.trim(); l.returnNotes = r.notes?.trim() || undefined; l.receivedBy = me?.id;
      if (l.returnedQuantity >= l.quantity) {
        l.status = 'Returned'; l.returnedOn = r.returnedOn || dateOnly(0);
        const a = l.assetId ? dd.assets.find((x) => x.id === l.assetId) : undefined;
        if (a && a.status === 'Assigned') { a.status = r.needsRepair ? 'Under Repair' : 'Available'; a.assignedToId = undefined; a.condition = l.conditionIn; }
      }
      audit(dd, 'Recorded equipment return', 'asset_loan', `${l.loanRef} · ${l.itemName} · ${l.conditionIn}`, l.id);
      notify(dd, l.borrowerId, 'System', 'Your return was recorded', `${l.loanRef}: ${l.itemName}`, { name: 'assets' });
    }, 'Return recorded');
  }, [me, mutate, toast, workAction]);

  const markLoanLost = useCallback(async (id: string, note: string): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const r = await workAction(() => opssvc.markAssetLoanLost(cur, note), 'Marked as lost');
      return { ok: r.ok, error: r.error };
    }
    if (!note.trim()) return loanNo('Say what happened to the item.');
    return loanStep(id, ['Out'], 'Only an item that is out can be marked lost.', (l, dd) => {
      l.status = 'Lost'; l.returnNotes = note.trim();
      const a = l.assetId ? dd.assets.find((x) => x.id === l.assetId) : undefined;
      if (a && a.status === 'Assigned') { a.status = 'Lost'; a.assignedToId = undefined; }
      audit(dd, 'Marked loaned equipment lost', 'asset_loan', `${l.loanRef} · ${l.itemName}`, l.id);
    }, 'Marked as lost');
  }, [me, mutate, toast, workAction]);

  const cancelLoan = useCallback(async (id: string): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const r = await workAction(() => opssvc.cancelAssetLoan(cur), 'Request cancelled');
      return { ok: r.ok, error: r.error };
    }
    const cur = dbRef.current.assetLoans?.find((x) => x.id === id && x.orgId === me?.orgId);
    if (cur && !(cur.requestedBy === me?.id || cur.borrowerId === me?.id || can(me?.role, 'approveLoans'))) return loanNo('Your role cannot do that.');
    return loanStep(id, ['Requested', 'Approved'], 'Only a request that is not yet handed over can be cancelled.', (l, dd) => {
      l.status = 'Cancelled'; audit(dd, 'Cancelled equipment loan', 'asset_loan', `${l.loanRef} · ${l.itemName}`, l.id);
    }, 'Request cancelled', false);
  }, [me, mutate, toast, workAction]);

  const editLoan = useCallback(async (id: string, input: Omit<opssvc.LoanInput, 'assetId' | 'borrowerId'>): Promise<LoanResult> => {
    if (BACKEND_MODE) {
      const cur = dbRef.current.assetLoans?.find((x) => x.id === id);
      if (!cur) return loanNo('That loan is not available to you.');
      const r = await workAction(() => opssvc.editAssetLoan(cur, input), 'Loan updated');
      return { ok: r.ok, error: r.error };
    }
    if (!input.itemName.trim()) return loanNo('Check the loan details.');
    return loanStep(id, ['Requested', 'Approved', 'Out'], 'A closed loan cannot be edited.', (l, dd) => {
      if (!(input.quantity >= 1) || input.quantity < l.returnedQuantity || (l.assetId && input.quantity !== 1)) return 'Check the quantity.';
      if (input.handOffDate && input.expectedReturn && input.expectedReturn < input.handOffDate) return 'The return date cannot be before the hand-off date.';
      Object.assign(l, { itemName: input.itemName.trim(), serial: input.serial?.trim() || undefined, quantity: input.quantity, purpose: input.purpose, destination: input.destination?.trim() || undefined,
        handOffDate: input.handOffDate || undefined, expectedReturn: input.expectedReturn || undefined, conditionOut: input.conditionOut?.trim() || undefined });
      audit(dd, 'Edited equipment loan', 'asset_loan', `${l.loanRef} · ${l.itemName}`, l.id);
    }, 'Loan updated');
  }, [me, mutate, toast, workAction]);

  /* ── AI seats, feature flags, brand, profile photo ── */

  const aiSeatsUsed = useMemo(() => users.filter((u) => u.aiEnabled).length, [users]);

  const setUserAI = useCallback((userId: string, enabled: boolean) => {
    if (!canUser('manageUsers')) { toast('Only administrators manage AI seats.', 'error'); return; }
    if (enabled && aiSeatsUsed >= (org?.aiSeats ?? 0)) { toast('All AI seats are allocated. Upgrade the plan to add more.', 'error'); return; }
    mutate((dd) => {
      const u = own(dd, dd.users, userId);
      if (!u) return;
      u.aiEnabled = enabled;
      audit(dd, enabled ? 'Granted AI access' : 'Revoked AI access', 'user', `${u.name} (${u.email})`, u.id);
    });
    toast(enabled ? 'AI access granted' : 'AI access revoked', 'info');
  }, [canUser, aiSeatsUsed, org, mutate, toast]);

  const setFlags = useCallback((patch: Partial<FeatureFlags>) => {
    if (!canUser('manageOrg')) { toast('Only administrators change module visibility.', 'error'); return; }
    mutate((dd) => {
      const o = dd.orgs.find((x) => x.id === me!.orgId);
      if (o) { o.flags = { ...o.flags, ...patch }; audit(dd, 'Updated module visibility', 'organisation', Object.entries(patch).map(([k, v]) => `${k}: ${v ? 'on' : 'off'}`).join(', '), o.id); }
    });
    toast('Module visibility updated');
  }, [canUser, mutate, me, toast]);

  const setBrand = useCallback((patch: Partial<OrgBrand> & { website?: string; logoUrl?: string; currency?: Organisation['currency'] }) => {
    if (!canUser('manageOrg')) { toast('Only administrators change branding.', 'error'); return; }
    mutate((dd) => {
      const o = dd.orgs.find((x) => x.id === me!.orgId);
      if (!o) return;
      if (patch.primary !== undefined || patch.secondary !== undefined) o.brand = { ...o.brand, ...patch };
      if (patch.website !== undefined) o.website = patch.website;
      if (patch.logoUrl !== undefined) {
        o.logoUrl = patch.logoUrl;
        const curBrand = loadOrgBranding();
        saveOrgBranding({ ...curBrand, name: curBrand.name || o.name, logo: patch.logoUrl || '' });
      }
      if (patch.currency !== undefined) o.currency = patch.currency;
      audit(dd, 'Updated organisation branding', 'organisation', o.name, o.id);
    });
    toast('Branding saved');
  }, [canUser, mutate, me, toast]);

  const setProfilePhoto = useCallback(async (dataUrl: string | undefined): Promise<{ ok: boolean; error?: string }> => {
    if (BACKEND_MODE) {
      const r = await idn.saveMyProfile({ avatar: dataUrl ?? 'remove' });
      if (!r.ok) { toast(r.error ?? 'Could not save your photo.', 'error'); return { ok: false, error: r.error }; }
    }
    mutate((dd) => {
      const u = dd.users.find((x) => x.id === me?.id && x.orgId === me?.orgId);
      if (u) { u.photo = dataUrl; audit(dd, dataUrl ? 'Updated profile photo' : 'Removed profile photo', 'user', u.name, u.id); }
    });
    toast(dataUrl ? 'Profile photo updated' : 'Profile photo removed', 'info');
    return { ok: true };
  }, [me, mutate, toast]);

  const flag = useCallback((k: FlagKey): boolean => org?.flags?.[k] ?? false, [org]);
  const moduleOn = useCallback((key: string): boolean => {
    const m = org?.modules;
    if (!BACKEND_MODE || !m) return true;          // demo mode, or states not readable: never hide work
    return m[key] === undefined ? true : m[key] === 'active';
  }, [org]);
  const sector = useMemo<SectorConfig | null>(() => org?.sectorConfig ?? bundledSector(org?.sector ?? (org ? sectorForOrgType(org.type) : undefined)), [org]);
  const myAI = useMemo(() => flag('ai') && (me?.aiEnabled ?? false), [flag, me]);

  /* ── value ── */

  const value: StoreCtx = {
    db, me, org, departments, users, route, nav,
    backend: BACKEND_MODE, lastInviteEmailed: () => lastInviteEmailed.current, resendInvite, authState, createWorkspace, recheckWorkspace, chooseDeviceToSignOut,
    login, demoLogin, logout, sync: syncStatus, syncOps, retrySync, resolveSync,
    registerSignup, resendCode, verifyEmail, changeSignupEmail, demoMailFor,
    completeSetup, changePassword, updateProfile,
    mySessions, revokeSession, revokeOtherSessions, touchSession, securityLog, logEvent,
    toasts, toast, dismissToast,
    nextRef, canUser, searchAll, askAssistant,
    registerCorrespondence, updateCorrespondence, respondCorrespondence,
    addDocument, docDownload, offlineStart, offlineCopies, offlinePolicy, saveOffline, removeOffline, openOffline, savePolicy, beginExternalEdit, finishExternalEdit, addServerVersion, saveEditorVersion, abandonExternalEdit, renewEditLock, addDocumentVersion, updateDocument, restoreVersion, addComment, replyComment, minuteDocument, createDelegation, revokeDelegation, offboardPreview, offboardUser, saveNote, setNoteFlag, deleteNote,
    addDocTag, removeDocTag, lockDocument, unlockDocument, shareDocument, unshareDocument,
    compressDocument, secureDeleteDocument,
    createMatter, updateMatter, addMatterNote, linkToMatter,
    createMeeting, updateMeeting, setMeetingResponse, completeMeeting,
    createTask, updateTask, decideApproval, canDecideApproval, requestApproval, cancelApproval, approvalDelegations, createApprovalDelegation, revokeApprovalDelegation, createMemo, registerEmail,
    archiveRecord, restoreRecord,
    addContact, updateContact, addDepartment, updateDepartment,
    addUser, updateUser, updateOrg, setNotificationPrefs,
    markNotificationRead, markAllNotificationsRead,
    resetDemo,
    addFinanceTxn, setFinanceStatus, recordDecision, setDecisionStatus, saveOffice, setOfficeMember, removeOfficeMember, compileReport, saveReport, approveReport, archiveReport, addBudgetLine, addVendor, updateVendor,
    addInvoice, setInvoiceStatus, addAnnouncement, addAsset, setAssetStatus,
    requestLoan, decideLoan, handOverLoan, returnLoan, markLoanLost, cancelLoan, editLoan, loanableAssets,
    fmtMoney, budgetSpent, pettyCashBalance,
    setUserAI, aiSeatsUsed, setFlags, setBrand, setProfilePhoto, flag, moduleOn, sector, myAI, reloadWorkspace: refreshWorkspace, orgChoices, switchOrganisation,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* keep d() referenced for potential seed-relative UIs */
void d;
export type { EmailRecord };
