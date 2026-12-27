import React, { Suspense, useEffect } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { Shell } from './components/shell';
import { GlobalSearch } from './components/shell';
import { Login } from './views/Login';
import { NewPassword } from './views/NewPassword';
import { recoveryState } from './lib/recovery';
import { Welcome } from './views/Welcome';
import { NoWorkspace } from './views/NoWorkspace';
import { ToastHost } from './components/ui';
import { AccountHold } from './views/AccountHold';
import { DeviceLimit } from './views/DeviceLimit';
import { Join, type JoinInvite } from './views/Join';
import { SetupWizard } from './views/Login';
import { LaunchScreen } from './components/Launch';
import { Dashboard } from './views/Dashboard';
import { EmptyState, Chip } from './components/ui';
import { IcSearch, IcEnvelope, IcFile, IcSeal, IcUsers, IcCheckSquare, IcBook } from './components/icons';
import type { Route } from './lib/types';
import { View, prefetchAllWhenIdle } from './lib/views';
import { DEMO_MODE } from './lib/config';
import { LockGate } from './components/LockGate';

function SearchView() {
  const { route, searchAll, nav } = useStore();
  const q = route.q ?? '';
  const res = searchAll(q);
  const total = res.correspondence.length + res.documents.length + res.matters.length + res.meetings.length + res.tasks.length + res.contacts.length;

  type Section = { label: string; icon: React.ReactNode; routeName: Route['name']; items: { id: string; title: string; sub: string; chip: React.ReactNode }[] };
  const allSections: Section[] = [
    { label: 'Correspondence', icon: <IcEnvelope size={14} />, routeName: 'correspondence', items: res.correspondence.map((c) => ({ id: c.id, title: c.subject, sub: `${c.ref} · ${c.direction} · ${c.senderOrg ?? c.recipientOrg ?? ''} · ${c.status}`, chip: <Chip meta={{ label: c.type, chip: 'bg-pine-100 text-pine-700', dot: 'bg-pine-500' }} /> })) },
    { label: 'Documents', icon: <IcFile size={14} />, routeName: 'documents', items: res.documents.map((d) => ({ id: d.id, title: d.title, sub: `${d.fileNumber} · ${d.category} · ${d.security}${d.ocr ? ' · OCR indexed' : ''}`, chip: <Chip meta={{ label: d.status, chip: 'bg-steel-100 text-steel-700', dot: 'bg-steel-500' }} /> })) },
    { label: 'Matters', icon: <IcSeal size={14} />, routeName: 'matter', items: res.matters.map((m) => ({ id: m.id, title: m.title, sub: `${m.fileNumber} · ${m.category} · ${m.status}`, chip: <Chip meta={{ label: m.status, chip: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600' }} /> })) },
    { label: 'Meetings', icon: <IcUsers size={14} />, routeName: 'meeting', items: res.meetings.map((m) => ({ id: m.id, title: m.title, sub: `${m.date} · ${m.venue} · ${m.status}`, chip: <Chip meta={{ label: m.status, chip: 'bg-steel-100 text-steel-700', dot: 'bg-steel-500' }} /> })) },
    { label: 'Tasks', icon: <IcCheckSquare size={14} />, routeName: 'tasks', items: res.tasks.map((t) => ({ id: t.id, title: t.title, sub: `${t.ref} · ${t.status}`, chip: <Chip meta={{ label: t.status, chip: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500' }} /> })) },
    { label: 'Contacts', icon: <IcBook size={14} />, routeName: 'contacts', items: res.contacts.map((c) => ({ id: c.id, title: c.name, sub: `${c.position} · ${c.organisation}`, chip: null })) },
  ];
  const sections = allSections.filter((s) => s.items.length > 0);

  return (
    <div className="max-w-4xl">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass-600 mb-1">Registry search</p>
      <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight mb-4">Search the institutional register</h1>
      <GlobalSearch autoFocus big />
      <p className="text-[12px] text-ink-faint mt-3">
        Searches reference numbers, subjects, senders, recipients, departments, staff, meeting venues, contact tags — and OCR-extracted scan text. Only records your role may see are returned.
      </p>

      {!q && (
        <div className="card mt-6">
          <EmptyState icon={<IcSearch size={20} />} title="Type to search"
            body="Try “Federal Ministry of Housing”, a reference like CFR/ADM, “invitation”, or scan text like “Transcorp Hilton”." />
        </div>
      )}
      {q && total === 0 && (
        <div className="card mt-6">
          <EmptyState icon={<IcSearch size={20} />} title={`No records match “${q}”`}
            body="Nothing visible to your role matches. Reference numbers, sender organisations and OCR text are all indexed — try a shorter keyword." />
        </div>
      )}

      <div className="mt-6 space-y-6">
        {sections.map((s) => (
          <section key={s.label}>
            <h2 className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.14em] text-ink-faint mb-2">
              <span className="text-pine-600">{s.icon}</span>{s.label}
              <span className="ref">({s.items.length})</span>
            </h2>
            <div className="card divide-y divide-line-soft overflow-hidden">
              {s.items.map((it) => (
                <button key={it.id} onClick={() => nav({ name: s.routeName, id: it.id })}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-pine-50/70 transition-colors cursor-pointer text-left">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13.5px] font-medium text-ink truncate">{it.title}</span>
                    <span className="block text-[11.5px] text-ink-faint truncate mt-0.5 ref">{it.sub}</span>
                  </span>
                  {it.chip}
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
  const [mode, setMode] = React.useState<'join' | 'welcome' | 'signin' | 'register'>(token ? 'join' : 'welcome');
  const [invite, setInvite] = React.useState<JoinInvite | undefined>();
  if (mode === 'join' && token) return <Join token={token} onHome={() => setMode('welcome')} onSignIn={() => setMode('signin')} onCreate={(i) => { setInvite(i); setMode('register'); }} />;
  if (mode === 'welcome') return <Welcome onSignIn={() => setMode('signin')} onGetStarted={() => setMode('register')} />;
  return <Login key={mode} initialScreen={mode === 'register' ? 'register' : 'signin'} invite={invite} onHome={() => setMode('welcome')} />;
}

function Router() {
  const { me, route, authState, org, canUser, backend, db, demoLogin } = useStore();
  const signedIn = !!me;
  useEffect(() => { if (signedIn) prefetchAllWhenIdle(); }, [signedIn]);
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
  if (authState.status === 'booting') return <div className="min-h-screen grid place-items-center bg-paper" role="status" aria-live="polite"><span className="text-[13px] text-ink-faint">Opening your workspace…</span></div>;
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
    case 'desk-executive': view = <View.executive />; break;
    case 'correspondence': view = <View.correspondence />; break;
    case 'matters': case 'matter': view = <View.matters />; break;
    case 'documents': view = <View.documents />; break;
    case 'meetings': case 'meeting': view = <View.meetings />; break;
    case 'approvals': view = <View.approvals />; break;
    case 'workflows': view = <View.workflows />; break;
    case 'notes': view = <View.notes />; break;
    case 'scan': view = <View.scan />; break;
    case 'tasks': view = <View.tasks />; break;
    case 'calendar': view = <View.calendar />; break;
    case 'contacts': view = <View.contacts />; break;
    case 'departments': view = <View.departments />; break;
    case 'reports': view = <View.reports />; break;
    case 'archive': view = <View.archive />; break;
    case 'admin': view = <View.admin />; break;
    case 'account': view = <View.account />; break;
    case 'search': view = <SearchView />; break;
    case 'finance': view = <View.finance />; break;
    case 'deadlines': view = <View.deadlines />; break;
    case 'announcements': view = <View.announcements />; break;
    case 'assets': view = <View.assets />; break;
    default: view = <Dashboard />;
  }

  return (
    <LockGate>
    <Shell>
      {backend && <p role="note" className="mb-3 rounded-lg border border-line bg-paper px-3 py-2 text-[12px] text-ink-soft">Pre-release workspace: sign-in, organisation, staff and invitations are secured on the server. Documents, tasks, notes and settings are kept for this session only until server storage is connected.</p>}
      <Suspense fallback={<PageSkeleton />}>
        <div key={`${route.name}:${route.id ?? ''}:${route.q ?? ''}`} className="anim-fade">{view}</div>
      </Suspense>
    </Shell>
    </LockGate>
  );
}

/* Skeleton shown while a code-split module streams in. */
function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <div className="skeleton h-3 w-32 rounded" />
        <div className="skeleton h-7 w-72 rounded" />
        <div className="skeleton h-3 w-96 max-w-full rounded" />
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="skeleton h-24 rounded-lg" />
        <div className="skeleton h-24 rounded-lg" />
        <div className="skeleton h-24 rounded-lg" />
      </div>
      <div className="skeleton h-64 rounded-lg" />
    </div>
  );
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
        <div className="card max-w-md w-full p-7 anim-pop">
          <p className="font-display font-extrabold text-[20px] text-ink tracking-tight">The registry hit an unexpected snag</p>
          <p className="text-[13px] text-ink-soft mt-2 leading-relaxed">
            Your institutional records are safe in this browser. Reloading usually resolves this;
            if it persists, a safe restart clears only the local application cache.
          </p>
          <p className="text-[11px] font-mono text-ink-faint mt-3 break-words">{String(this.state.error.message || 'Unknown error').slice(0, 140)}</p>
          <div className="flex gap-2 mt-5">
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
