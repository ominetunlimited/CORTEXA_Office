import { lazy, type ComponentType } from 'react';
import type { Route } from './types';

/* Route-level code splitting.
   Every screen except the Dashboard is loaded on demand, and the loaders are
   shared so the same module can be prefetched (on idle, and when the pointer
   or keyboard reaches a navigation item) before the person clicks.
   A stale or failed chunk (for example right after a new release) is retried
   once, then the page reloads once to pick up the fresh build.             */

type Loader = () => Promise<{ default: ComponentType }>;
const L = <T extends Record<string, unknown>>(imp: () => Promise<T>, key: keyof T): Loader =>
  () => imp().then((m) => ({ default: m[key] as ComponentType }));

const loaders = {
  correspondence: L(() => import('../views/Correspondence'), 'Correspondence'),
  matters: L(() => import('../views/Matters'), 'Matters'),
  documents: L(() => import('../views/Documents'), 'Documents'),
  meetings: L(() => import('../views/Meetings'), 'Meetings'),
  approvals: L(() => import('../views/Approvals'), 'ApprovalsView'),
  workflows: L(() => import('../views/Workflows'), 'WorkflowsView'),
  account: L(() => import('../views/Account'), 'Account'),
  notes: L(() => import('../views/Notes'), 'NotesView'),
  connect: L(() => import('../views/Connect'), 'Connect'),
  chat: L(() => import('../views/Chat'), 'ChatView'),
  scan: L(() => import('../views/Scan'), 'ScanView'),
  tasks: L(() => import('../views/TasksView'), 'TasksView'),
  calendar: L(() => import('../views/CalendarView'), 'CalendarView'),
  contacts: L(() => import('../views/People'), 'ContactsView'),
  departments: L(() => import('../views/People'), 'DepartmentsView'),
  archive: L(() => import('../views/ArchiveView'), 'ArchiveView'),
  secretary: L(() => import('../views/Desk'), 'SecretaryDesk'),
  executive: L(() => import('../views/Desk'), 'ExecutiveDesk'),
  reports: L(() => import('../views/Reports'), 'Reports'),
  admin: L(() => import('../views/Admin'), 'Admin'),
  ominetAdmin: L(() => import('../views/OminetAdminCentre'), 'OminetAdminCentre'),
  finance: L(() => import('../views/Finance'), 'FinanceView'),
  deadlines: L(() => import('../views/Operations'), 'DeadlinesView'),
  announcements: L(() => import('../views/Operations'), 'AnnouncementsView'),
  assets: L(() => import('../views/Operations'), 'AssetsView'),
  contracts: L(() => import('../views/EnterpriseSuite'), 'ContractsView'),
  projects: L(() => import('../views/EnterpriseSuite'), 'ProjectsView'),
  procurement: L(() => import('../views/EnterpriseSuite'), 'ProcurementView'),
  hr: L(() => import('../views/EnterpriseSuite'), 'HrAdminView'),
  cloud: L(() => import('../views/CloudStorageHub'), 'CloudStorageHub'),
  blog: L(() => import('../views/BlogView'), 'BlogView'),
  visitors: L(() => import('../views/OfficeOpsSuite'), 'VisitorsView'),
  inventory: L(() => import('../views/OfficeOpsSuite'), 'InventoryView'),
  fleet: L(() => import('../views/OfficeOpsSuite'), 'FleetView'),
  facilities: L(() => import('../views/OfficeOpsSuite'), 'FacilitiesView'),
  helpdesk: L(() => import('../views/OfficeGovernanceSuite'), 'HelpdeskView'),
  travel: L(() => import('../views/OfficeGovernanceSuite'), 'TravelView'),
  compliance: L(() => import('../views/OfficeGovernanceSuite'), 'ComplianceView'),
  payroll: L(() => import('../views/OfficeGovernanceSuite'), 'PayrollView'),
  serviceDesk: L(() => import('../views/OfficeGovernanceSuite'), 'ServiceDeskView'),
  hierarchy: L(() => import('../views/OrgHierarchyView'), 'OrgHierarchyView'),
} as const;

export type ViewKey = keyof typeof loaders;

const RELOAD_KEY = 'cortexa.chunk-reload';

function withRecovery(load: Loader): Loader {
  return () =>
    load().catch(() => load().catch((err) => {
      let already = false;
      try { already = !!sessionStorage.getItem(RELOAD_KEY); sessionStorage.setItem(RELOAD_KEY, '1'); } catch { /* ignore */ }
      if (!already) { window.location.reload(); return new Promise<never>(() => undefined); }
      throw err;
    }));
}

export const View = Object.fromEntries(
  (Object.keys(loaders) as ViewKey[]).map((k) => [k, lazy(withRecovery(loaders[k]))]),
) as Record<ViewKey, React.LazyExoticComponent<ComponentType>>;

const warmed = new Set<ViewKey>();
export function prefetchView(k: ViewKey) {
  if (warmed.has(k)) return;
  warmed.add(k);
  loaders[k]().catch(() => warmed.delete(k));
}

/* map a route name to its view key (for hover prefetch) */
export function viewForRoute(name: Route['name']): ViewKey | null {
  switch (name) {
    case 'desk-secretary': return 'secretary';
    case 'desk-executive': return 'executive';
    case 'matter': return 'matters';
    case 'meeting': return 'meetings';
    case 'ominet-admin': return 'ominetAdmin';
    case 'service-desk': return 'serviceDesk';
    default: return (name in loaders ? (name as ViewKey) : null);
  }
}

/* Warm every screen quietly once the first one is on screen. Skipped on data
   saver or very slow connections. Each module is fetched in idle time, one at
   a time, so it never competes with what the person is doing. */
export function prefetchAllWhenIdle() {
  const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType ?? ''))) return;
  const keys = Object.keys(loaders) as ViewKey[];
  const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => number };
  const idle = (cb: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 4000 }) : window.setTimeout(cb, 1500));
  const next = () => { const k = keys.shift(); if (!k) return; prefetchView(k); idle(next); };
  idle(next);
}
