import type { Route } from './types';

/* Quick Access: a short, per-user list of shortcuts. Every entry maps to a
   route that exists in the router, and is filtered by what the signed-in
   user may open, so a saved shortcut can never reveal a hidden module.     */

export const QA_MAX = 5;

export type QAId =
  | 'documents' | 'approvals' | 'tasks' | 'calendar' | 'meetings' | 'correspondence'
  | 'matters' | 'notes' | 'contacts' | 'reports' | 'archive' | 'finance'
  | 'deadlines' | 'announcements' | 'assets' | 'departments' | 'admin';

export interface QAContext {
  flag: (k: 'finance' | 'assets' | 'announcements' | 'deadlines') => boolean;
  canManage: boolean; // admin console access
}

export interface QAEntry {
  id: QAId;
  label: string;
  route: Route['name'];
  available?: (c: QAContext) => boolean;
}

export const QA_CATALOGUE: QAEntry[] = [
  { id: 'documents', label: 'Documents', route: 'documents' },
  { id: 'approvals', label: 'Approvals', route: 'approvals' },
  { id: 'tasks', label: 'Tasks', route: 'tasks' },
  { id: 'calendar', label: 'Calendar', route: 'calendar' },
  { id: 'meetings', label: 'Meetings', route: 'meetings' },
  { id: 'correspondence', label: 'Correspondence', route: 'correspondence' },
  { id: 'matters', label: 'Matters', route: 'matters' },
  { id: 'notes', label: 'Notes', route: 'notes' },
  { id: 'contacts', label: 'Contacts', route: 'contacts' },
  { id: 'reports', label: 'Reports', route: 'reports' },
  { id: 'archive', label: 'Archive', route: 'archive' },
  { id: 'departments', label: 'Departments', route: 'departments' },
  { id: 'finance', label: 'Finance', route: 'finance', available: (c) => c.flag('finance') },
  { id: 'deadlines', label: 'Deadlines', route: 'deadlines', available: (c) => c.flag('deadlines') },
  { id: 'announcements', label: 'Announcements', route: 'announcements', available: (c) => c.flag('announcements') },
  { id: 'assets', label: 'Assets', route: 'assets', available: (c) => c.flag('assets') },
  { id: 'admin', label: 'Admin Console', route: 'admin', available: (c) => c.canManage },
];

export const QA_DEFAULTS: QAId[] = ['documents', 'approvals', 'tasks', 'calendar', 'meetings'];

const key = (userId: string) => `cortexa.qa.v1.${userId}`;

export function availableEntries(ctx: QAContext): QAEntry[] {
  return QA_CATALOGUE.filter((e) => !e.available || e.available(ctx));
}

/** Read the user's saved list, dropping anything unknown or no longer permitted. */
export function loadQuickAccess(userId: string, ctx: QAContext): QAId[] {
  const allowed = new Set(availableEntries(ctx).map((e) => e.id));
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(key(userId)) ?? 'null'); } catch { /* storage blocked */ }
  const list = Array.isArray(saved) ? (saved as unknown[]) : QA_DEFAULTS;
  const out: QAId[] = [];
  for (const v of list) {
    if (typeof v === 'string' && allowed.has(v as QAId) && !out.includes(v as QAId)) out.push(v as QAId);
    if (out.length === QA_MAX) break;
  }
  return out;
}

export function saveQuickAccess(userId: string, list: QAId[]): void {
  try { localStorage.setItem(key(userId), JSON.stringify(list.slice(0, QA_MAX))); } catch { /* applies for this visit only */ }
}
