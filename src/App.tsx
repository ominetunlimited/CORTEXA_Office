import { WritingAssist } from './components/WritingAssist';
import React, { Suspense, useEffect } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { Shell, GlobalSearch, HIT_GROUPS } from './components/shell';
import { useRecordSearch, type HitKind } from './lib/useRecordSearch';
import { Login } from './views/Login';
import { NewPassword } from './views/NewPassword';
import { recoveryState } from './lib/recovery';
import { Welcome } from './views/Welcome';
import { NoWorkspace } from './views/NoWorkspace';
import { GuestSignup } from './views/GuestSignup';
import { ToastHost } from './components/ui';
import { AccountHold } from './views/AccountHold';
import { DeviceLimit } from './views/DeviceLimit';
import { Join, type JoinInvite } from './views/Join';
import { SetupWizard } from './views/Login';
import { LaunchScreen } from './components/Launch';
import { Dashboard } from './views/Dashboard';
import { EmptyState, Chip, DashboardSkeleton, WorkspaceBootSkeleton } from './components/ui';
import { IcSearch, IcEnvelope, IcFile, IcSeal, IcUsers, IcCheckSquare, IcBook, IcShield } from './components/icons';
import type { Route } from './lib/types';
import { View, prefetchAllWhenIdle } from './lib/views';
import { DEMO_MODE } from './lib/config';
import { LockGate } from './components/LockGate';
import { ModuleAccessGate } from './components/ModuleAccessGate';
import { BrandLogoBadge, NotFound } from './views/NotFound';
import { PublicVerify } from './views/PublicVerify';
import { BlogView } from './views/BlogView';
import { OMINET_EVENT, PRIMARY_OWNER_EMAILS, canAccessOminetAdmin } from './lib/ominet-platform';

function verifyCodeFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  const p = window.location.pathname || '/';
  const m = p.match(/^\/verify(?:\/([^/]*))?\/?$/i);
  if (!m) return null;
  return decodeURIComponent(m[1] || '');
}

function isBlogPath(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname || '/';
  return /^\/blog\/?$/i.test(p);
}

function isUnknownPath(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname || '/';
  if (verifyCodeFromPath() !== null) return false;
  if (isBlogPath()) return false;
  return p !== '/' && p !== '/index.html' && p !== '/join';
}

function SearchView() {
  const { route, nav } = useStore();
  const q = route.q ?? '';
  const { hits, searching, deviceOnly } = useRecordSearch(q);
  const total = hits.length;
  const icons: Record<HitKind, React.ReactNode> = {
    correspondence: <IcEnvelope size={14} />, document: <IcFile size={14} />, matter: <IcSeal size={14} />,
    meeting: <IcUsers size={14} />, task: <IcCheckSquare size={14} />, contact: <IcBook size={14} />,
    contract: <IcShield size={14} />, project: <IcCheckSquare size={14} />, procurement: <IcFile size={14} />,
    hr: <IcUsers size={14} />, connect: <IcBook size={14} />,
    visitor: <IcUsers size={14} />, inventory: <IcFile size={14} />, fleet: <IcSeal size={14} />,
    facility: <IcShield size={14} />, helpdesk: <IcEnvelope size={14} />, travel: <IcBook size={14} />,
    compliance: <IcShield size={14} />, service: <IcUsers size={14} />, position: <IcUsers size={14} />,
  };
  const sections = HIT_GROUPS.map((g) => ({ ...g, icon: icons[g.kind], items: hits.filter((h) => h.kind === g.kind) })).filter((s) => s.items.length > 0);

  return (
    <div className="max-w-4xl">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass-600 mb-1">Registry search</p>
      <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight mb-4">Search the institutional register</h1>
      <GlobalSearch autoFocus big />
      <p className="text-[12px] text-ink-faint mt-3">
        Searches documents, correspondence, matters, meetings, tasks and contacts, including archived records and the text of documents. Only records you may see are returned.
      </p>
      {deviceOnly && <p role="status" className="text-[12px] text-clay-700 mt-2">The server could not be reached. Showing only what this device has loaded.</p>}
      {q && searching && total === 0 && <p role="status" className="text-[12.5px] text-ink-faint mt-4">Searching…</p>}

      {!q && (
        <div className="card mt-6">
          <EmptyState icon={<IcSearch size={20} />} title="Type to search" body="Try a subject, a sender, part of a reference number or words from inside a document." />
        </div>
      )}
      {q && !searching && total === 0 && (
        <div className="card mt-6">
          <EmptyState icon={<IcSearch size={20} />} title={`No records match “${q}”`} body="Nothing visible to you matches. Try fewer words or part of a reference number." />
        </div>
      )}

      <div className="mt-6 space-y-6">
        {sections.map((s) => (
          <section key={s.kind}>
            <h2 className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.14em] text-ink-faint mb-2">
              <span className="text-pine-600">{s.icon}</span>{s.label}
              <span className="ref">({s.items.length})</span>
            </h2>
            <div className="card divide-y divide-line-soft overflow-hidden">
              {s.items.map((it) => (
                <button key={it.id} disabled={!it.openable} onClick={() => nav({ name: s.route, id: it.id })}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-pine-50/70 transition-colors cursor-pointer text-left disabled:cursor-default">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13.5px] font-medium text-ink truncate">{it.title}</span>
                    <span className="block text-[11.5px] text-ink-faint truncate">{[it.ref, it.detail, it.openable ? '' : 'Older record, not loaded on this device'].filter(Boolean).join(' · ')}</span>
                  </span>
                  {it.archived && <span className="chip bg-line-soft text-ink-faint">Archived</span>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/* Public entry: welcome page first, then the existing sign-in and set-up screens. */
function PublicGate() {
  const { backend } = useStore();
  /* An emailed link (/join?t=...) opens the invitation page; the token is kept in memory and removed from the address bar. */
  const [token] = React.useState<string | null>(() => {
    if (!backend || window.location.pathname !== '/join') return null;
    const t = new URLSearchParams(window.location.search).get('t');
    try { window.history.replaceState(null, '', '/'); } catch { /* ignore */ }
    return t;
  });
  /* /?guest=1 is where a person invited to a Connect workspace creates an account without registering an organisation. */
  const [guest] = React.useState(() => backend && new URLSearchParams(window.location.search).has('guest'));
  const [mode, setMode] = React.useState<'join' | 'guest' | 'welcome' | 'blog' | 'signin' | 'register'>(
    token ? 'join' : guest ? 'guest' : isBlogPath() ? 'blog' : 'welcome',
  );
  const [invite, setInvite] = React.useState<JoinInvite | undefined>();
  const goBlog = () => {
    try { window.history.pushState(null, '', '/blog'); } catch { /* ignore */ }
    setMode('blog');
  };
  const goHome = () => {
    try { window.history.pushState(null, '', '/'); } catch { /* ignore */ }
    setMode('welcome');
  };
  if (mode === 'join' && token) return <Join token={token} onHome={goHome} onSignIn={() => setMode('signin')} onCreate={(i) => { setInvite(i); setMode('register'); }} />;
  if (mode === 'guest') return <><GuestSignup onSignIn={() => setMode('signin')} onHome={goHome} /><ToastHost /></>;
  if (mode === 'blog') return <BlogView publicMode onHome={goHome} onSignIn={() => { goHome(); setMode('signin'); }} onGetStarted={() => { goHome(); setMode('register'); }} />;
  if (mode === 'welcome') return <Welcome onSignIn={() => setMode('signin')} onGetStarted={() => setMode('register')} onOpenBlog={goBlog} />;
  return <Login key={mode} initialScreen={mode === 'register' ? 'register' : 'signin'} invite={invite} onHome={goHome} />;
}

function Router() {
  const { me, route, authState, org, canUser, backend, db, demoLogin, nav } = useStore();
  const [unknownPath, setUnknownPath] = React.useState<boolean>(() => isUnknownPath());
  const [verifyCode, setVerifyCode] = React.useState<string | null>(() => verifyCodeFromPath());
  const [, setAllowlistTick] = React.useState(0);
  const signedIn = !!me;
  useEffect(() => { if (signedIn) prefetchAllWhenIdle(); }, [signedIn]);
  useEffect(() => {
    const onPop = () => {
      setVerifyCode(verifyCodeFromPath());
      setUnknownPath(isUnknownPath());
    };
    const onOminet = () => setAllowlistTick((n) => n + 1);
    window.addEventListener('popstate', onPop);
    window.addEventListener(OMINET_EVENT, onOminet);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(OMINET_EVENT, onOminet);
    };
  }, []);
  const clearUnknownAndGo = (target: Route) => {
    try { window.history.replaceState(null, '', '/'); } catch { /* ignore */ }
    setVerifyCode(null);
    setUnknownPath(false);
    nav(target);
  };
  /* Demo deployments only: /?demo=admin|secretary|executive|records signs straight in as that demo person, so a
     shared link (or an AI assistant driving a browser) needs no clicking through the welcome screens.
     Ignored entirely when the app runs against the real backend. */
  const demoParam = React.useRef(typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('demo') : null);
  useEffect(() => {
    const want = demoParam.current;
    if (!want) return;
    demoParam.current = null;
    try { const u = new URL(window.location.href); u.searchParams.delete('demo'); window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); } catch { /* ignore */ }
    if (backend || signedIn || !DEMO_MODE) return;
    const hit = db.users.find((u) => u.orgId === 'org_demo' && ['u_1', 'u_2', 'u_3', 'u_4'].includes(u.id) && u.email.split('@')[0] === want.toLowerCase());
    if (hit) demoLogin(hit.id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (backend && recoveryState) return <NewPassword state={recoveryState} />;
  if (verifyCode !== null) {
    return (
      <>
        <PublicVerify initialCode={verifyCode} onHome={() => clearUnknownAndGo({ name: 'dashboard' })} />
        <ToastHost />
      </>
    );
  }
  if (authState.status === 'booting') return <WorkspaceBootSkeleton />;
  if (unknownPath) {
    return (
      <NotFound
        orgName={org?.name}
        onHome={() => clearUnknownAndGo({ name: 'dashboard' })}
        onSearch={me ? () => clearUnknownAndGo({ name: 'search' }) : undefined}
      />
    );
  }
  if (!me && authState.status === 'offline_unavailable') return (
    <div className="min-h-screen grid place-items-center bg-paper px-6" role="alert">
      <div className="max-w-md text-center">
        <h1 className="font-display font-bold text-[20px] text-ink mb-2">You are offline</h1>
        <p className="text-[13.5px] text-ink-soft leading-relaxed">There is no saved copy of your workspace on this device yet, so it cannot open without a connection. You are still signed in. Connect to the internet and try again. Once you have used CORTEXA online on this device, it can open offline.</p>
        <button className="btn-primary mt-4" onClick={() => window.location.reload()}>Try again</button>
      </div>
    </div>
  );
  if (!me && authState.status === 'orphan') return <NoWorkspace />;
  if (!me && authState.status === 'account_hold') return <AccountHold />;
  if (!me && authState.status === 'device_limit') return <DeviceLimit />;
  if (!me) return <><PublicGate /><ToastHost /></>;
  if (org && !org.setupComplete && canUser('manageOrg')) return <SetupWizard />;

  let view: React.ReactNode;
  switch (route.name) {
    case 'desk-secretary': view = <View.secretary />; break;
    case 'desk-executive': view = <ModuleAccessGate module="desk-executive"><View.executive /></ModuleAccessGate>; break;
    case 'correspondence': view = <View.correspondence />; break;
    case 'matters': case 'matter': view = <View.matters />; break;
    case 'documents': view = <View.documents />; break;
    case 'meetings': case 'meeting': view = <View.meetings />; break;
    case 'approvals': view = <View.approvals />; break;
    case 'workflows': view = <View.workflows />; break;
    case 'notes': view = <View.notes />; break;
    case 'scan': view = <View.scan />; break;
    case 'connect': view = <View.connect />; break;
    case 'chat': view = <View.chat />; break;
    case 'tasks': view = <View.tasks />; break;
    case 'calendar': view = <View.calendar />; break;
    case 'contacts': view = <View.contacts />; break;
    case 'departments': view = <View.departments />; break;
    case 'reports': view = <ModuleAccessGate module="reports"><View.reports /></ModuleAccessGate>; break;
    case 'archive': view = <ModuleAccessGate module="archive"><View.archive /></ModuleAccessGate>; break;
    case 'admin': view = <ModuleAccessGate module="admin"><View.admin /></ModuleAccessGate>; break;
    case 'ominet-admin': view = canAccessOminetAdmin(me?.email)
      ? <View.ominetAdmin />
      : (
        <div className="max-w-xl mx-auto py-16 px-5 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-clay-100 text-clay-700 grid place-items-center mx-auto">
            <IcShield size={22} />
          </div>
          <h1 className="font-editorial font-medium text-[26px] text-ink">Owner Admin access restricted</h1>
          <p className="text-[13.5px] text-ink-soft leading-relaxed">
            Your email (<strong className="text-ink">{me?.email}</strong>) is not authorised to access the Owner Admin Centre.
            Contact a primary owner ({PRIMARY_OWNER_EMAILS.join(' or ')}) to be added under Authorised Access.
          </p>
          <button type="button" className="btn-primary" onClick={() => nav({ name: 'dashboard' })}>Return to workspace</button>
        </div>
      ); break;
    case 'blog': view = <View.blog />; break;
    case 'account': view = <View.account />; break;
    case 'search': view = <SearchView />; break;
    case 'finance': view = <ModuleAccessGate module="finance"><View.finance /></ModuleAccessGate>; break;
    case 'deadlines': view = <View.deadlines />; break;
    case 'announcements': view = <View.announcements />; break;
    case 'assets': view = <ModuleAccessGate module="assets"><View.assets /></ModuleAccessGate>; break;
    case 'contracts': view = <View.contracts />; break;
    case 'projects': view = <View.projects />; break;
    case 'procurement': view = <View.procurement />; break;
    case 'hr': view = <View.hr />; break;
    case 'cloud': view = <View.cloud />; break;
    case 'visitors': view = <View.visitors />; break;
    case 'inventory': view = <View.inventory />; break;
    case 'fleet': view = <View.fleet />; break;
    case 'facilities': view = <View.facilities />; break;
    case 'helpdesk': view = <View.helpdesk />; break;
    case 'travel': view = <View.travel />; break;
    case 'compliance': view = <View.compliance />; break;
    case 'payroll': view = <View.payroll />; break;
    case 'service-desk': view = <View.serviceDesk />; break;
    case 'hierarchy': view = <View.hierarchy />; break;
    case 'dashboard': view = <Dashboard />; break;
    default: view = <NotFound embedded orgName={org?.name} onHome={() => nav({ name: 'dashboard' })} onSearch={() => nav({ name: 'search' })} />;
  }

  return (
    <LockGate>
    <Shell>
      <WritingAssist />
      <Suspense fallback={<PageSkeleton />}>
        <div key={`${route.name}:${route.id ?? ''}:${route.q ?? ''}`} className="anim-fade">{view}</div>
      </Suspense>
    </Shell>
    </LockGate>
  );
}

/* Skeleton shown while a code-split module streams in. */
function PageSkeleton() {
  return <DashboardSkeleton />;
}

/* last-line-of-defence boundary — the workspace must never render a blank
   page; users get a branded recovery screen with safe restart options.     */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Cortexa recovered from a render error:', error);
  }

  private hardReset = () => {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('cortexa.'))
        .forEach((k) => localStorage.removeItem(k));
      if ('caches' in window) {
        void caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
      }
    } catch { /* storage unavailable */ }
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen ledger-bg flex items-center justify-center p-6">
        <div className="card max-w-md w-full p-8 anim-pop text-center">
          <div className="flex justify-center mb-5">
            <BrandLogoBadge size={58} />
          </div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-clay-600 mb-1.5">Recovery mode</p>
          <p className="font-editorial font-medium text-[24px] text-ink leading-tight tracking-[-0.03em]">The registry hit an unexpected snag</p>
          <p className="text-[13px] text-ink-soft mt-2.5 leading-relaxed">
            Your institutional records are safe in this browser. Reloading usually resolves this;
            if it persists, a safe restart clears only the local application cache.
          </p>
          <p className="text-[11px] font-mono text-ink-faint mt-3 break-words">{String(this.state.error.message || 'Unknown error').slice(0, 140)}</p>
          <div className="flex gap-2 mt-6">
            <button className="btn-primary flex-1" onClick={() => window.location.reload()}>Reload workspace</button>
            <button className="btn-ghost flex-1" onClick={this.hardReset}>Safe restart</button>
          </div>
        </div>
      </div>
    );
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <Router />
      </StoreProvider>
      <LaunchScreen />
    </ErrorBoundary>
  );
}
