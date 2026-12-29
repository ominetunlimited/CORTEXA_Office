import { useRecordSearch, type HitKind } from '../lib/useRecordSearch';
import { usePrefs } from '../lib/usePrefs';
import { LOCK_EVENT, idleSignOutMs } from '../lib/lock';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { contextMenu } from './ContextMenu';
import { recordEntries } from './recordMenu';
import type { Route, NotificationItem } from '../lib/types';
import { relTime, cx, fmtTime12, daysUntil } from '../lib/utils';
import { useNetwork, queueSize } from '../lib/offline';
import { SyncPanel } from './SyncPanel';
import { Drawer, Avatar, RoleBadge, Chip, ToastHost } from './ui';
import { QAHost, type QAKey } from './quick';
import {
  IcGrid, IcInbox, IcStamp, IcBranch, IcLink, IcEnvelope, IcSeal, IcFile, IcUsers, IcCheckSquare,
  IcCalendar, IcBook, IcColumns, IcChart, IcArchive, IcShield, IcBell, IcSearch,
  IcSpark, IcPlus, IcLogout, IcLock, IcMenu, IcSidebar, IcX, IcSend, CortexaSeal, IcChevD, IcMail,
  IcPaperclip, IcEdit, IcRegistry, IcClock, IcCheck, IcScan,
} from './icons';
import { SESSION_ABS_MS } from '../lib/security';
import { BrandLockup, BrandSymbol } from './brand';
import { prefetchView, viewForRoute } from '../lib/views';
import { ROUTE_MODULE } from '../lib/sectors';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../lib/theme';

const TITLES: Record<string, string> = {
  dashboard: 'Dashboard', 'desk-secretary': 'Secretary Desk', 'desk-executive': 'Executive Desk',
  correspondence: 'Correspondence Register', matters: 'Matters & Case Files', matter: 'Matter File',
  documents: 'Records Vault', scan: 'CORTEXA Scan', meetings: 'Meetings & Invitations', meeting: 'Meeting',
  tasks: 'Tasks & Actions', calendar: 'Institutional Calendar', contacts: 'Contact Directory',
  departments: 'Departments', reports: 'Reports & Analytics', archive: 'Institutional Archive',
  admin: 'Administration', search: 'Registry Search', account: 'Profile & Security',
  finance: 'Finance & Bookkeeping', deadlines: 'Deadline Centre',
  announcements: 'Announcements', assets: 'Asset Register', approvals: 'Approvals', workflows: 'Pipelines', notes: 'Notes & Reminders',
};

function useClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/* live tally of the active institutional register */
function LiveRegister() {
  const { db, me } = useStore();
  const oid = me?.orgId;
  const count = db.correspondence.filter((r) => r.orgId === oid && !r.archived).length
    + db.documents.filter((r) => r.orgId === oid && !r.archived).length
    + db.matters.filter((r) => r.orgId === oid && !r.archived).length
    + db.meetings.filter((r) => r.orgId === oid && !r.archived).length
    + db.tasks.filter((r) => r.orgId === oid && !r.archived).length;
  return (
    <span className="hidden 2xl:flex items-center gap-2 text-[11px] font-mono text-ink-faint whitespace-nowrap" title="Active records across correspondence, documents, matters, meetings and tasks">
      <span className="dot bg-pine-500 live-dot" />
      register live · {count} records
    </span>
  );
}

/* live connectivity pill. In the real workspace it reports the outbox honestly: nothing is "synced" until the server says so. */
function NetworkPill() {
  const { toast, backend, sync } = useStore();
  const [panel, setPanel] = useState(false);
  const onSynced = React.useCallback(() => { toast('Back online', 'success'); }, [toast]);
  const net = useNetwork(onSynced);
  const pending = queueSize();
  if (!backend) {
    const meta: Record<string, { label: string; cls: string; dot: string; title: string }> = {
      online: { label: 'Online', cls: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600', title: 'Connected' },
      offline: { label: `Offline${pending ? ` · ${pending} on this device` : ''}`, cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'No connection. This demonstration keeps records on this device only.' },
      syncing: { label: 'Reconnecting…', cls: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500', title: 'Reconnecting' },
    };
    const m = meta[net];
    return (
      <span role="status" title={m.title} className={cx('hidden sm:inline-flex items-center gap-1.5 chip', m.cls)}>
        <span className={cx('dot', m.dot, net === 'syncing' && 'animate-pulse', net === 'offline' && 'pulse-urgent')} />{m.label}
      </span>
    );
  }
  const n = sync.pending + sync.failed + sync.conflicts;
  const meta: Record<typeof sync.state, { label: string; cls: string; dot: string; title: string }> = {
    online: { label: 'Online', cls: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600', title: 'Connected. Every change you made has reached the server.' },
    offline: { label: `Offline${n ? ` · ${n} waiting` : ''}`, cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'No connection. Tasks and notes you change are kept on this device and sent when you are back online.' },
    syncing: { label: 'Sending changes…', cls: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500', title: 'Sending your changes to the server' },
    pending: { label: `${n} change${n === 1 ? '' : 's'} pending`, cls: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500', title: 'Waiting to be sent to the server' },
    failed: { label: 'Sync failed', cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'Some changes could not be sent. Open to try again.' },
    attention: { label: sync.conflicts ? `${sync.conflicts} need${sync.conflicts === 1 ? 's' : ''} a decision` : 'Needs attention', cls: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500', title: 'Open to review' },
  };
  const m = meta[sync.state];
  return (
    <>
      <button type="button" onClick={() => setPanel(true)} title={m.title} aria-label={`Synchronisation: ${m.label}. Open details.`} className={cx('inline-flex items-center gap-1.5 chip cursor-pointer', m.cls)}>
        <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
          <span className={cx('dot', m.dot, sync.state === 'syncing' && 'animate-pulse', sync.state === 'offline' && 'pulse-urgent')} />{m.label}
        </span>
      </button>
      {panel && <SyncPanel open onClose={() => setPanel(false)} />}
    </>
  );
}

function ThemeSwitch() {
  const [choice, setChoice] = useState<ThemeChoice>(() => getThemeChoice());
  const opts: { v: ThemeChoice; label: string }[] = [{ v: 'light', label: 'Light' }, { v: 'dark', label: 'Dark' }, { v: 'system', label: 'System' }];
  return (
    <div className="px-4 py-3 border-b border-line-soft">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-faint mb-1.5">Appearance</p>
      <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-pine-50">
        {opts.map((o) => (
          <button key={o.v} role="radio" aria-checked={choice === o.v}
            onClick={() => { setChoice(o.v); setThemeChoice(o.v); }}
            className={cx('h-7 rounded-md text-[12px] font-semibold cursor-pointer transition-colors', choice === o.v ? 'bg-card text-ink shadow-sm' : 'text-ink-soft hover:text-ink')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { me, org, db, route, nav, logout, canUser, markNotificationRead, markAllNotificationsRead, canDecideApproval, touchSession, flag, myAI, moduleOn, sector, orgChoices, switchOrganisation, offlineStart, backend, toast } = useStore();
  const [orgMenu, setOrgMenu] = useState(false);
  const orgTrigger = React.useRef<HTMLButtonElement>(null);
  const orgList = React.useRef<HTMLDivElement>(null);
  /* Keyboard use of the organisation menu follows the standard menu pattern: arrows, Home, End, Escape, Tab. */
  const orgItems = () => Array.from(orgList.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
  const closeOrgMenu = (refocus: boolean) => { setOrgMenu(false); if (refocus) window.setTimeout(() => orgTrigger.current?.focus(), 0); };
  useEffect(() => { if (orgMenu) { const items = orgItems(); (items.find((i) => i.getAttribute('aria-checked') === 'true') ?? items[0])?.focus(); } }, [orgMenu]);
  const [sideOpen, setSideOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [qa, setQa] = useState<QAKey>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  /* Desktop sidebar: 248px expanded, 72px icon rail. The choice is a per-device convenience. */
  const [rail, setRail] = useState(() => { try { return localStorage.getItem('cortexa.sidebar') === 'rail'; } catch { return false; } });
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const toggleRail = useCallback(() => setRail((r) => { const n = !r; try { localStorage.setItem('cortexa.sidebar', n ? 'rail' : 'full'); } catch { /* storage unavailable */ } return n; }), []);
  const showTip = (label: string) => (e: React.SyntheticEvent<HTMLElement>) => { if (rail) setTip({ label, top: e.currentTarget.getBoundingClientRect().top + e.currentTarget.offsetHeight / 2 }); };
  const now = useClock();
  const { prefs } = usePrefs(me?.id);

  /* session lifecycle — activity keep-alive, idle + absolute expiry */
  useEffect(() => {
    const touch = () => touchSession();
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    const iv = window.setInterval(() => {
      const sid = db.session.sessionId;
      const s = sid ? db.sessions.find((x) => x.id === sid) : undefined;
      if (!s) return;
      if (Date.now() - s.lastSeen > idleSignOutMs(prefs.lockMinutes)) logout(prefs.lockMinutes > 0 ? 'Signed out after 4 hours of inactivity.' : 'Signed out after 30 minutes of inactivity.');
      else if (Date.now() - s.createdAt > SESSION_ABS_MS) logout('Session expired after 12 hours. Please sign in again.');
    }, 30000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(iv);
    };
  }, [db.session.sessionId, db.sessions, touchSession, logout, prefs.lockMinutes]);

  /* Ctrl/Cmd+K focuses the global registry search */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('cortexa:focus-search'));
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleRail();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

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

  const navTo = (r: Route) => { nav(r); setSideOpen(false); };

  type NavItem = { name: Route['name']; label: string; icon: (p: { size?: number }) => React.ReactElement; badge?: number; badgeTone?: string };
  const ops: NavItem[] = [];
  if (flag('finance')) ops.push({ name: 'finance', label: 'Finance', icon: IcChart });
  if (flag('deadlines')) ops.push({ name: 'deadlines', label: 'Deadline Centre', icon: IcClock });
  if (flag('announcements')) ops.push({ name: 'announcements', label: 'Announcements', icon: IcBell });
  if (flag('assets')) ops.push({ name: 'assets', label: 'Assets', icon: IcColumns });

  const unitTerm = sector?.terminology?.unit ?? 'Department';
  const unitPlural = /s$/i.test(unitTerm) ? unitTerm : `${unitTerm}s`;
  const NAV_ALL: { section: string; items: NavItem[] }[] = [
    {
      section: 'Workspace',
      items: [
        { name: 'dashboard', label: 'Dashboard', icon: IcGrid },
        { name: 'desk-secretary', label: 'Secretary Desk', icon: IcInbox },
        { name: 'desk-executive', label: 'Executive Desk', icon: IcStamp },
      ],
    },
    {
      section: 'Registry',
      items: [
        { name: 'correspondence', label: 'Correspondence', icon: IcEnvelope },
        { name: 'matters', label: 'Matters', icon: IcSeal },
        { name: 'documents', label: 'Documents', icon: IcFile },
        { name: 'scan', label: 'Scan', icon: IcScan },
        { name: 'meetings', label: 'Meetings', icon: IcUsers },
        { name: 'approvals', label: 'Approvals', icon: IcStamp, badge: pendingApprovals, badgeTone: 'bg-[#b34f08]' },
        { name: 'workflows', label: 'Pipelines', icon: IcBranch },
        { name: 'tasks', label: 'Tasks', icon: IcCheckSquare, badge: overdueTasks, badgeTone: 'bg-[#c43d30]' },
        { name: 'calendar', label: 'Calendar', icon: IcCalendar },
        { name: 'notes', label: 'Notes', icon: IcBook },
      ],
    },
    ...(ops.length ? [{ section: 'Operations', items: ops }] : []),
    // Connect shares work between organisations on the server, so it exists only in a real workspace.
    ...(backend ? [{ section: 'Collaboration', items: [{ name: 'connect' as const, label: 'Connect', icon: IcLink }] }] : []),
    {
      section: 'Institution',
      items: [
        { name: 'contacts', label: 'Contacts', icon: IcBook },
        { name: 'departments', label: unitPlural, icon: IcColumns },
        { name: 'reports', label: 'Reports', icon: IcChart },
        { name: 'archive', label: 'Archive', icon: IcArchive },
      ],
    },
  ];
  // Only modules the organisation has switched on (and that its plan includes) appear in navigation.
  const NAV = NAV_ALL
    .map((g) => ({ ...g, items: g.items.filter((it) => { const m = ROUTE_MODULE[it.name]; return !m || moduleOn(m); }) }))
    .filter((g) => g.items.length > 0);
  const showAdmin = canUser('manageOrg') || canUser('viewAudit') || canUser('manageUsers');

  const isActive = (name: Route['name']) =>
    route.name === name ||
    (name === 'matters' && route.name === 'matter') ||
    (name === 'meetings' && route.name === 'meeting');

  const QUICK: { key: Exclude<QAKey, null> | 'search'; label: string; icon: React.ReactElement }[] = [
    { key: 'corr', label: 'Register Correspondence', icon: <IcRegistry size={15} /> },
    { key: 'doc', label: 'Upload Document', icon: <IcFile size={15} /> },
    { key: 'meeting', label: 'Create Meeting', icon: <IcUsers size={15} /> },
    { key: 'task', label: 'Create Task', icon: <IcCheckSquare size={15} /> },
    { key: 'memo', label: 'Create Memo', icon: <IcMail size={15} /> },
    { key: 'matter', label: 'Create Matter', icon: <IcSeal size={15} /> },
    { key: 'contact', label: 'Add Contact', icon: <IcBook size={15} /> },
    { key: 'search', label: 'Search Records', icon: <IcSearch size={15} /> },
  ];

  return (
    <div className="min-h-full flex">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      {/* ── sidebar ── */}
      {sideOpen && <div className="fixed inset-0 z-40 bg-pine-950/50 lg:hidden anim-fade" onClick={() => setSideOpen(false)} />}
      <aside className={cx(
        'fixed lg:sticky top-0 z-40 h-screen w-[248px] shrink-0 transition-[width,transform] bg-pine-900 sidebar-texture text-pine-200 flex flex-col transition-transform duration-300 lg:translate-x-0',
        sideOpen ? 'translate-x-0' : '-translate-x-full', rail && 'lg:w-[72px]',
      )}>
        <button className="lg:hidden absolute right-3 top-4 text-pine-200 hover:text-white cursor-pointer" onClick={() => setSideOpen(false)} aria-label="Close menu"><IcX size={18} /></button>
        <div className={cx('px-4 pt-5 pb-4', rail && 'lg:px-0 lg:flex lg:flex-col lg:items-center')}>
          <span className={cx(rail && 'lg:hidden')}><BrandLockup surface="onDark" size={42} /></span>
          {rail && <span className="hidden lg:block"><BrandSymbol surface="onDark" size={38} /></span>}
          {orgChoices.length > 1 ? (
            <div className={cx('relative mt-3 -mx-1', rail && 'lg:hidden')}>
              <button ref={orgTrigger} type="button" aria-haspopup="menu" aria-expanded={orgMenu} onClick={() => setOrgMenu((v) => !v)} onKeyDown={(e) => { if (e.key === 'Escape') setOrgMenu(false); if (e.key === 'ArrowDown' && !orgMenu) { e.preventDefault(); setOrgMenu(true); } }}
                className="w-full flex items-center gap-1.5 rounded-md px-1 py-1 text-left text-[10px] font-bold uppercase tracking-[0.16em] text-pine-300/80 hover:bg-white/5 cursor-pointer" title="Switch organisation">
                <span className="truncate flex-1">{org?.name ?? 'Workspace'}</span><IcChevD size={12} />
              </button>
              {orgMenu && (
                <div ref={orgList} role="menu" aria-label="Your organisations" className="absolute left-0 right-0 z-50 mt-1 rounded-lg border border-white/10 bg-pine-800 p-1 shadow-xl"
                  onKeyDown={(e) => {
                    const items = orgItems(); const i = items.indexOf(document.activeElement as HTMLButtonElement);
                    if (e.key === 'Escape') { e.preventDefault(); closeOrgMenu(true); }
                    else if (e.key === 'Tab') closeOrgMenu(false);
                    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
                    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
                    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
                  }}>
                  {orgChoices.map((c) => (
                    <button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === org?.id}
                      onClick={() => { setOrgMenu(false); void switchOrganisation(c.id); }}
                      className={cx('w-full rounded-md px-2.5 py-2 text-left text-[12px] normal-case tracking-normal cursor-pointer hover:bg-white/10', c.id === org?.id ? 'text-white' : 'text-pine-200')}>
                      <span className="block font-semibold truncate">{c.name}</span>
                      <span className="block text-[10.5px] text-pine-300/80 truncate">{c.roleName}{c.id === org?.id ? ' · current' : ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className={cx('text-[10px] font-bold uppercase tracking-[0.16em] text-pine-300/70 mt-3.5 truncate', rail && 'lg:hidden')}>{org?.name ?? 'Workspace'}</p>
          )}
        </div>
        <div className="mx-4 border-t border-white/10" />
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {NAV.map((g) => (
            <div key={g.section}>
              <p className={cx('px-2.5 mb-1 text-[9.5px] font-bold uppercase tracking-[0.18em] text-pine-300/70', rail && 'lg:hidden')}>{g.section}</p>
              {rail && <div className="hidden lg:block mx-3 mb-2 border-t border-white/10" />}
              <div className="space-y-0.5">
                {g.items.map((it) => (
                  <button key={it.name} aria-label={rail ? it.label : undefined} aria-current={isActive(it.name) ? 'page' : undefined} className={cx('nav-item relative', rail && 'rail', isActive(it.name) && 'active')} onClick={() => navTo({ name: it.name })}
                    onPointerEnter={(e) => { showTip(it.label)(e); const v = viewForRoute(it.name); if (v) prefetchView(v); }} onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)} onFocus={(e) => { showTip(it.label)(e); const v = viewForRoute(it.name); if (v) prefetchView(v); }}>
                    <it.icon size={16} />
                    <span className={cx('flex-1 text-left', rail && 'lg:hidden')}>{it.label}</span>
                    {!!it.badge && <span className={cx('text-[10px] font-mono font-semibold text-white rounded px-1.5 py-px', it.badgeTone, rail && 'lg:absolute lg:top-0.5 lg:right-2 lg:px-1 lg:text-[9px]')}>{it.badge}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {showAdmin && (
            <div>
              <p className={cx('px-2.5 mb-1 text-[9.5px] font-bold uppercase tracking-[0.18em] text-pine-300/70', rail && 'lg:hidden')}>Administration</p>
              {rail && <div className="hidden lg:block mx-3 mb-2 border-t border-white/10" />}
              <button aria-label={rail ? 'Admin Console' : undefined} className={cx('nav-item', rail && 'rail', isActive('admin') && 'active')} onClick={() => navTo({ name: 'admin' })}
                onPointerEnter={showTip('Admin Console')} onPointerLeave={() => setTip(null)} onFocus={showTip('Admin Console')} onBlur={() => setTip(null)}>
                <IcShield size={16} /><span className={cx('flex-1 text-left', rail && 'lg:hidden')}>Admin Console</span>
              </button>
            </div>
          )}
        </nav>
        <div className={cx('px-4 py-3 border-t border-white/10', rail && 'lg:px-2')}>
          <button type="button" onClick={toggleRail} aria-expanded={!rail} aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'} title={`${rail ? 'Expand' : 'Collapse'} sidebar (Ctrl+B)`}
            className={cx('hidden lg:flex items-center gap-2.5 w-full rounded-md px-2.5 py-[7px] mb-2 text-[12px] text-pine-300 hover:text-white hover:bg-white/[0.07] cursor-pointer', rail && 'justify-center px-0')}>
            <IcSidebar size={16} />{!rail && <span>Collapse</span>}
          </button>
          <div className={cx('flex items-center gap-2.5', rail && 'lg:flex-col lg:gap-2')}>
            {me && <Avatar name={me.name} color={me.color} size={34} photo={me.photo} />}
            <div className={cx('min-w-0 flex-1', rail && 'lg:hidden')}>
              <p className="text-[12.5px] font-semibold text-white truncate">{me?.name}</p>
              <p className="text-[10.5px] text-pine-200 truncate">{me?.title}</p>
            </div>
            <button onClick={() => logout()} className="text-pine-300 hover:text-clay-500 transition-colors cursor-pointer p-1" title="Sign out" aria-label="Sign out">
              <IcLogout size={16} />
            </button>
          </div>
          <p className={cx('text-[9.5px] text-pine-300/70 mt-2.5 leading-relaxed', rail && 'lg:hidden')}>Your office never closes.<br />Work never stops.</p>
        </div>
      </aside>
      {rail && tip && <div role="tooltip" className="hidden lg:block fixed z-50 -translate-y-1/2 rounded-md bg-pine-950 text-white text-[12px] font-medium px-2.5 py-1.5 shadow-lg pointer-events-none" style={{ left: 80, top: tip.top }}>{tip.label}</div>}

      {/* ── main column ── */}
      <div className="flex-1 min-w-0 flex flex-col ledger-bg">
        <header className="sticky top-0 z-30 bg-card/90 backdrop-blur border-b border-line">
          <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-6 h-14">
            <button className="lg:hidden text-ink-soft hover:text-ink cursor-pointer" onClick={() => setSideOpen(true)} aria-label="Open menu"><IcMenu size={20} /></button>
            <span className="lg:hidden shrink-0"><BrandSymbol surface="onLight" size={30} /></span>
            <div className="min-w-0">
              <p className="text-[10.5px] text-ink-faint leading-none hidden sm:block truncate max-w-[200px]">{org?.name} <span className="px-1">/</span> Workspace</p>
              <h2 className="font-display font-bold text-[14.5px] text-ink leading-tight truncate">{TITLES[route.name] ?? 'Cortexa'}</h2>
            </div>
            <div className="flex-1" />
            <NetworkPill />
            <LiveRegister />
            <span className="hidden 2xl:flex items-center gap-1.5 text-[11.5px] font-mono text-ink-faint whitespace-nowrap"><IcClock size={13} />{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <div className="hidden md:block"><GlobalSearch /></div>
            <button onClick={() => setAssistOpen(true)} className="btn-ghost !px-2.5 relative" title="Cortexa Assistant — ask the register anything">
              <span className="text-brass-600"><IcSpark size={16} /></span>
              <span className="hidden sm:inline">Assistant</span>
            </button>
            <button onClick={() => setNotifOpen(true)} className="btn-ghost !px-2.5 relative" title="Notifications" aria-label="Notifications">
              <IcBell size={16} />
              {unread > 0 && <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#c43d30] text-white text-[9.5px] font-bold flex items-center justify-center pulse-urgent">{unread}</span>}
            </button>
            {canUser('create') || canUser('register') ? (
              <div className="relative">
                <button className="btn-brass !px-2.5" onClick={() => setQuickOpen((v) => !v)} aria-label="Quick actions">
                  <IcPlus size={16} /><span className="hidden sm:inline">Quick</span><span className="hidden sm:inline"><IcChevD size={12} /></span>
                </button>
                {quickOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setQuickOpen(false)} />
                    <div className="absolute right-0 mt-2 w-60 card shadow-xl z-40 py-1.5 anim-pop">
                      {QUICK.map((q) => (
                        <button key={q.key} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-ink-soft hover:bg-pine-50 hover:text-pine-700 transition-colors cursor-pointer"
                          onClick={() => { setQuickOpen(false); if (q.key === 'search') nav({ name: 'search' }); else setQa(q.key); }}>
                          <span className="text-pine-600">{q.icon}</span>{q.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : null}
            <div className="relative">
              <button className="flex items-center gap-1 cursor-pointer" onClick={() => setUserOpen((v) => !v)} aria-label="Account menu">
                {me && <Avatar name={me.name} color={me.color} size={32} photo={me.photo} />}
                <span className="hidden xl:block text-left leading-tight ml-1.5">
                  <span className="block text-[11.5px] font-bold text-ink whitespace-nowrap">{me?.name}</span>
                  <span className="block text-[10px] text-ink-faint whitespace-nowrap">{me?.role}</span>
                </span>
              </button>
              {userOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setUserOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 card shadow-xl z-40 anim-pop">
                    <div className="px-4 py-3 border-b border-line-soft">
                      <p className="font-semibold text-[13.5px] text-ink">{me?.name}</p>
                      <p className="text-[11.5px] text-ink-faint">{me?.email}</p>
                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        {me && <RoleBadge role={me.role} />}
                        <span className="chip bg-moss-100 text-moss-700"><IcCheck size={10} /> Verified</span>
                      </div>
                    </div>
                    <ThemeSwitch />
                    <button className="w-full flex items-center gap-2 px-4 py-2.5 text-[13px] text-ink-soft hover:bg-pine-50 hover:text-pine-700 cursor-pointer"
                      onClick={() => { setUserOpen(false); nav({ name: 'account' }); }}>
                      <IcShield size={15} /> Profile & security
                    </button>
                    <button className="w-full flex items-center gap-2 px-4 py-2.5 text-[13px] text-ink-soft hover:bg-pine-50 hover:text-pine-700 cursor-pointer"
                      onClick={() => { setUserOpen(false); window.dispatchEvent(new Event(LOCK_EVENT)); }}>
                      <IcLock size={15} /> Lock screen <span className="ml-auto text-[10.5px] text-ink-faint">Ctrl+Alt+L</span>
                    </button>
                    <button className="w-full flex items-center gap-2 px-4 py-2.5 text-[13px] text-clay-600 hover:bg-clay-50 cursor-pointer" onClick={() => logout()}>
                      <IcLogout size={15} /> Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="md:hidden px-4 pb-2.5"><GlobalSearch /></div>
        </header>

        {offlineStart && (
          <div role="status" className="px-4 sm:px-6 py-2 bg-brass-50 border-b border-brass-100 text-[12.5px] text-ink-soft">
            <span className="font-semibold text-ink">You opened CORTEXA without a connection.</span> You are seeing the copy saved on this device on {new Date(offlineStart.savedAt).toLocaleString()}. It may be out of date. Changes to tasks and notes are kept and sent when you are back online. Other actions need a connection.
          </div>
        )}
        <main id="main-content" tabIndex={-1} {...contextMenu((t) => recordEntries(t, (m) => toast(m, 'info')), 'Record actions')} className="flex-1 px-4 sm:px-6 py-5 pb-24 lg:pb-5 max-w-[1440px] w-full mx-auto outline-none">{children}</main>
        <footer className="px-6 py-3 border-t border-line text-[10.5px] text-ink-faint flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-mono">CORTEXA Office{backend ? '' : ' · demonstration workspace'}</span>
          <span className="ml-auto" hidden={backend}>Records in this build are stored only in this browser</span>
        </footer>
      </div>

      {/* mobile primary navigation: the five things a person on a phone does most */}
      <nav aria-label="Primary" className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-line grid grid-cols-5 px-2 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        {([
          { name: 'dashboard', label: 'Home', icon: IcGrid },
          { name: 'documents', label: 'Files', icon: IcFile },
          { name: 'tasks', label: 'Tasks', icon: IcCheckSquare },
          { name: 'calendar', label: 'Calendar', icon: IcCalendar },
        ] as { name: Route['name']; label: string; icon: (p: { size?: number }) => React.ReactElement }[]).map((it) => (
          <button key={it.name} onClick={() => navTo({ name: it.name })} aria-current={isActive(it.name) ? 'page' : undefined}
            className={cx('flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold cursor-pointer rounded-lg', isActive(it.name) ? 'text-pine-700' : 'text-ink-faint')}>
            <it.icon size={20} />{it.label}
          </button>
        ))}
        <button onClick={() => setSideOpen(true)} className="flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold text-ink-faint cursor-pointer rounded-lg">
          <IcMenu size={20} />More
        </button>
      </nav>

      <QAHost open={qa} onClose={() => setQa(null)} />
      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} items={myNotifs} onRead={markNotificationRead} onReadAll={markAllNotificationsRead} nav={nav} />
      <AssistantDrawer open={assistOpen} onClose={() => setAssistOpen(false)} />
      <ToastHost />
    </div>
  );
}

/* ── global search ───────────────────────────────────────────────────── */
export const HIT_GROUPS: { kind: HitKind; label: string; route: Route['name']; preview: number }[] = [
  { kind: 'correspondence', label: 'Correspondence', route: 'correspondence', preview: 3 },
  { kind: 'document', label: 'Documents', route: 'documents', preview: 3 },
  { kind: 'matter', label: 'Matters', route: 'matter', preview: 3 },
  { kind: 'meeting', label: 'Meetings', route: 'meeting', preview: 2 },
  { kind: 'task', label: 'Tasks', route: 'tasks', preview: 2 },
  { kind: 'contact', label: 'Contacts', route: 'contacts', preview: 2 },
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

  const groups = HIT_GROUPS.map((g) => ({ label: g.label, route: g.route, items: hits.filter((h) => h.kind === g.kind).slice(0, g.preview) })).filter((g) => g.items.length);

  return (
    <div className={cx('relative', big ? 'w-full' : 'w-64 xl:w-80')}>
      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={15} /></span>
      <input
        ref={inputRef}
        className={cx('input !pl-8', big ? '!h-11 !text-[14px]' : '!pr-14')}
        placeholder="Search correspondence, documents, matters, people…"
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
      {!big && <kbd aria-hidden className="hidden xl:block absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-ink-faint bg-pine-50 px-1.5 py-0.5 rounded font-sans">Ctrl K</kbd>}
      {showDrop && (
        <div className="absolute left-0 right-0 mt-1.5 card shadow-xl z-50 max-h-[420px] overflow-y-auto anim-pop">
          {total === 0 ? (
            <p className="px-4 py-4 text-[12.5px] text-ink-faint" role="status">{searching ? 'Searching…' : `No records visible to you match “${q}”.`}</p>
          ) : (
            groups.map((g) => (
              <div key={g.label}>
                <p className="px-3.5 pt-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-ink-faint">{g.label}</p>
                {g.items.map((it) => (
                  <button key={it.id} disabled={!it.openable} className="w-full text-left px-3.5 py-2 hover:bg-pine-50 transition-colors cursor-pointer disabled:cursor-default"
                    onMouseDown={(e) => { e.preventDefault(); if (!it.openable) return; nav({ name: g.route, id: it.id }); setFocus(false); }}>
                    <p className="text-[13px] font-medium text-ink truncate">{it.title}</p>
                    <p className="text-[11px] text-ink-faint ref truncate">{[it.ref, it.detail, it.archived ? 'Archived' : '', it.openable ? '' : 'Older record, not loaded here'].filter(Boolean).join(' · ')}</p>
                  </button>
                ))}
              </div>
            ))
          )}
          {deviceOnly && <p className="px-3.5 py-2 text-[11px] text-clay-700">The server could not be reached. Showing only what this device has loaded.</p>}
          <button className="w-full px-3.5 py-2.5 border-t border-line-soft text-[12px] font-semibold text-pine-700 hover:bg-pine-50 cursor-pointer flex items-center gap-1.5"
            onMouseDown={(e) => { e.preventDefault(); nav({ name: 'search', q: q.trim() }); setFocus(false); }}>
            <IcSearch size={13} /> View all {total} result{total === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ── notifications ───────────────────────────────────────────────────── */
const CAT_META: Record<NotificationItem['category'], string> = {
  Meetings: 'bg-steel-100 text-steel-700', Tasks: 'bg-pine-100 text-pine-700',
  Approvals: 'bg-brass-100 text-brass-700', Correspondence: 'bg-moss-100 text-moss-700',
  Deadlines: 'bg-clay-100 text-clay-700', System: 'bg-line-soft text-ink-soft',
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

  /* group related notifications (same title) — show latest + "N updates" */
  const groups = useMemo(() => {
    const map = new Map<string, NotificationItem[]>();
    list.forEach((n) => {
      const key = n.title;
      map.set(key, [...(map.get(key) ?? []), n]);
    });
    return Array.from(map.entries());
  }, [list]);
  return (
    <Drawer open={open} onClose={onClose} title="Notification centre" subtitle={unread ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'You are all caught up'}
      footer={<button className="btn-ghost w-full" onClick={onReadAll} disabled={unread === 0}>Mark all as read</button>}>
      <div className="flex gap-1.5 flex-wrap mb-3">
        {cats.map((c) => (
          <button key={c} onClick={() => setCat(c)}
            className={cx('chip cursor-pointer transition-colors', cat === c ? 'bg-pine-700 text-pine-50' : 'bg-line-soft text-ink-faint hover:text-ink')}>
            {c}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="text-[13px] text-ink-faint py-8 text-center">No {cat === 'All' ? '' : cat.toLowerCase() + ' '}notifications.</p>
      ) : (
        <div className="space-y-1.5">
          {groups.map(([title, ns]) => {
            const isExpanded = expanded.has(title) || ns.length === 1;
            const unreadInGroup = ns.filter((n) => !n.read).length;
            return (
              <div key={title} className="space-y-1.5">
                {ns.length > 1 && !isExpanded && (
                  <button className="w-full text-left rounded-md border border-brass-300/70 bg-brass-50 px-3 py-2.5 cursor-pointer hover:border-brass-500 transition-colors"
                    onClick={() => setExpanded((s) => new Set(s).add(title))}>
                    <div className="flex items-center gap-2">
                      {unreadInGroup > 0 && <span className="dot bg-clay-500 pulse-urgent" />}
                      <span className={cx('chip', CAT_META[ns[0].category])}>{ns[0].category}</span>
                      <span className="chip bg-brass-100 text-brass-700">{ns.length} updates</span>
                      <span className="ml-auto text-[10.5px] text-ink-faint font-mono">{relTime(ns[0].at)}</span>
                    </div>
                    <p className="text-[13px] font-semibold text-ink mt-1.5 leading-snug">{title}</p>
                    <p className="text-[12px] text-brass-700 font-medium mt-0.5">Latest: {ns[0].body}</p>
                  </button>
                )}
                {(isExpanded ? ns : []).map((n) => (
                  <button key={n.id}
                    className={cx('w-full text-left rounded-md border px-3 py-2.5 transition-all cursor-pointer',
                      n.read ? 'bg-card border-line-soft opacity-75' : 'bg-pine-50/70 border-pine-200 hover:border-pine-400')}
                    onClick={() => { onRead(n.id); if (n.link) { nav(n.link); onClose(); } }}>
                    <div className="flex items-center gap-2">
                      {!n.read && <span className="dot bg-clay-500 pulse-urgent" />}
                      <span className={cx('chip', CAT_META[n.category])}>{n.category}</span>
                      {ns.length > 1 && <span className="chip bg-line-soft text-ink-faint">×{ns.length}</span>}
                      <span className="ml-auto text-[10.5px] text-ink-faint font-mono">{relTime(n.at)}</span>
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

/* ── assistant ───────────────────────────────────────────────────────── */
interface AiMsg { who: 'me' | 'ai'; text: string; links?: { label: string; route: Route }[] }

function AssistantDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { askAssistant, nav } = useStore();
  const [msgs, setMsgs] = useState<AiMsg[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, thinking]);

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
    }, 420);
  };

  return (
    <Drawer open={open} onClose={onClose} title={<span className="flex items-center gap-2"><span className="text-brass-600"><IcSpark size={16} /></span>Cortexa Assistant</span>}
      subtitle="Natural-language queries over the register · respects your access level · never alters records"
      w="max-w-lg"
      footer={
        <div className="flex gap-2">
          <input className="input flex-1" placeholder="Ask about correspondence, deadlines, matters…" value={input}
            onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask(input)} />
          <button className="btn-primary !px-3" onClick={() => ask(input)} aria-label="Ask"><IcSend size={15} /></button>
        </div>
      }>
      {msgs.length === 0 ? (
        <div>
          <p className="text-[13px] text-ink-soft leading-relaxed">
            Ask the register anything. The assistant searches the same index as global search — including OCR-extracted scan text — and only returns records your role may see.
          </p>
          <p className="label mt-4">Try one of these</p>
          <div className="flex flex-col gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => ask(s)} className="text-left text-[13px] px-3 py-2 rounded-md border border-line bg-card hover:border-brass-400 hover:bg-brass-50 transition-colors cursor-pointer flex items-center gap-2">
                <span className="text-brass-600"><IcSpark size={13} /></span>{s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {msgs.map((m, i) => (
            <div key={i} className={cx('anim-rise', m.who === 'me' ? 'flex justify-end' : '')}>
              <div className={cx('max-w-[92%] rounded-lg px-3.5 py-2.5 text-[13px] leading-relaxed',
                m.who === 'me' ? 'bg-pine-700 text-pine-50' : 'bg-line-soft/70 border border-line text-ink')}>
                {m.text}
                {m.links && m.links.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    {m.links.map((l, j) => (
                      <button key={j} onClick={() => { nav(l.route); onClose(); }}
                        className={cx('text-left text-[12px] font-medium rounded px-2 py-1.5 transition-colors cursor-pointer flex items-center gap-1.5',
                          m.who === 'me' ? 'bg-pine-800 hover:bg-pine-600 text-pine-100' : 'bg-card border border-line hover:border-pine-400 text-pine-700')}>
                        <IcPaperclip size={12} /> {l.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {thinking && (
            <div className="flex items-center gap-1.5 text-ink-faint text-[12px]">
              <span className="dot bg-pine-500 animate-pulse" /><span className="dot bg-pine-400 animate-pulse [animation-delay:120ms]" /><span className="dot bg-pine-300 animate-pulse [animation-delay:240ms]" />
              consulting the register…
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}
    </Drawer>
  );
}

/* keep referenced icons for tree-shaking safety */
void [IcEdit, Chip, fmtTime12];
