import { useRecordSearch, type HitKind } from '../lib/useRecordSearch';
import { usePrefs } from '../lib/usePrefs';
import { LOCK_EVENT, idleSignOutMs } from '../lib/lock';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { Route, NotificationItem } from '../lib/types';
import { relTime, cx, fmtTime12, daysUntil } from '../lib/utils';
import { useNetwork, queueSize } from '../lib/offline';
import { SyncPanel } from './SyncPanel';
import { Drawer, Avatar, RoleBadge, Chip, ToastHost, CopyActionButton } from './ui';
import { draftOfficialDocument, scanRegisterAnomalies } from '../lib/register-ai';
import { QAHost, type QAKey } from './quick';
import {
  IcHome, IcGrid, IcInbox, IcStamp, IcBranch, IcLink, IcEnvelope, IcSeal, IcFile, IcUsers, IcCheckSquare,
  IcCalendar, IcBook, IcColumns, IcChart, IcArchive, IcShield, IcBell, IcSearch,
  IcSpark, IcPlus, IcLogout, IcLock, IcMenu, IcX, IcSend, IcChevD, IcMail,
  IcPaperclip, IcRegistry, IcClock, IcCheck, IcScan, IcEye, IcSheet, IcPdf,
  IcHybrid, IcArrowLeft, IcChevR, IcLightMode, IcDarkMode, IcChat, type IcProps,
} from './icons';
import { SESSION_ABS_MS } from '../lib/security';
import { BrandHorizontalAuto, BrandSymbol } from './brand';
import { prefetchView, viewForRoute } from '../lib/views';
import { ROUTE_MODULE } from '../lib/sectors';
import {
  getThemeChoice, setThemeChoice, THEME_OPTIONS, type ThemeChoice,
} from '../lib/theme';
import {
  getActiveOfficeSchema, getActiveWorkMode, setActiveOfficeSchema, setActiveWorkMode,
  OFFICE_SCHEMA_EVENT, OFFICE_WORK_MODES, type WorkMode,
} from '../lib/office-schemas';
import { OfficeBlueprintModal } from './OfficeBlueprintModal';
import { CHAT_EVENT, getUnreadCount, loadChatState } from '../lib/chat-service';
import { ACCESS_TOKEN_EVENT, checkModuleAccess, moduleForRoute } from '../lib/access-control';
import { GeometricField } from './GeometricField';
import {
  ORG_BRANDING_EVENT,
  brandInitials,
  hasCustomOrgBranding,
  loadOrgBranding,
  type OrgBranding,
} from '../lib/org-branding';
import { OMINET_EVENT, canAccessOminetAdmin } from '../lib/ominet-platform';

const TITLES: Record<string, string> = {
  dashboard: 'Workspace',
  'desk-secretary': 'Secretary Desk',
  'desk-executive': 'Executive Desk',
  correspondence: 'Correspondence',
  matters: 'Matters',
  matter: 'Matter File',
  documents: 'Documents',
  scan: 'Scan & OCR',
  meetings: 'Meetings',
  meeting: 'Meeting',
  tasks: 'Tasks',
  calendar: 'Calendar',
  contacts: 'Contacts',
  departments: 'Departments',
  reports: 'Reports',
  archive: 'Archive',
  admin: 'Administration',
  search: 'Search',
  account: 'Profile & Security',
  finance: 'Finance',
  deadlines: 'Deadline Centre',
  announcements: 'Announcements',
  assets: 'Assets',
  approvals: 'Approvals',
  workflows: 'Pipelines',
  notes: 'Notes',
  connect: 'Connect',
  chat: 'Office Chat',
  'ominet-admin': 'Ominet Admin Centre',
  contracts: 'Contracts',
  projects: 'Projects',
  procurement: 'Procurement',
  hr: 'HR Administration',
  cloud: 'Cloud Storage',
  blog: 'Blog & Feature Guide',
  visitors: 'Front Desk & Visitors',
  inventory: 'Inventory & Store',
  fleet: 'Fleet & Vehicles',
  facilities: 'Facilities & Rooms',
  helpdesk: 'Helpdesk & Requests',
  travel: 'Travel & Expenses',
  compliance: 'Compliance & Risk',
  payroll: 'Payroll Prep',
  'service-desk': 'Service Desk',
  hierarchy: 'Positions & Hierarchy',
};

type RailCat = 'workspace' | 'registry' | 'suite' | 'workflow' | 'ops' | 'organisation' | 'admin';

/* Honest connectivity notice — stays silent when online */
function NetworkStatus() {
  const { toast, backend, sync } = useStore();
  const [panel, setPanel] = useState(false);
  const onSynced = React.useCallback(() => { toast('Back online', 'success'); }, [toast]);
  const net = useNetwork(onSynced);
  const pending = queueSize();

  if (!backend) {
    if (net === 'online') return null;
    return (
      <span
        role="status"
        className={cx(
          'hidden sm:inline-flex items-center gap-1.5 chip text-[10.5px]',
          net === 'offline' ? 'bg-clay-100 text-clay-700' : 'bg-brass-100 text-brass-700',
        )}
      >
        <span className={cx('dot', net === 'offline' ? 'bg-clay-500' : 'bg-brass-500')} />
        {net === 'offline' ? `Offline${pending ? ` · ${pending}` : ''}` : 'Reconnecting'}
      </span>
    );
  }
  const n = sync.pending + sync.failed + sync.conflicts;
  const meta: Record<typeof sync.state, { label: string; cls: string; dot: string; title: string }> = {
    online: { label: 'Online', cls: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600', title: 'Connected. Everything is saved on the server.' },
    offline: { label: `Offline${n ? ` · ${n} waiting` : ''}`, cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'Offline. Changes will sync when reconnected.' },
    syncing: { label: 'Syncing…', cls: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500', title: 'Sending saved changes to the server.' },
    pending: { label: `${n} pending`, cls: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500', title: 'Changes waiting to sync.' },
    failed: { label: 'Sync failed', cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'Some changes could not be sent.' },
    attention: { label: sync.conflicts ? `${sync.conflicts} conflict` : 'Review', cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'Review sync status.' },
  };
  const m = meta[sync.state];
  return (
    <>
      <button type="button" onClick={() => setPanel(true)} title={m.title} className={cx('inline-flex items-center gap-1.5 chip cursor-pointer', m.cls)}>
        <span className={cx('dot', m.dot)} />{m.label}
      </button>
      {panel && <SyncPanel open onClose={() => setPanel(false)} />}
    </>
  );
}

/* Atmosphere Swatch Popover matching Design Direction 03 */
function AtmospherePopover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [choice, setChoice] = useState<ThemeChoice>(() => getThemeChoice());
  useEffect(() => {
    const sync = () => setChoice(getThemeChoice());
    window.addEventListener('cortexa:theme-change', sync);
    return () => window.removeEventListener('cortexa:theme-change', sync);
  }, []);

  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        role="radiogroup"
        aria-label="Choose your working atmosphere"
        className="fixed right-4 sm:right-6 top-[68px] z-50 w-[264px] rounded-[18px] border border-line bg-card p-3.5 shadow-2xl anim-pop"
      >
        <p className="font-display font-semibold text-[12px] text-ink px-1.5 mb-2.5">Choose your working atmosphere</p>
        <div className="space-y-1">
          {THEME_OPTIONS.map((o) => {
            const active = choice === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => { setChoice(o.value); setThemeChoice(o.value); }}
                className={cx(
                  'w-full flex items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-colors cursor-pointer border',
                  active
                    ? 'bg-surface-elevated border-line text-ink'
                    : 'bg-transparent border-transparent hover:bg-surface-elevated/70 text-ink-soft',
                )}
              >
                <span className="w-[26px] h-[26px] rounded-[8px] flex overflow-hidden border border-line shrink-0" aria-hidden="true">
                  <i className="flex-1" style={{ background: o.swatch[0] }} />
                  <i className="flex-1" style={{ background: o.swatch[1] }} />
                  <i className="flex-1" style={{ background: o.swatch[2] }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11.5px] font-semibold text-ink leading-tight">{o.label}</span>
                  <span className="block text-[10px] text-ink-faint leading-tight mt-0.5 truncate">{o.description}</span>
                </span>
                {active && <IcCheck size={14} className="text-pine-600 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/* Atmosphere Glyph using unified Ominet Digital icons */
function AtmosphereGlyph() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    const sync = () => setDark(document.documentElement.dataset.theme === 'dark');
    window.addEventListener('cortexa:theme-change', sync);
    return () => window.removeEventListener('cortexa:theme-change', sync);
  }, []);
  return dark ? <IcLightMode size={17} /> : <IcDarkMode size={17} />;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const {
    me, org, db, route, nav, logout, canUser, toast,
    markNotificationRead, markAllNotificationsRead, canDecideApproval,
    touchSession, flag, moduleOn, sector, orgChoices, switchOrganisation,
    offlineStart, backend,
  } = useStore();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerCat, setDrawerCat] = useState<RailCat | 'all'>('workspace');
  const [drawerQ, setDrawerQ] = useState('');
  const [themeOpen, setThemeOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const [orgMenu, setOrgMenu] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [qa, setQa] = useState<QAKey>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);

  const [schemaId, setSchemaId] = useState(() => getActiveOfficeSchema(org?.sector).id);
  const [workMode, setWorkMode] = useState<WorkMode>(() => getActiveWorkMode(org?.sector));
  const [chatTick, setChatTick] = useState(0);
  const [tokenTick, setTokenTick] = useState(0);
  const [orgBrand, setOrgBrand] = useState<OrgBranding>(loadOrgBranding);

  useEffect(() => {
    const sync = () => {
      setSchemaId(getActiveOfficeSchema(org?.sector).id);
      setWorkMode(getActiveWorkMode(org?.sector));
    };
    window.addEventListener(OFFICE_SCHEMA_EVENT, sync);
    return () => window.removeEventListener(OFFICE_SCHEMA_EVENT, sync);
  }, [org?.sector]);

  useEffect(() => {
    const onChat = () => setChatTick((n) => n + 1);
    const onToken = () => setTokenTick((n) => n + 1);
    const onBrand = () => setOrgBrand(loadOrgBranding());
    window.addEventListener(CHAT_EVENT, onChat);
    window.addEventListener(ACCESS_TOKEN_EVENT, onToken);
    window.addEventListener(ORG_BRANDING_EVENT, onBrand);
    return () => {
      window.removeEventListener(CHAT_EVENT, onChat);
      window.removeEventListener(ACCESS_TOKEN_EVENT, onToken);
      window.removeEventListener(ORG_BRANDING_EVENT, onBrand);
    };
  }, []);

  const hasBrand = hasCustomOrgBranding(orgBrand);
  const headerOrgName = (hasBrand && orgBrand.name) || org?.name || 'Ominet Digital';
  const headerOrgLogo = orgBrand.logo || org?.logoUrl || '';

  const chatUnread = useMemo(() => {
    if (!me) return 0;
    const st = loadChatState();
    return getUnreadCount(st, me);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, chatTick, tokenTick]);

  const activeSchema = useMemo(() => getActiveOfficeSchema(org?.sector), [org?.sector, schemaId]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeModeLabel = OFFICE_WORK_MODES.find((m) => m.value === workMode)?.shortLabel ?? 'Hybrid';

  const { prefs } = usePrefs(me?.id);

  /* Session lifecycle */
  useEffect(() => {
    const touch = () => touchSession();
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    const iv = window.setInterval(() => {
      const sid = db.session.sessionId;
      const s = sid ? db.sessions.find((x) => x.id === sid) : undefined;
      if (!s) return;
      if (Date.now() - s.lastSeen > idleSignOutMs(prefs.lockMinutes)) {
        logout(prefs.lockMinutes > 0 ? 'Signed out after 4 hours of inactivity.' : 'Signed out after 30 minutes of inactivity.');
      } else if (Date.now() - s.createdAt > SESSION_ABS_MS) {
        logout('Session expired after 12 hours. Please sign in again.');
      }
    }, 30000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(iv);
    };
  }, [db.session.sessionId, db.sessions, touchSession, logout, prefs.lockMinutes]);

  /* Global keyboard shortcuts */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('cortexa:focus-search'));
      } else if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [drawerOpen]);

  const myNotifs = useMemo(
    () => db.notifications.filter((n) => n.userId === me?.id).sort((a, b) => b.at.localeCompare(a.at)),
    [db.notifications, me],
  );
  const unread = myNotifs.filter((n) => !n.read).length;

  const overdueTasks = useMemo(
    () => db.tasks.filter((t) => t.orgId === me?.orgId && !t.archived && !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && daysUntil(t.dueDate) < 0).length,
    [db.tasks, me],
  );
  const pendingApprovals = useMemo(() => {
    if (!me) return 0;
    return db.approvals.filter((a) => canDecideApproval(a)).length;
  }, [db.approvals, me, canDecideApproval]);

  const navTo = (r: Route) => { nav(r); setDrawerOpen(false); };

  const unitTerm = sector?.terminology?.unit ?? 'Department';
  const unitPlural = /s$/i.test(unitTerm) ? unitTerm : `${unitTerm}s`;
  const [ominetTick, setOminetTick] = useState(0);
  useEffect(() => {
    const syncOminet = () => setOminetTick((n) => n + 1);
    window.addEventListener(OMINET_EVENT, syncOminet);
    return () => window.removeEventListener(OMINET_EVENT, syncOminet);
  }, []);
  const showAdmin = canUser('manageOrg') || canUser('viewAudit') || canUser('manageUsers');
  const showOwnerAdmin = useMemo(() => canAccessOminetAdmin(me?.email), [me?.email, ominetTick]); // eslint-disable-line react-hooks/exhaustive-deps

  type DrawerItem = { name: Route['name']; tab?: string; label: string; spec?: string; icon: (p: IcProps) => React.ReactElement; count?: number; urgent?: boolean };
  type DrawerGroup = { cat: RailCat; title: string; railLabel: string; icon: (p: IcProps) => React.ReactElement; items: DrawerItem[] };

  const opsItems: DrawerItem[] = [];
  if (flag('finance')) opsItems.push({ name: 'finance', label: 'Finance', icon: IcChart });
  if (flag('deadlines')) opsItems.push({ name: 'deadlines', label: 'Deadline Centre', icon: IcClock });
  if (flag('announcements')) opsItems.push({ name: 'announcements', label: 'Announcements', icon: IcBell });
  if (flag('assets')) opsItems.push({ name: 'assets', label: 'Assets', icon: IcColumns });

  const GROUPS: DrawerGroup[] = useMemo(() => {
    const raw: DrawerGroup[] = [
      {
        cat: 'workspace',
        title: 'Your workspace',
        railLabel: 'Home',
        icon: IcHome,
        items: [
          { name: 'dashboard', label: 'Command Centre', icon: IcGrid },
          { name: 'desk-executive', label: 'Executive Desk', icon: IcStamp },
          { name: 'desk-secretary', label: 'Secretary Desk', icon: IcInbox },
        ],
      },
      {
        cat: 'registry',
        title: 'Registry & records',
        railLabel: 'Registry',
        icon: IcRegistry,
        items: [
          { name: 'correspondence', label: 'Correspondence', icon: IcEnvelope },
          { name: 'matters', label: 'Matters', icon: IcSeal },
          { name: 'documents', label: 'Documents', spec: 'DOC · XLS · PDF', icon: IcFile },
          { name: 'archive', label: 'Archive', icon: IcArchive },
          { name: 'scan', label: 'Scan & OCR', spec: 'CAPTURE', icon: IcScan },
        ],
      },
      {
        cat: 'suite',
        title: 'Office Suite & notes',
        railLabel: 'Suite',
        icon: IcFile,
        items: [
          { name: 'documents', tab: 'word', label: 'CORTEXA Word', spec: 'DOC · DOCX · ODT', icon: IcFile },
          { name: 'documents', tab: 'sheet', label: 'CORTEXA Sheet', spec: 'XLS · XLSX · CSV', icon: IcSheet },
          { name: 'documents', tab: 'pdf', label: 'CORTEXA PDF', spec: 'VIEW · OCR · SIGN', icon: IcPdf },
          { name: 'cloud', label: 'Cloud Storage', spec: '12 PROVIDERS', icon: IcArchive },
          { name: 'notes', label: 'Notes', icon: IcBook },
        ],
      },
      {
        cat: 'workflow',
        title: 'Collaboration & workflow',
        railLabel: 'Flow',
        icon: IcLink,
        items: [
          { name: 'chat', label: 'Office Chat', spec: backend ? 'PREVIEW' : undefined, icon: IcChat, count: chatUnread },
          { name: 'connect', label: 'CORTEXA Connect', icon: IcLink },
          { name: 'meetings', label: 'Meetings', icon: IcUsers },
          { name: 'approvals', label: 'Approvals', icon: IcStamp, count: pendingApprovals },
          { name: 'workflows', label: 'Pipelines', icon: IcBranch },
          { name: 'tasks', label: 'Tasks', icon: IcCheckSquare, count: overdueTasks, urgent: overdueTasks > 0 },
          { name: 'calendar', label: 'Calendar', icon: IcCalendar },
        ],
      },
      {
        cat: 'ops',
        title: 'Office operations',
        railLabel: 'Ops',
        icon: IcClock,
        items: [
          { name: 'visitors', label: 'Front Desk & Visitors', spec: 'MAILROOM', icon: IcUsers },
          { name: 'inventory', label: 'Inventory & Store', spec: 'STOCK', icon: IcArchive },
          { name: 'fleet', label: 'Fleet & Vehicles', icon: IcBranch },
          { name: 'facilities', label: 'Facilities & Rooms', icon: IcColumns },
          { name: 'helpdesk', label: 'Helpdesk & Requests', icon: IcInbox },
          { name: 'travel', label: 'Travel & Expenses', icon: IcSend },
          { name: 'compliance', label: 'Compliance & Risk', spec: 'GRC · HSE', icon: IcShield },
          { name: 'payroll', label: 'Payroll Prep', icon: IcChart },
          { name: 'service-desk', label: 'Service Desk', spec: '311 · CRM', icon: IcMail },
        ],
      },
      {
        cat: 'organisation',
        title: 'Organisation',
        railLabel: 'Org',
        icon: IcColumns,
        items: [
          { name: 'departments', label: unitPlural, icon: IcColumns },
          { name: 'hierarchy', label: 'Positions & Hierarchy', spec: 'TIERS 1–7', icon: IcUsers },
          { name: 'contracts', label: 'Contracts', icon: IcShield },
          { name: 'projects', label: 'Projects', icon: IcCheckSquare },
          { name: 'procurement', label: 'Procurement', icon: IcFile },
          { name: 'hr', label: 'HR Admin', icon: IcUsers },
          { name: 'contacts', label: 'Contacts', icon: IcBook },
          ...opsItems,
          { name: 'reports', label: 'Reports', icon: IcChart },
        ],
      },
      {
        cat: 'admin',
        title: 'Platform & administration',
        railLabel: 'Admin',
        icon: IcShield,
        items: [
          { name: 'account', label: 'Profile & appearance', icon: IcEye },
          { name: 'blog', label: 'Blog & Feature Guide', spec: 'ALL FEATURES', icon: IcBook },
          ...(showAdmin ? [
            { name: 'admin' as const, label: 'Organisation Admin', icon: IcShield },
          ] : []),
          ...(showOwnerAdmin ? [
            { name: 'ominet-admin' as const, label: 'Ominet Admin Centre', spec: 'OWNER', icon: IcHybrid },
          ] : []),
        ],
      },
    ];
    return raw
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => { const m = ROUTE_MODULE[it.name]; return !m || moduleOn(m); }),
      }))
      .filter((g) => g.items.length > 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, pendingApprovals, overdueTasks, chatUnread, unitPlural, showAdmin, showOwnerAdmin, moduleOn]);

  const activeCat: RailCat = useMemo(() => {
    if (['dashboard', 'desk-executive', 'desk-secretary'].includes(route.name)) return 'workspace';
    if (route.name === 'documents' && (route.tab === 'word' || route.tab === 'sheet' || route.tab === 'pdf')) return 'suite';
    if (['correspondence', 'matters', 'matter', 'documents', 'archive', 'scan'].includes(route.name)) return 'registry';
    if (['notes', 'cloud'].includes(route.name)) return 'suite';
    if (['chat', 'connect', 'meetings', 'meeting', 'approvals', 'workflows', 'tasks', 'calendar'].includes(route.name)) return 'workflow';
    if (['visitors', 'inventory', 'fleet', 'facilities', 'helpdesk', 'travel', 'compliance', 'payroll', 'service-desk'].includes(route.name)) return 'ops';
    if (['admin', 'ominet-admin', 'account', 'blog'].includes(route.name)) return 'admin';
    return 'organisation';
  }, [route.name]);

  const isActive = (name: Route['name']) =>
    route.name === name ||
    (name === 'matters' && route.name === 'matter') ||
    (name === 'meetings' && route.name === 'meeting');

  const openRailCategory = (cat: RailCat) => {
    if (drawerOpen && drawerCat === cat) {
      setDrawerOpen(false);
    } else {
      setDrawerCat(cat);
      setDrawerQ('');
      setDrawerOpen(true);
    }
  };

  const visibleGroups = useMemo(() => {
    const q = drawerQ.trim().toLowerCase();
    const base = q || drawerCat === 'all' ? GROUPS : GROUPS.filter((g) => g.cat === drawerCat);
    if (!q) return base;
    return base
      .map((g) => ({ ...g, items: g.items.filter((it) => it.label.toLowerCase().includes(q) || (it.spec ?? '').toLowerCase().includes(q)) }))
      .filter((g) => g.items.length > 0);
  }, [GROUPS, drawerCat, drawerQ]);

  const activeDrawerTitle = drawerQ.trim()
    ? 'Search modules'
    : drawerCat === 'all'
      ? 'Your office'
      : GROUPS.find((g) => g.cat === drawerCat)?.title ?? 'Your office';

  const QUICK: { key: Exclude<QAKey, null> | 'search'; label: string; icon: React.ReactElement }[] = [
    { key: 'corr', label: 'Register correspondence', icon: <IcRegistry size={15} /> },
    { key: 'doc', label: 'Upload document', icon: <IcFile size={15} /> },
    { key: 'meeting', label: 'Schedule meeting', icon: <IcUsers size={15} /> },
    { key: 'task', label: 'Create task', icon: <IcCheckSquare size={15} /> },
    { key: 'memo', label: 'Draft memo', icon: <IcMail size={15} /> },
    { key: 'matter', label: 'Open matter', icon: <IcSeal size={15} /> },
    { key: 'contact', label: 'Add contact', icon: <IcBook size={15} /> },
    { key: 'search', label: 'Search register', icon: <IcSearch size={15} /> },
  ];

  const userInitials = (me?.name ?? 'CO').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[84px_minmax(0,1fr)]">
      <a href="#main-content" className="skip-link">Skip to main content</a>

      {/* ── 1. Desktop Orbital Rail (84px with clear micro-labels) ── */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex h-screen sticky top-0 cx-rail-bg text-white flex-col items-center py-4 px-2 z-45"
      >
        <button
          type="button"
          onClick={() => navTo({ name: 'dashboard' })}
          className="w-[52px] h-[52px] grid place-items-center mb-5 cursor-pointer rounded-2xl hover:bg-white/[0.06] transition-colors"
          title="CORTEXA Office home"
          aria-label="CORTEXA Office home"
        >
          <BrandSymbol surface="onDark" size={40} />
        </button>

        <div className="w-9 h-px bg-white/15 mb-4" />

        <nav className="flex flex-col gap-1.5 items-center w-full" aria-label="Workspace categories">
          {GROUPS.map((g) => {
            const isRailActive = drawerOpen ? drawerCat === g.cat : activeCat === g.cat;
            const catCount = g.items.reduce((sum, it) => sum + (it.count ?? 0), 0);
            const hasUrgent = g.items.some((it) => Boolean(it.urgent) && (it.count ?? 0) > 0);
            return (
              <button
                key={g.cat}
                type="button"
                title={catCount > 0 ? `${g.title} (${catCount})` : g.title}
                aria-label={catCount > 0 ? `${g.title}, ${catCount} awaiting` : g.title}
                aria-expanded={drawerOpen && drawerCat === g.cat}
                onClick={() => openRailCategory(g.cat)}
                className={cx('cx-rail-btn relative !w-[62px] !h-[54px] !flex !flex-col !items-center !justify-center gap-0.5', isRailActive && 'active')}
              >
                <g.icon size={19} variant={isRailActive ? 'branded' : 'outline'} />
                <span className="text-[9px] font-medium tracking-[0.01em] leading-none opacity-85">{g.railLabel}</span>
                {catCount > 0 && (
                  <span
                    className={cx(
                      'absolute top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-full font-mono text-[9px] font-semibold grid place-items-center tabular-nums text-white',
                      hasUrgent ? 'bg-clay-600' : 'bg-[#0b8cd0]',
                    )}
                  >
                    {catCount > 99 ? '99+' : catCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex-1" />

        <button
          type="button"
          onClick={() => setBlueprintOpen(true)}
          className="w-10 h-10 rounded-[12px] grid place-items-center text-[#b8b4d2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer mb-2.5"
          title={`Office blueprint: ${activeSchema.shortLabel} (${activeModeLabel})`}
          aria-label="Configure office workspace blueprint"
        >
          <IcHybrid size={18} />
        </button>

        <button
          type="button"
          onClick={() => setUserOpen((v) => !v)}
          className="w-10 h-10 rounded-[14px] grid place-items-center text-[11px] font-bold text-white border-2 border-white/25 cursor-pointer hover:border-[#05e1f7]/70 transition-colors overflow-hidden"
          style={{ background: me?.color || '#0b8c78' }}
          title={me?.name ?? 'Account'}
          aria-label="Account menu"
        >
          {me?.photo && /^data:image\/(jpeg|png|webp);base64,/.test(me.photo)
            ? <img src={me.photo} alt="" className="w-full h-full object-cover" />
            : userInitials}
        </button>
      </aside>

      {/* ── 2. Floating Workspace Drawer ── */}
      <div
        className={cx(
          'fixed inset-0 lg:left-[84px] lg:top-[76px] bg-black/45 backdrop-blur-[2px] z-42 transition-opacity duration-200',
          drawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
        onClick={() => setDrawerOpen(false)}
      />
      <aside
        aria-label="Workspace modules"
        aria-hidden={!drawerOpen}
        style={{ visibility: drawerOpen ? 'visible' : 'hidden' }}
        className={cx('cx-navdrawer', drawerOpen && 'open')}
      >
        {orgChoices.length > 1 && (
          <div className="md:hidden px-5 pt-4">
            <label htmlFor="mobile-org-switch" className="cx-kicker block mb-1">Organisation</label>
            <select
              id="mobile-org-switch"
              className="input !h-9 !text-[12.5px]"
              value={org?.id ?? ''}
              onChange={(e) => { setDrawerOpen(false); void switchOrganisation(e.target.value); }}
            >
              {orgChoices.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.roleName})</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3.5">
          <div>
            <p className="cx-kicker">Workspace navigation</p>
            <h2 className="font-editorial font-medium text-[25px] leading-tight text-ink mt-1">{activeDrawerTitle}</h2>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="w-8 h-8 rounded-[9px] border border-line bg-surface-elevated text-ink-soft hover:text-ink grid place-items-center cursor-pointer shrink-0"
            aria-label="Close navigation"
          >
            <IcX size={15} />
          </button>
        </div>

        <div className="px-5 mb-2 flex items-center gap-2">
          <div className="flex-1 h-[40px] border border-line bg-surface-elevated rounded-[11px] flex items-center gap-2 px-3 text-ink-faint">
            <IcSearch size={15} />
            <input
              value={drawerQ}
              onChange={(e) => setDrawerQ(e.target.value)}
              placeholder="Find any module…"
              aria-label="Find a module"
              className="border-0 outline-none bg-transparent text-ink text-[12.5px] w-full placeholder:text-ink-faint"
            />
          </div>
          {drawerCat !== 'all' && !drawerQ && (
            <button
              type="button"
              onClick={() => setDrawerCat('all')}
              className="h-[40px] px-3 rounded-[11px] border border-line bg-card text-[11px] font-medium text-ink-soft hover:text-ink cursor-pointer whitespace-nowrap"
            >
              All
            </button>
          )}
        </div>

        {/* Mobile quick-access row for high-frequency collaboration tools */}
        <div className="px-5 pb-2.5 grid grid-cols-2 gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => navTo({ name: 'chat' })}
            className={cx(
              'min-h-[42px] px-3 rounded-[11px] border flex items-center gap-2 text-[12px] font-medium cursor-pointer transition-colors',
              route.name === 'chat' ? 'bg-surface-elevated border-pine-600/60 text-ink font-semibold' : 'bg-card border-line text-ink-soft hover:text-ink',
            )}
          >
            <IcChat size={15} className="text-pine-600 shrink-0" />
            <span className="truncate">Office Chat</span>
            {chatUnread > 0 && (
              <span className="ml-auto font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-pine-600 text-white tabular-nums">
                {chatUnread > 9 ? '9+' : chatUnread}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => navTo({ name: 'connect' })}
            className={cx(
              'min-h-[42px] px-3 rounded-[11px] border flex items-center gap-2 text-[12px] font-medium cursor-pointer transition-colors',
              route.name === 'connect' ? 'bg-surface-elevated border-pine-600/60 text-ink font-semibold' : 'bg-card border-line text-ink-soft hover:text-ink',
            )}
          >
            <IcLink size={15} className="text-pine-600 shrink-0" />
            <span className="truncate">Connect</span>
          </button>
        </div>

        {/* Category switcher pills inside drawer so users never lose orientation */}
        <div className="px-5 pb-2.5 flex gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => { setDrawerCat('all'); setDrawerQ(''); }}
            className={cx(
              'px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors',
              drawerCat === 'all' && !drawerQ
                ? 'bg-surface-elevated border-pine-600/60 text-ink font-semibold'
                : 'border-transparent text-ink-faint hover:text-ink hover:bg-surface-elevated/60',
            )}
          >
            All
          </button>
          {GROUPS.map((g) => (
            <button
              key={g.cat}
              type="button"
              onClick={() => { setDrawerCat(g.cat); setDrawerQ(''); }}
              className={cx(
                'px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors',
                drawerCat === g.cat && !drawerQ
                  ? 'bg-surface-elevated border-pine-600/60 text-ink font-semibold'
                  : 'border-transparent text-ink-faint hover:text-ink hover:bg-surface-elevated/60',
              )}
            >
              {g.railLabel}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-1">
          {visibleGroups.map((g) => (
            <section key={g.cat} className="py-2.5 border-b border-line-soft last:border-0">
              <h3 className="cx-kicker px-2.5 mb-2">{g.title}</h3>
              <div className="space-y-0.5">
                {g.items.map((it, idx) => {
                  const rowActive = isActive(it.name) && (it.tab ? route.tab === it.tab : route.name !== 'documents' || !route.tab || !['word', 'sheet', 'pdf'].includes(route.tab));
                  const modKey = moduleForRoute(it.name);
                  const restricted = modKey && me ? !checkModuleAccess(me, modKey).allowed : false;
                  return (
                    <button
                      key={`${g.cat}-${it.label}-${idx}`}
                      type="button"
                      onClick={() => navTo({ name: it.name, tab: it.tab })}
                      onPointerEnter={() => { const v = viewForRoute(it.name); if (v) prefetchView(v); }}
                      aria-current={rowActive ? 'page' : undefined}
                      className={cx(
                        'w-full flex items-center gap-3 px-2.5 py-2.5 min-h-[44px] rounded-[11px] text-[13px] transition-colors cursor-pointer text-left',
                        rowActive
                          ? 'bg-surface-elevated text-ink font-semibold'
                          : 'text-ink-soft hover:bg-surface-elevated/70 hover:text-ink',
                      )}
                    >
                      <span className={cx('w-7 h-7 rounded-[8px] bg-surface-elevated border grid place-items-center shrink-0', rowActive ? 'border-pine-600/50 text-pine-600' : 'border-line-soft text-ink-soft')}>
                        <it.icon size={15} variant={rowActive ? 'branded' : 'outline'} />
                      </span>
                      <span className="truncate flex-1">{it.label}</span>
                      {restricted && (
                        <IcLock size={13} className="text-brass-600 shrink-0" title="Restricted — access token or authorised role required" />
                      )}
                      {it.spec && !restricted && (
                        <span className="font-mono text-[8.5px] tracking-[0.04em] text-ink-faint hidden sm:inline">{it.spec}</span>
                      )}
                      {!!it.count && !restricted && (
                        <span className={cx('font-mono text-[11px] tabular-nums font-medium', it.urgent ? 'text-clay-600' : 'text-pine-600')}>
                          {it.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Mobile utility shortcuts inside drawer so nothing is hidden on phones */}
        <div className="px-4 py-3 border-t border-line space-y-2">
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => { setDrawerOpen(false); setBlueprintOpen(true); }}
              className="flex-1 btn-ghost btn-sm !h-10 justify-start"
            >
              <IcHybrid size={14} />
              <span className="truncate">{activeSchema.shortLabel} · {activeModeLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => { setDrawerOpen(false); setThemeOpen(true); }}
              className="btn-ghost btn-sm !h-10 !px-3"
              aria-label="Appearance atmosphere"
            >
              <AtmosphereGlyph />
            </button>
          </div>
          <div className="px-1 flex items-center justify-between text-[9.5px] font-mono tracking-[0.1em] text-ink-faint">
            <span>CORTEXA OFFICE</span>
            <span>OMINET DIGITAL</span>
          </div>
        </div>
      </aside>

      {/* ── 3. Main Stage ── */}
      <div className="relative min-w-0 flex flex-col min-h-screen ledger-bg pb-[68px] lg:pb-0">
        <GeometricField variant="workspace" />
        {/* Compact Top Bar (56px mobile, 76px desktop) — obeys 15% mobile sticky cap */}
        <header className="sticky top-0 z-30 h-[56px] lg:h-[76px] border-b border-line bg-paper/94 backdrop-blur-md flex items-center px-3 sm:px-6 lg:px-[4.2vw] gap-2.5 sm:gap-5">
          <div className="flex items-center gap-2 min-w-0 shrink-0 lg:shrink">
            {route.name === 'matter' || route.name === 'meeting' || route.name === 'search' ? (
              <button
                type="button"
                onClick={() => navTo({ name: route.name === 'matter' ? 'matters' : route.name === 'meeting' ? 'meetings' : 'dashboard' })}
                className="lg:hidden min-w-[40px] min-h-[40px] rounded-[11px] border border-line bg-card grid place-items-center text-ink-soft cursor-pointer shrink-0"
                aria-label="Go back"
              >
                <IcArrowLeft size={18} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { setDrawerCat('all'); setDrawerOpen(true); }}
                className="lg:hidden min-w-[40px] min-h-[40px] rounded-[11px] border border-line bg-card grid place-items-center text-ink-soft cursor-pointer shrink-0"
                aria-label="Open workspace menu"
              >
                <IcMenu size={18} />
              </button>
            )}
            <button
              type="button"
              onClick={() => navTo({ name: 'dashboard' })}
              className="hidden lg:flex items-center cursor-pointer shrink-0"
              aria-label="CORTEXA Office"
            >
              <BrandHorizontalAuto height={38} />
            </button>
            <span className="lg:hidden font-display font-semibold text-[15px] text-ink truncate max-w-[140px]">
              {TITLES[route.name] ?? 'CORTEXA'}
            </span>
          </div>

          {/* Org Crumb (reflects in-app Organisation Branding once saved) */}
          <div className="hidden md:flex items-center gap-2.5 h-8 border-l border-line pl-5 min-w-0 relative">
            {orgBrand.placements.header !== false && headerOrgLogo ? (
              <span
                className="w-6 h-6 rounded-[7px] bg-card border border-line grid place-items-center overflow-hidden shrink-0"
                title={headerOrgName}
              >
                <img src={headerOrgLogo} alt="" className="w-full h-full object-contain p-0.5" />
              </span>
            ) : orgBrand.placements.header !== false && hasBrand ? (
              <span
                className="w-6 h-6 rounded-[7px] text-white font-display font-bold text-[10px] grid place-items-center shrink-0"
                style={{ background: orgBrand.accent }}
                title={headerOrgName}
              >
                {brandInitials(headerOrgName)}
              </span>
            ) : (
              <i className="w-2 h-2 rounded-[3px] bg-cortexa-cyan shrink-0" aria-hidden="true" />
            )}
            {orgChoices.length > 1 ? (
              <button
                type="button"
                onClick={() => setOrgMenu((v) => !v)}
                className="flex items-center gap-1.5 text-[11.5px] text-ink-soft hover:text-ink cursor-pointer truncate"
              >
                <span className="truncate max-w-[180px] font-medium text-ink">{headerOrgName}</span>
                <span className="opacity-45">/</span>
                <span className="text-ink-faint whitespace-nowrap">{TITLES[route.name] ?? 'Institutional workspace'}</span>
                <IcChevD size={12} />
              </button>
            ) : (
              <span className="flex items-center gap-2 text-[11.5px] text-ink-soft truncate">
                <span className="truncate max-w-[180px] font-medium text-ink">{headerOrgName}</span>
                <span className="opacity-45">/</span>
                <span className="text-ink-faint whitespace-nowrap">{TITLES[route.name] ?? 'Institutional workspace'}</span>
              </span>
            )}
            {orgMenu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setOrgMenu(false)} />
                <div className="absolute left-5 top-10 w-64 card p-1.5 shadow-2xl z-40 anim-pop">
                  {orgChoices.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => { setOrgMenu(false); void switchOrganisation(c.id); }}
                      className={cx(
                        'w-full rounded-[10px] px-3 py-2 text-left text-[12px] cursor-pointer hover:bg-surface-elevated transition-colors',
                        c.id === org?.id ? 'text-ink font-semibold bg-surface-elevated/60' : 'text-ink-soft',
                      )}
                    >
                      <span className="block truncate">{c.name}</span>
                      <span className="block text-[10px] text-ink-faint truncate">{c.roleName}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex-1" />

          <NetworkStatus />

          {/* Command Search (Desktop) */}
          <div className="hidden md:block">
            <GlobalSearch />
          </div>

          {/* Masthead Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Mobile search trigger so phone users can search everything */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen(true)}
              className="md:hidden min-w-[40px] min-h-[40px] rounded-[11px] border border-line bg-card text-ink-soft hover:text-ink grid place-items-center cursor-pointer transition-colors"
              aria-label="Search office"
            >
              <IcSearch size={17} />
            </button>

            <button
              type="button"
              onClick={() => setBlueprintOpen(true)}
              className="hidden xl:inline-flex items-center gap-1.5 h-[38px] px-3 rounded-[12px] border border-line bg-card text-[11.5px] font-medium text-ink-soft hover:text-ink hover:border-control cursor-pointer transition-colors whitespace-nowrap"
              title="Change office blueprint or operating mode"
            >
              <IcHybrid size={14} className="text-pine-600" />
              <span>{activeSchema.shortLabel}</span>
              <span className="text-ink-faint">·</span>
              <span className="text-ink-faint">{activeModeLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => navTo({ name: 'chat' })}
              className="relative hidden sm:grid w-[38px] h-[38px] rounded-[12px] border border-line bg-card text-ink-soft hover:text-pine-600 hover:border-pine-600/50 place-items-center cursor-pointer transition-colors"
              title="Office Chat & Connect"
              aria-label={`Office Chat${chatUnread ? `, ${chatUnread} unread` : ''}`}
            >
              <IcChat size={16} />
              {chatUnread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-pine-600 text-white font-mono text-[9px] font-medium grid place-items-center tabular-nums">
                  {chatUnread > 9 ? '9+' : chatUnread}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setAssistOpen(true)}
              className="hidden sm:grid w-[38px] h-[38px] rounded-[12px] border border-line bg-card text-ink-soft hover:text-pine-600 hover:border-pine-600/50 place-items-center cursor-pointer transition-colors"
              title="Query the register"
              aria-label="Open register assistant"
            >
              <IcSpark size={16} />
            </button>

            <button
              type="button"
              onClick={() => setThemeOpen((v) => !v)}
              className="hidden sm:grid w-[38px] h-[38px] rounded-[12px] border border-line bg-card text-ink-soft hover:text-ink hover:border-control place-items-center cursor-pointer transition-colors"
              title="Appearance atmosphere"
              aria-label="Choose appearance atmosphere"
            >
              <AtmosphereGlyph />
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative min-w-[40px] min-h-[40px] sm:w-[38px] sm:h-[38px] rounded-[11px] sm:rounded-[12px] border border-line bg-card text-ink-soft hover:text-ink hover:border-control grid place-items-center cursor-pointer transition-colors"
              title="Notifications"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
            >
              <IcBell size={16} />
              {unread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-clay-600 text-white font-mono text-[9px] font-medium grid place-items-center tabular-nums">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>

            {(canUser('create') || canUser('register')) && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setQuickOpen((v) => !v)}
                  className="btn-primary !h-[39px] !px-3.5 sm:!px-4"
                  aria-label="Create new record"
                >
                  <IcPlus size={15} />
                  <span className="hidden sm:inline">Create</span>
                </button>
                {quickOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setQuickOpen(false)} />
                    <div className="absolute right-0 mt-2 w-60 card shadow-2xl z-40 p-1.5 anim-pop">
                      {QUICK.map((q) => (
                        <button
                          key={q.key}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[12.5px] text-ink-soft hover:bg-surface-elevated hover:text-ink transition-colors cursor-pointer"
                          onClick={() => {
                            setQuickOpen(false);
                            if (q.key === 'search') nav({ name: 'search' });
                            else setQa(q.key);
                          }}
                        >
                          <span className="text-pine-600">{q.icon}</span>
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Mobile Personal Account trigger (distinct from Mother Org logo in header) */}
            <button
              type="button"
              onClick={() => setUserOpen((v) => !v)}
              className="lg:hidden w-[36px] h-[36px] rounded-full grid place-items-center text-[10.5px] font-bold text-white border border-line cursor-pointer shrink-0 overflow-hidden"
              style={{ background: me?.color || '#0b8c78' }}
              title={`Personal account · ${me?.name ?? ''}`}
              aria-label="Personal account menu"
            >
              {me?.photo && /^data:image\/(jpeg|png|webp);base64,/.test(me.photo)
                ? <img src={me.photo} alt="" className="w-full h-full object-cover" />
                : userInitials}
            </button>
          </div>
        </header>

        {/* Account Popover Menu */}
        {userOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setUserOpen(false)} />
            <div className="fixed left-4 right-4 lg:left-[96px] lg:right-auto bottom-[74px] lg:bottom-5 z-50 lg:w-72 card shadow-2xl anim-pop overflow-hidden">
              <div className="px-4 py-3.5 border-b border-line-soft">
                <div className="flex items-center gap-3">
                  <span
                    className="w-10 h-10 rounded-full grid place-items-center text-[11px] font-bold text-white border border-line shrink-0 overflow-hidden"
                    style={{ background: me?.color || '#0b8c78' }}
                  >
                    {me?.photo && /^data:image\/(jpeg|png|webp);base64,/.test(me.photo)
                      ? <img src={me.photo} alt="" className="w-full h-full object-cover" />
                      : userInitials}
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint">Personal account</p>
                    <p className="font-display font-semibold text-[13.5px] text-ink truncate">{me?.name}</p>
                  </div>
                </div>
                <p className="text-[11.5px] text-ink-faint truncate mt-1.5">{me?.email}</p>
                <p className="text-[11px] text-ink-soft truncate mt-0.5">Member of <strong className="text-ink font-medium">{headerOrgName}</strong></p>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {me && <RoleBadge role={me.role} />}
                  <span className="text-[10.5px] font-mono text-moss-600 inline-flex items-center gap-1">
                    <IcCheck size={11} /> Verified
                  </span>
                </div>
              </div>
              <div className="p-1.5">
                <button
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[12.5px] text-ink-soft hover:bg-surface-elevated hover:text-ink cursor-pointer"
                  onClick={() => { setUserOpen(false); nav({ name: 'account' }); }}
                >
                  <IcShield size={15} /> Profile & appearance
                </button>
                <button
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[12.5px] text-ink-soft hover:bg-surface-elevated hover:text-ink cursor-pointer"
                  onClick={() => { setUserOpen(false); window.dispatchEvent(new Event(LOCK_EVENT)); }}
                >
                  <IcLock size={15} /> Lock screen
                  <span className="ml-auto font-mono text-[9.5px] text-ink-faint">Ctrl+Alt+L</span>
                </button>
                <button
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[12.5px] text-clay-600 hover:bg-clay-50 cursor-pointer"
                  onClick={() => logout()}
                >
                  <IcLogout size={15} /> Sign out
                </button>
              </div>
            </div>
          </>
        )}

        <AtmospherePopover open={themeOpen} onClose={() => setThemeOpen(false)} />

        {offlineStart && (
          <div role="status" className="px-4 sm:px-[4.2vw] py-2 bg-brass-50 border-b border-brass-100 text-[12px] text-ink-soft">
            <span className="font-semibold text-ink">Opened offline.</span> Showing the copy saved on {new Date(offlineStart.savedAt).toLocaleString()}.
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="relative z-10 flex-1 w-full max-w-[1660px] mx-auto px-4 sm:px-6 lg:px-[4.2vw] py-5 sm:py-7 lg:py-9 outline-none">
          {route.name !== 'dashboard' && (
            <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-[12px] text-ink-faint overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => navTo({ name: 'dashboard' })}
                className="hover:text-ink transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1"
              >
                <IcHome size={13} />
                <span>Home</span>
              </button>
              <IcChevR size={12} className="opacity-50 shrink-0" />
              <span className="whitespace-nowrap shrink-0 text-ink-soft">
                {GROUPS.find((g) => g.cat === activeCat)?.railLabel ?? 'Workspace'}
              </span>
              <IcChevR size={12} className="opacity-50 shrink-0" />
              <span className="font-medium text-ink truncate" aria-current="page">
                {TITLES[route.name] ?? route.name}
              </span>
              <span className="ml-auto hidden sm:inline font-mono text-[10px] text-ink-faint shrink-0">
                {activeSchema.shortLabel} · {activeModeLabel}
              </span>
            </nav>
          )}
          {children}
        </main>

        <footer className="relative z-10 w-full max-w-[1660px] mx-auto px-4 sm:px-6 lg:px-[4.2vw] py-5 border-t border-line flex flex-wrap items-center justify-between gap-3 font-mono text-[9.5px] tracking-[0.09em] text-ink-faint">
          <span>CORTEXA OFFICE / BUILT BY OMINET DIGITAL</span>
          <span>{backend ? `${activeSchema.shortLabel.toUpperCase()} · ${activeModeLabel.toUpperCase()}` : `${activeSchema.shortLabel.toUpperCase()} · ${activeModeLabel.toUpperCase()} · LOCAL`}</span>
        </footer>
      </div>

      {/* ── 4. Mobile Labeled Thumb-Zone Bottom Dock (60px + safe area) ── */}
      <nav
        aria-label="Primary"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 min-h-[60px] pb-[env(safe-area-inset-bottom,0px)] cx-rail-bg text-[#b8b4d2] border-t border-white/10 grid grid-cols-5 items-center px-1"
      >
        {([
          { name: 'dashboard', label: 'Home', icon: IcHome },
          { name: 'correspondence', label: 'Registry', icon: IcRegistry },
          { name: 'documents', label: 'Docs', icon: IcFile },
          { name: 'tasks', label: 'Tasks', icon: IcCheckSquare },
        ] as { name: Route['name']; label: string; icon: (p: IcProps) => React.ReactElement }[]).map((it) => {
          const active = isActive(it.name);
          return (
            <button
              key={it.name}
              type="button"
              onClick={() => navTo({ name: it.name })}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[12px] cursor-pointer transition-colors mx-0.5',
                active ? 'bg-[#05e1f7]/15 text-[#05e1f7]' : 'text-[#b8b4d2] hover:text-white',
              )}
            >
              <it.icon size={20} variant={active ? 'branded' : 'outline'} />
              <span className="text-[10px] font-medium leading-none tracking-tight">{it.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => { setDrawerCat('all'); setDrawerOpen(true); }}
          aria-expanded={drawerOpen}
          className={cx(
            'min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[12px] cursor-pointer transition-colors mx-0.5',
            drawerOpen ? 'bg-[#05e1f7]/15 text-[#05e1f7]' : 'text-[#b8b4d2] hover:text-white',
          )}
        >
          <IcMenu size={20} />
          <span className="text-[10px] font-medium leading-none tracking-tight">Menu</span>
        </button>
      </nav>

      {/* Mobile Full-Width Search Sheet */}
      {mobileSearchOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-paper flex flex-col p-4 anim-fade" role="dialog" aria-modal="true" aria-label="Search the institutional register">
          <div className="flex items-center gap-2 mb-4">
            <div className="flex-1 min-w-0">
              <GlobalSearch autoFocus big />
            </div>
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              className="btn-ghost btn-sm !h-11 shrink-0"
            >
              Cancel
            </button>
          </div>
          <p className="text-[12px] text-ink-faint px-1">
            Search correspondence, documents, matters, meetings, tasks and contacts. Press Enter to view all matches.
          </p>
        </div>
      )}

      <OfficeBlueprintModal
        open={blueprintOpen}
        onClose={() => setBlueprintOpen(false)}
        activeSchemaId={schemaId}
        activeWorkMode={workMode}
        onSelectSchema={(id) => { setActiveOfficeSchema(id); setSchemaId(id); }}
        onSelectWorkMode={(m) => { setActiveWorkMode(m); setWorkMode(m); }}
        onToast={toast}
      />

      <QAHost open={qa} onClose={() => setQa(null)} />
      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} items={myNotifs} onRead={markNotificationRead} onReadAll={markAllNotificationsRead} nav={nav} />
      <AssistantDrawer open={assistOpen} onClose={() => setAssistOpen(false)} />
      <ToastHost />
    </div>
  );
}

/* ── Global Search ───────────────────────────────────────────────────── */
export const HIT_GROUPS: { kind: HitKind; label: string; route: Route['name']; preview: number }[] = [
  { kind: 'correspondence', label: 'Correspondence', route: 'correspondence', preview: 3 },
  { kind: 'document', label: 'Documents', route: 'documents', preview: 3 },
  { kind: 'matter', label: 'Matters', route: 'matter', preview: 3 },
  { kind: 'meeting', label: 'Meetings', route: 'meeting', preview: 2 },
  { kind: 'task', label: 'Tasks', route: 'tasks', preview: 2 },
  { kind: 'contact', label: 'Contacts', route: 'contacts', preview: 2 },
  { kind: 'contract', label: 'Contracts', route: 'contracts', preview: 2 },
  { kind: 'project', label: 'Projects', route: 'projects', preview: 2 },
  { kind: 'procurement', label: 'Procurement', route: 'procurement', preview: 2 },
  { kind: 'hr', label: 'HR Staff', route: 'hr', preview: 2 },
  { kind: 'connect', label: 'Connect Workspaces', route: 'connect', preview: 2 },
  { kind: 'visitor', label: 'Visitors', route: 'visitors', preview: 2 },
  { kind: 'inventory', label: 'Inventory', route: 'inventory', preview: 2 },
  { kind: 'fleet', label: 'Fleet Vehicles', route: 'fleet', preview: 2 },
  { kind: 'facility', label: 'Facilities Work Orders', route: 'facilities', preview: 2 },
  { kind: 'helpdesk', label: 'Helpdesk Tickets', route: 'helpdesk', preview: 2 },
  { kind: 'travel', label: 'Travel Requests', route: 'travel', preview: 2 },
  { kind: 'compliance', label: 'Compliance Filings', route: 'compliance', preview: 2 },
  { kind: 'service', label: 'Service Desk Cases', route: 'service-desk', preview: 2 },
  { kind: 'position', label: 'Positions & Ranks', route: 'hierarchy', preview: 3 },
];

export function GlobalSearch({ autoFocus, big }: { autoFocus?: boolean; big?: boolean }) {
  const { nav } = useStore();
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const h = () => { inputRef.current?.focus(); inputRef.current?.select(); };
    window.addEventListener('cortexa:focus-search', h);
    return () => window.removeEventListener('cortexa:focus-search', h);
  }, []);

  const { hits, searching, deviceOnly } = useRecordSearch(q);
  const total = hits.length;
  const showDrop = focus && q.trim().length >= 2;
  const groups = HIT_GROUPS
    .map((g) => ({ label: g.label, route: g.route, items: hits.filter((h) => h.kind === g.kind).slice(0, g.preview) }))
    .filter((g) => g.items.length);

  return (
    <div className={cx('relative', big ? 'w-full' : 'w-[255px] xl:w-[290px]')}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none"><IcSearch size={15} /></span>
      <input
        ref={inputRef}
        className={cx('input !pl-9 !rounded-[12px] !bg-card !border-line', big ? '!h-11 !text-[14px]' : '!h-[40px] !text-[11.5px] !pr-14')}
        placeholder="Find anything in your office"
        aria-label="Search the institutional register"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => window.setTimeout(() => setFocus(false), 160)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && q.trim()) { nav({ name: 'search', q: q.trim() }); setFocus(false); }
          if (e.key === 'Escape') { setFocus(false); (e.target as HTMLInputElement).blur(); }
        }}
      />
      {!big && (
        <kbd aria-hidden className="hidden xl:block absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[9px] text-ink-faint border border-line rounded-[5px] px-1.5 py-0.5">
          ⌘K
        </kbd>
      )}
      {showDrop && (
        <div className="absolute left-0 right-0 mt-2 card shadow-2xl z-50 max-h-[420px] overflow-y-auto anim-pop">
          {total === 0 ? (
            <p className="px-4 py-4 text-[12px] text-ink-faint" role="status">
              {searching ? 'Searching…' : `No records visible to you match “${q}”.`}
            </p>
          ) : (
            groups.map((g) => (
              <div key={g.label} className="border-b border-line-soft last:border-0">
                <p className="cx-kicker px-4 pt-3 pb-1">{g.label}</p>
                {g.items.map((it) => (
                  <button
                    key={it.id}
                    disabled={!it.openable}
                    className="w-full text-left px-4 py-2 hover:bg-surface-elevated transition-colors cursor-pointer disabled:cursor-default"
                    onMouseDown={(e) => { e.preventDefault(); if (!it.openable) return; nav({ name: g.route, id: it.id }); setFocus(false); }}
                  >
                    <p className="text-[12.5px] font-medium text-ink truncate">{it.title}</p>
                    <p className="text-[10.5px] text-ink-faint ref truncate">
                      {[it.ref, it.detail, it.archived ? 'Archived' : '', it.openable ? '' : 'Older record, not loaded here'].filter(Boolean).join(' · ')}
                    </p>
                  </button>
                ))}
              </div>
            ))
          )}
          {deviceOnly && <p className="px-4 py-2 text-[10.5px] text-clay-700">The server could not be reached. Showing only what this device has loaded.</p>}
          <button
            className="w-full px-4 py-2.5 border-t border-line-soft text-[12px] font-medium text-pine-600 hover:bg-surface-elevated cursor-pointer flex items-center gap-1.5"
            onMouseDown={(e) => { e.preventDefault(); nav({ name: 'search', q: q.trim() }); setFocus(false); }}
          >
            <IcSearch size={13} /> View all {total} result{total === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Notifications Drawer ────────────────────────────────────────────── */
const CAT_META: Record<NotificationItem['category'], string> = {
  Meetings: 'bg-steel-100 text-steel-700',
  Tasks: 'bg-pine-100 text-pine-700',
  Approvals: 'bg-brass-100 text-brass-700',
  Correspondence: 'bg-moss-100 text-moss-700',
  Deadlines: 'bg-clay-100 text-clay-700',
  System: 'bg-surface-elevated text-ink-soft',
};

function NotificationsPanel({ open, onClose, items, onRead, onReadAll, nav }: {
  open: boolean; onClose: () => void; items: NotificationItem[];
  onRead: (id: string) => void; onReadAll: () => void; nav: (r: Route) => void;
}) {
  const [cat, setCat] = useState<'All' | NotificationItem['category']>('All');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const cats = ['All', 'Meetings', 'Tasks', 'Approvals', 'Correspondence', 'Deadlines', 'System'] as const;
  const list = items.filter((n) => cat === 'All' || n.category === cat);
  const unread = items.filter((n) => !n.read).length;

  const groups = useMemo(() => {
    const map = new Map<string, NotificationItem[]>();
    list.forEach((n) => map.set(n.title, [...(map.get(n.title) ?? []), n]));
    return Array.from(map.entries());
  }, [list]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={unread ? `${unread} unread` : 'All caught up'}
      footer={<button className="btn-ghost w-full" onClick={onReadAll} disabled={unread === 0}>Mark all as read</button>}
    >
      <div className="flex gap-1.5 flex-wrap mb-4">
        {cats.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cx(
              'px-2.5 py-1 rounded-[8px] text-[11px] font-medium cursor-pointer transition-colors border',
              cat === c ? 'bg-pine-600 text-[#081f2b] border-pine-600 font-semibold' : 'bg-surface-elevated text-ink-soft border-line hover:text-ink',
            )}
          >
            {c}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="text-[13px] text-ink-faint py-10 text-center">No {cat === 'All' ? '' : cat.toLowerCase() + ' '}notifications.</p>
      ) : (
        <div className="divide-y divide-line-soft border-y border-line-soft">
          {groups.map(([title, ns]) => {
            const isExpanded = expanded.has(title) || ns.length === 1;
            const unreadInGroup = ns.filter((n) => !n.read).length;
            return (
              <div key={title}>
                {ns.length > 1 && !isExpanded && (
                  <button
                    className="w-full text-left py-3 px-2 cursor-pointer hover:bg-surface-elevated transition-colors"
                    onClick={() => setExpanded((s) => new Set(s).add(title))}
                  >
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className={cx('chip', CAT_META[ns[0].category])}>{ns[0].category}</span>
                      <span className="text-ink-faint">{ns.length} updates{unreadInGroup ? ` · ${unreadInGroup} unread` : ''}</span>
                      <span className="ml-auto text-ink-faint font-mono tabular-nums">{relTime(ns[0].at)}</span>
                    </div>
                    <p className="text-[13px] font-semibold text-ink mt-1.5 leading-snug">{title}</p>
                    <p className="text-[12px] text-ink-soft mt-0.5">{ns[0].body}</p>
                  </button>
                )}
                {(isExpanded ? ns : []).map((n) => (
                  <button
                    key={n.id}
                    className={cx('w-full text-left py-3 px-2 transition-colors cursor-pointer hover:bg-surface-elevated', n.read ? 'opacity-65' : '')}
                    onClick={() => { onRead(n.id); if (n.link) { nav(n.link); onClose(); } }}
                  >
                    <div className="flex items-center gap-2 text-[11px]">
                      {!n.read && <span className="dot bg-pine-600" />}
                      <span className={cx('chip', CAT_META[n.category])}>{n.category}</span>
                      <span className="ml-auto text-ink-faint font-mono tabular-nums">{relTime(n.at)}</span>
                    </div>
                    <p className="text-[13px] font-semibold text-ink mt-1.5 leading-snug">{n.title}</p>
                    <p className="text-[12px] text-ink-soft mt-0.5 leading-snug">{n.body}</p>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </Drawer>
  );
}

/* ── Assistant Drawer ────────────────────────────────────────────────── */
interface AiMsg { who: 'me' | 'ai'; text: string; links?: { label: string; route: Route }[] }

function AssistantDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { askAssistant, nav, db, me, org, canUser } = useStore();
  const [mode, setMode] = useState<'query' | 'draft' | 'audit'>('query');
  const [msgs, setMsgs] = useState<AiMsg[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Statutory Drafter state (human-in-the-loop)
  const [draftKind, setDraftKind] = useState<'memo' | 'circular' | 'brief'>('memo');
  const [draftRecipient, setDraftRecipient] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftPoints, setDraftPoints] = useState('');
  const [draftOutput, setDraftOutput] = useState('');

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, thinking]);

  const canSeeFinance = !!me && (me.role === 'Super Admin' || me.role === 'Organisation Admin' || me.role === 'Executive' || canUser('manageOrg') || canUser('viewAudit'));
  const anomalies = useMemo(
    () => (open && mode === 'audit' && me ? scanRegisterAnomalies(db, me, org, canSeeFinance) : []),
    [open, mode, db, me, org, canSeeFinance],
  );

  const SUGGESTIONS = [
    'What tasks are overdue?',
    'Which invitations are pending?',
    'Show correspondence from Ministry of Housing',
    'Summarise the housing matter',
    'Brief me for tomorrow\u2019s meetings',
    'Unresolved correspondence older than 14 days',
  ];

  const ask = (q: string) => {
    if (!q.trim() || thinking) return;
    setMsgs((m) => [...m, { who: 'me', text: q }]);
    setInput('');
    setThinking(true);
    window.setTimeout(() => {
      const r = askAssistant(q);
      setMsgs((m) => [...m, { who: 'ai', text: r.answer, links: r.links }]);
      setThinking(false);
    }, 320);
  };

  const generateDraft = () => {
    if (!me || !org) return;
    const text = draftOfficialDocument({
      kind: draftKind,
      orgName: org.name,
      authorName: me.name,
      authorTitle: me.title || me.role,
      recipient: draftRecipient,
      subject: draftSubject,
      keyPoints: draftPoints,
      refPrefix: org.refPrefix,
    });
    setDraftOutput(text);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={<span className="flex items-center gap-2"><IcSpark size={16} className="text-pine-600" />Register Assistant</span>}
      subtitle="Permission-scoped local intelligence — never sends data outside or signs automatically"
      w="max-w-lg"
      footer={
        mode === 'query' ? (
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="Ask about correspondence, deadlines, matters…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ask(input)}
            />
            <button className="btn-primary !px-3.5" onClick={() => ask(input)} aria-label="Send query">
              <IcSend size={15} />
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="grid grid-cols-3 gap-1 p-1 rounded-[11px] border border-line bg-surface-elevated/60 mb-4" role="tablist" aria-label="Assistant tools">
        {([
          ['query', 'Query'],
          ['draft', 'Draft'],
          ['audit', 'Audit scan'],
        ] as const).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
            className={cx(
              'min-h-[34px] rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors',
              mode === id ? 'bg-card text-ink font-semibold shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            {lbl}
          </button>
        ))}
      </div>

      {mode === 'query' && (
        msgs.length === 0 ? (
          <div>
            <p className="text-[13px] text-ink-soft leading-relaxed">
              Search the institutional register using plain language, including scanned document text. Only records visible to your account are returned.
            </p>
            <p className="label mt-5">Suggested queries</p>
            <div className="divide-y divide-line-soft border-y border-line-soft">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="w-full text-left text-[13px] py-2.5 px-1 text-ink hover:text-pine-600 transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <span>{s}</span>
                  <IcSend size={13} className="text-ink-faint shrink-0" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {msgs.map((m, i) => (
              <div key={i} className={cx('anim-rise', m.who === 'me' ? 'flex justify-end' : '')}>
                <div className={cx(
                  'max-w-[92%] rounded-[14px] px-4 py-3 text-[13px] leading-relaxed',
                  m.who === 'me' ? 'bg-[#170f42] text-white' : 'bg-surface-elevated border border-line text-ink',
                )}>
                  {m.text}
                  {m.links && m.links.length > 0 && (
                    <div className="mt-2.5 flex flex-col gap-1">
                      {m.links.map((l, j) => (
                        <button
                          key={j}
                          onClick={() => { nav(l.route); onClose(); }}
                          className={cx(
                            'text-left text-[12px] font-medium rounded-[9px] px-2.5 py-1.5 transition-colors cursor-pointer flex items-center gap-1.5 border',
                            m.who === 'me' ? 'bg-white/10 border-white/15 text-white hover:bg-white/15' : 'bg-card border-line text-pine-600 hover:border-control',
                          )}
                        >
                          <IcPaperclip size={12} /> {l.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {thinking && <p className="text-[12px] text-ink-faint">Consulting the register…</p>}
            <div ref={endRef} />
          </div>
        )
      )}

      {mode === 'draft' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {([['memo', 'Memo'], ['circular', 'Circular'], ['brief', 'Exec Brief']] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDraftKind(k)}
                className={cx(
                  'py-2 rounded-[9px] border text-[12px] font-medium cursor-pointer transition-colors',
                  draftKind === k ? 'border-pine-600/60 bg-pine-50 text-pine-700' : 'border-line bg-card text-ink-soft hover:text-ink',
                )}
              >
                {lbl}
              </button>
            ))}
          </div>
          <input className="input" placeholder="To / Recipient desk" value={draftRecipient} onChange={(e) => setDraftRecipient(e.target.value)} />
          <input className="input" placeholder="Subject" value={draftSubject} onChange={(e) => setDraftSubject(e.target.value)} />
          <textarea
            className="input !py-2 min-h-[88px]"
            placeholder="Key points (one per line)…"
            value={draftPoints}
            onChange={(e) => setDraftPoints(e.target.value)}
          />
          <button type="button" className="btn-primary w-full" onClick={generateDraft}>
            <IcSpark size={14} /> Generate statutory draft
          </button>
          {draftOutput && (
            <div className="space-y-2 pt-2">
              <pre className="whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed rounded-[12px] border border-line bg-surface-elevated p-3 text-ink max-h-[260px] overflow-y-auto">
                {draftOutput}
              </pre>
              <div className="flex justify-end">
                <CopyActionButton text={draftOutput} label="Copy draft" copiedLabel="Copied" />
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'audit' && (
        <div className="space-y-2.5">
          <p className="text-[12px] text-ink-soft">
            {canSeeFinance
              ? 'Scanning duplicate invoices, split procurements, stalled correspondence, overdue approvals, and overdue tasks.'
              : 'Scanning correspondence, approvals, and tasks visible to your role (Finance records are excluded).'}
          </p>
          {anomalies.length === 0 ? (
            <div className="rounded-[12px] border border-moss-600/30 bg-moss-50/60 p-4 text-[12.5px] text-moss-700 font-medium">
              No anomalies detected across records visible to your account.
            </div>
          ) : (
            <div className="space-y-2">
              {anomalies.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { nav(f.route); onClose(); }}
                  className="w-full text-left rounded-[12px] border border-line bg-card hover:bg-surface-elevated/70 p-3 transition-colors cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-faint">{f.category}</span>
                    <span className={cx('chip text-[10px]', f.severity === 'high' ? 'bg-clay-100 text-clay-700' : f.severity === 'medium' ? 'bg-brass-100 text-brass-700' : 'bg-line-soft text-ink-soft')}>
                      {f.severity}
                    </span>
                  </div>
                  <p className="text-[13px] font-semibold text-ink">{f.title}</p>
                  <p className="text-[11.5px] text-ink-soft leading-snug">{f.detail}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

void [Chip, fmtTime12];
