import { LOCAL_SUITES } from '../lib/suites';
import { SectorPriorities } from '../components/SectorPriorities';
import { QuickAccess } from '../components/QuickAccess';
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Modal, Toggle } from '../components/ui';
import { QAHost, type QAKey } from '../components/quick';
import {
  IcCalendar, IcEnvelope, IcCheckSquare, IcStamp, IcSeal,
  IcFile, IcChart, IcLink, IcFilters, IcChevR, IcAlert, IcCheck, IcChat,
} from '../components/icons';
import { cx, daysUntil, fmtTime12, dateOnly, fmtDate } from '../lib/utils';
import { CHAT_EVENT, getUnreadCount, loadChatState } from '../lib/chat-service';
import {
  ORG_BRANDING_EVENT,
  brandInitials,
  buildHeroGradient,
  hasCustomOrgBranding,
  isLightColor,
  loadOrgBranding,
  type OrgBranding,
} from '../lib/org-branding';

type DashPrefs = {
  showPulse: boolean;
  showConstellation: boolean;
  showQueue: boolean;
  showInstruments: boolean;
  showHorizon: boolean;
};

const PREFS_KEY = 'cortexa.dashboard.prefs.v3';
const DEFAULT_PREFS: DashPrefs = {
  showPulse: true,
  showConstellation: true,
  showQueue: true,
  showInstruments: true,
  showHorizon: true,
};

function loadPrefs(): DashPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function Dashboard() {
  const { me, org, db, nav, canUser, updateTask, backend } = useStore();
  const [qa, setQa] = useState<QAKey>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState<DashPrefs>(loadPrefs);
  const [chatTick, setChatTick] = useState(0);
  const [brand, setBrand] = useState<OrgBranding>(loadOrgBranding);

  useEffect(() => {
    const onChat = () => setChatTick((n) => n + 1);
    const onBrand = () => setBrand(loadOrgBranding());
    window.addEventListener(CHAT_EVENT, onChat);
    window.addEventListener(ORG_BRANDING_EVENT, onBrand);
    return () => {
      window.removeEventListener(CHAT_EVENT, onChat);
      window.removeEventListener(ORG_BRANDING_EVENT, onBrand);
    };
  }, []);

  const hasBrand = hasCustomOrgBranding(brand);
  const displayOrgName = (hasBrand && brand.name) || org?.name || 'Your institutional workspace';
  const displayLogo = brand.logo || org?.logoUrl || '';
  const showHomeLogo = brand.placements.home !== false;
  const heroBg = brand.heroBg || '';
  const heroIsLight = heroBg ? isLightColor(heroBg) : false;
  const heroAccent = brand.heroAccent || (heroBg ? (heroIsLight ? brand.accent : '#05e1f7') : '#05e1f7');
  const heroStyle: React.CSSProperties | undefined = heroBg || brand.heroBanner
    ? { background: heroBg ? buildHeroGradient(heroBg) : '#170f42' }
    : undefined;
  const heroBtnTextColor = isLightColor(heroAccent) ? '#09202b' : '#ffffff';

  const chatUnread = useMemo(() => {
    if (!me) return 0;
    const st = loadChatState();
    return getUnreadCount(st, me);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, chatTick]);

  const savePrefs = (patch: Partial<DashPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const data = useMemo(() => {
    const corr = db.correspondence.filter((c) => c.orgId === me?.orgId && !c.archived);
    const openStatuses = ['Received', 'Registered', 'Pending Review', 'Assigned', 'In Progress', 'Awaiting Response'];
    const pendingCorr = corr.filter((c) => openStatuses.includes(c.status));
    const overdueCorr = corr.filter(
      (c) => c.responseRequired && c.responseDeadline && daysUntil(c.responseDeadline) < 0 && !['Responded', 'Closed', 'Archived'].includes(c.status),
    );
    const docs = db.documents.filter((d) => d.orgId === me?.orgId && !d.archived);
    const meetings = db.meetings.filter((m) => m.orgId === me?.orgId && !m.archived);
    const today = dateOnly(0);
    const upcoming = meetings
      .filter((m) => m.status !== 'Cancelled' && m.status !== 'Completed' && daysUntil(m.date) >= 0)
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    const agendaToday = upcoming.filter((m) => m.date === today);
    const tasks = db.tasks.filter((t) => t.orgId === me?.orgId && !t.archived);
    const openTasks = tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status));
    const myOpenTasks = openTasks.filter((t) => t.assigneeId === me?.id);
    const overdueTasks = openTasks.filter((t) => t.dueDate && daysUntil(t.dueDate) < 0);
    const approvals = db.approvals.filter((a) => a.orgId === me?.orgId && a.overall === 'Pending');
    const myApprovals = approvals.filter(
      (a) => canUser('approve') && (a.chain[a.currentStep]?.role === me?.role || me?.role === 'Organisation Admin' || me?.role === 'Super Admin'),
    );
    const openMatters = db.matters.filter((m) => m.orgId === me?.orgId && !m.archived && !['Closed', 'Archived'].includes(String(m.status)));
    const recentDocs = [...docs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);

    /* Decision queue: real actionable items from approvals, correspondence, and tasks */
    const queue: {
      id: string;
      title: string;
      meta: string;
      state: string;
      urgent?: boolean;
      icon: React.ReactElement;
      go: () => void;
      taskToggle?: () => void;
    }[] = [];

    myApprovals.slice(0, 2).forEach((a) => {
      queue.push({
        id: `app-${a.id}`,
        title: a.title || 'Pending approval',
        meta: `${a.recordType} · Step ${a.currentStep + 1} of ${a.chain.length}`,
        state: 'Review',
        icon: <IcStamp size={16} />,
        go: () => nav({ name: 'approvals' }),
      });
    });

    overdueCorr.slice(0, 2).forEach((c) => {
      queue.push({
        id: `corr-${c.id}`,
        title: c.subject,
        meta: `${c.ref} · ${c.sender || 'Correspondence'}`,
        state: 'Overdue',
        urgent: true,
        icon: <IcEnvelope size={16} />,
        go: () => nav({ name: 'correspondence', id: c.id }),
      });
    });

    if (queue.length < 3) {
      pendingCorr.filter((c) => !overdueCorr.some((o) => o.id === c.id)).slice(0, 3 - queue.length).forEach((c) => {
        queue.push({
          id: `pcorr-${c.id}`,
          title: c.subject,
          meta: `${c.ref} · ${c.status}`,
          state: 'Register',
          icon: <IcEnvelope size={16} />,
          go: () => nav({ name: 'correspondence', id: c.id }),
        });
      });
    }

    if (queue.length < 3) {
      (myOpenTasks.length ? myOpenTasks : openTasks)
        .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
        .slice(0, 3 - queue.length)
        .forEach((t) => {
          queue.push({
            id: `task-${t.id}`,
            title: t.title,
            meta: `${t.priority} · ${t.dueDate ? fmtDate(t.dueDate) : 'No date'}`,
            state: 'Action',
            icon: <IcCheckSquare size={16} />,
            go: () => nav({ name: 'tasks', id: t.id }),
            taskToggle: () => updateTask(t.id, { status: 'Completed' }, 'Marked complete from Command Centre'),
          });
        });
    }

    /* Horizon timeline: meetings + soonest due tasks */
    const horizon: { time: string; title: string; sub: string; go: () => void }[] = [];
    upcoming.slice(0, 3).forEach((m) => {
      const isToday = m.date === today;
      const d = new Date(m.date + 'T00:00:00');
      const timeLabel = isToday
        ? m.startTime
        : d.toLocaleDateString('en-GB', { month: 'short', day: '2-digit' }).toUpperCase();
      horizon.push({
        time: timeLabel,
        title: m.title,
        sub: `${m.venue || 'Calendar'}${isToday ? ` · ${fmtTime12(m.startTime)}` : ''}`,
        go: () => nav({ name: 'meeting', id: m.id }),
      });
    });

    if (horizon.length < 3) {
      openTasks
        .filter((t) => t.dueDate && daysUntil(t.dueDate) >= 0)
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
        .slice(0, 3 - horizon.length)
        .forEach((t) => {
          const d = new Date(t.dueDate + 'T00:00:00');
          horizon.push({
            time: t.dueDate === today ? 'TODAY' : d.toLocaleDateString('en-GB', { month: 'short', day: '2-digit' }).toUpperCase(),
            title: t.title,
            sub: `${t.priority} task · Due`,
            go: () => nav({ name: 'tasks', id: t.id }),
          });
        });
    }

    const pendingInvites = corr.filter((c) => c.type === 'Invitation' && c.responseStatus === 'Pending');
    const meetingsToAnswer = meetings.filter((m) => m.isInvitation && m.response === 'Pending' && m.participantIds.includes(me?.id ?? ''));
    const invitesWaiting = pendingInvites.length + meetingsToAnswer.length;

    const totalAttention = myApprovals.length + overdueCorr.length + overdueTasks.length + invitesWaiting;

    return {
      docs, corr, pendingCorr, overdueCorr, openMatters, recentDocs,
      upcoming, agendaToday, openTasks, myOpenTasks, overdueTasks,
      approvals, myApprovals, queue, horizon, totalAttention, invitesWaiting,
    };
  }, [db, me, canUser, nav, updateTask]);

  const now = new Date();
  const weekdayLong = now.toLocaleDateString('en-GB', { weekday: 'long' });
  const dayMonth = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const yearStr = now.getFullYear();
  const firstName = (me?.name.split(' ').find((w) => !/^(dr|prof|mr|mrs|ms|mx|engr|barr|rev|hon|chief)\.?$/i.test(w)) ?? me?.name ?? '').trim();

  const instruments: { label: string; sub: string; icon: React.ReactElement; go: () => void }[] = [
    ...(LOCAL_SUITES ? [{ label: 'Office Chat', sub: chatUnread > 0 ? `${chatUnread} unread` : 'Team & Connect', icon: <IcChat size={19} variant="branded" />, go: () => nav({ name: 'chat' }) }] : []),
    { label: 'Documents', sub: 'Records & files', icon: <IcFile size={19} variant="branded" />, go: () => nav({ name: 'documents' }) },
    { label: 'Correspondence', sub: 'Registry desk', icon: <IcEnvelope size={19} variant="branded" />, go: () => nav({ name: 'correspondence' }) },
    { label: 'Connect', sub: 'Partner spaces', icon: <IcLink size={19} variant="branded" />, go: () => nav({ name: 'connect' }) },
    { label: 'Tasks', sub: 'Personal queue', icon: <IcCheckSquare size={19} variant="branded" />, go: () => nav({ name: 'tasks' }) },
    { label: 'Reports', sub: 'Insight & data', icon: <IcChart size={19} variant="branded" />, go: () => nav({ name: 'reports' }) },
  ];

  return (
    <div className="space-y-4 anim-rise">
      {/* ── A. Editorial Intro Masthead with Strategic Org Logo Home ── */}
      <section className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_280px] items-end gap-6 md:gap-9 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {showHomeLogo && (
              <div
                className="w-9 h-9 rounded-[11px] bg-card border border-line grid place-items-center overflow-hidden shrink-0 shadow-xs font-display font-extrabold text-[12px]"
                style={{ color: brand.accent || '#0b8cd0' }}
                title={displayOrgName}
              >
                {displayLogo ? (
                  <img src={displayLogo} alt={displayOrgName} className="w-full h-full object-contain p-1" />
                ) : (
                  brandInitials(displayOrgName)
                )}
              </div>
            )}
            <p className="cx-overline">
              {weekdayLong} / {dayMonth} {yearStr} &nbsp;·&nbsp; {displayOrgName}
            </p>
          </div>
          <h1 className="font-editorial font-medium text-[clamp(42px,5.2vw,76px)] leading-[0.98] tracking-[-0.055em] text-ink mt-3.5 mb-3.5 max-w-[820px] text-balance">
            Make room for<br />
            <em className="not-italic" style={{ color: hasBrand && brand.accent ? brand.accent : 'var(--cx-accent)' }}>meaningful work.</em>
          </h1>
          <p className="text-[13.5px] leading-[1.75] text-ink-soft max-w-[560px]">
            Welcome back, {firstName}. {brand.desc || 'One considered space for the documents, decisions, people and processes that move your organisation forward.'}
          </p>
        </div>

        <div className="border-t md:border-t-0 md:border-l border-line pt-4 md:pt-1.5 md:pb-1.5 md:pl-5 flex md:block items-center justify-between gap-3">
          <div>
            <small className="font-mono text-[9.5px] tracking-[0.14em] text-ink-faint uppercase">Today&rsquo;s date</small>
            <strong className="block font-editorial font-medium text-[26px] md:text-[31px] text-ink mt-1 md:mt-1.5 leading-tight tracking-[-0.03em]">
              {dayMonth}
            </strong>
            <span className="text-[10.5px] text-ink-faint">{weekdayLong} · {yearStr}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 md:mt-4">
            <button
              type="button"
              onClick={() => setPrefsOpen(true)}
              className="btn-ghost btn-sm"
              aria-label="Personalise dashboard"
            >
              <IcFilters size={13} />
              Customize
            </button>
            {canUser('manageOrg') && (
              <button
                type="button"
                onClick={() => nav({ name: 'admin' })}
                className="btn-ghost btn-sm"
                title="Customise organisation logo and hero colour"
              >
                Brand &amp; colour
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── B. Asymmetric Command Deck: Customisable Org Hero + Office Pulse ── */}
      <section className={cx('grid gap-4 items-stretch', prefs.showPulse ? 'grid-cols-1 xl:grid-cols-[minmax(0,1.7fr)_minmax(290px,0.8fr)]' : 'grid-cols-1')}>
        <article
          className="cx-focus-card min-h-[320px] p-7 sm:p-9 flex flex-col justify-between overflow-hidden"
          style={heroStyle}
        >
          {/* Optional cropped organisation hero banner image */}
          {brand.heroBanner && (
            <>
              <img
                src={brand.heroBanner}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: heroIsLight
                    ? `linear-gradient(125deg, ${heroBg}e6 0%, ${heroBg}b8 60%, ${heroBg}cc 100%)`
                    : `linear-gradient(125deg, ${(heroBg || '#170f42')}eb 0%, ${(heroBg || '#170f42')}b0 55%, ${(heroBg || '#170f42')}d4 100%)`,
                }}
              />
            </>
          )}

          {/* Top Bar: Strategic Org Logo & Descriptor + Briefing label */}
          <div className="relative z-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {showHomeLogo && (
                <div
                  className={cx(
                    'w-12 h-12 sm:w-14 sm:h-14 rounded-2xl grid place-items-center overflow-hidden shrink-0 shadow-md font-display font-extrabold text-[17px]',
                    heroIsLight ? 'bg-white border border-black/10' : 'bg-white/95 border border-white/25',
                  )}
                  style={{ color: brand.accent || '#0b8cd0' }}
                >
                  {displayLogo ? (
                    <img src={displayLogo} alt={displayOrgName} className="w-full h-full object-contain p-1.5" />
                  ) : (
                    brandInitials(displayOrgName)
                  )}
                </div>
              )}
              <div className="min-w-0">
                <span
                  className="block font-mono text-[9.5px] tracking-[0.15em] uppercase truncate"
                  style={{ color: heroAccent }}
                >
                  {showHomeLogo ? displayOrgName : 'Your office, in motion'}
                </span>
                <span className={cx('block text-[11px] truncate mt-0.5', heroIsLight ? 'text-[#2c3442]/75' : 'text-white/70')}>
                  {showHomeLogo ? 'Your office, in motion' : displayOrgName}
                </span>
              </div>
            </div>
            <span className={cx('font-mono text-[10px] tracking-[0.12em] shrink-0 hidden sm:inline', heroIsLight ? 'text-[#2c3442]/65' : 'text-[#aaa6d2]')}>
              BRIEFING / 001
            </span>
          </div>

          <div className="relative z-10 max-w-[580px] my-6">
            <h2 className={cx('font-editorial font-medium text-[clamp(34px,3.8vw,52px)] leading-[1.03] tracking-[-0.04em] text-balance', heroIsLight ? 'text-[#121622]' : 'text-white')}>
              Clarity first.<br />Then everything moves.
            </h2>
            <p className={cx('text-[12.5px] leading-[1.7] mt-3 max-w-[460px]', heroIsLight ? 'text-[#283040]/85' : 'text-white/80')}>
              {data.totalAttention > 0
                ? `${data.totalAttention} priority item${data.totalAttention === 1 ? ' is' : 's are'} waiting for your attention. ${data.agendaToday.length > 0 ? `${data.agendaToday.length} meeting${data.agendaToday.length === 1 ? '' : 's'} scheduled today.` : 'Your next step is already in view.'}`
                : 'All urgent items are clear. Stay ahead across your active documents, correspondence and upcoming horizon.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 relative z-10">
            <button
              type="button"
              onClick={() => nav({ name: data.myApprovals.length ? 'approvals' : 'desk-executive' })}
              className="rounded-[10px] px-4 py-2.5 text-[11px] font-bold tracking-[0.01em] cursor-pointer transition-opacity hover:opacity-90"
              style={{ background: heroAccent, color: heroBtnTextColor }}
            >
              Review priorities &nbsp;↗
            </button>
            <button
              type="button"
              onClick={() => nav({ name: 'tasks' })}
              className={cx(
                'rounded-[10px] border px-4 py-2.5 text-[11px] font-medium cursor-pointer transition-colors',
                heroIsLight
                  ? 'bg-black/5 hover:bg-black/10 border-black/15 text-[#121622]'
                  : 'bg-white/10 hover:bg-white/16 border-white/25 text-white',
              )}
            >
              My worklist
            </button>
            {(canUser('create') || canUser('register')) && (
              <button
                type="button"
                onClick={() => setQa('doc')}
                className="rounded-[10px] bg-transparent hover:bg-white/10 px-3 py-2.5 text-[11px] font-semibold cursor-pointer transition-colors"
                style={{ color: heroAccent }}
              >
                + New document
              </button>
            )}
          </div>

          {/* Orbital floating sheet & ring graphic */}
          <div className="hidden sm:block absolute right-[6%] bottom-6 w-[210px] h-[184px] opacity-85 pointer-events-none" aria-hidden="true">
            <div className="cx-focus-ring" style={{ borderColor: heroIsLight ? 'rgba(18,22,34,0.18)' : undefined }} />
            <div
              className="cx-focus-sheet"
              style={heroIsLight ? { background: 'rgba(255,255,255,0.72)', borderColor: 'rgba(18,22,34,0.12)' } : undefined}
            >
              <i className="w-full" />
              <i className="w-3/4" />
              <i className="w-11/12" />
              <i className="w-3/5" />
              <i className="w-4/5" />
            </div>
          </div>
        </article>

        {prefs.showPulse && (
          <aside className="card p-6 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <b className="font-display font-semibold text-[12px] text-ink">Office pulse</b>
              <span className="cx-kicker">Live overview</span>
            </div>

            <div className="font-editorial font-medium text-[60px] leading-[0.95] tracking-[-0.06em] text-ink mt-6 mb-1 tabular-nums">
              {pad2(data.totalAttention)}
              <span className="font-sans text-[14px] font-normal text-ink-faint tracking-normal ml-2">/ items</span>
            </div>
            <p className="text-[11px] text-ink-faint mb-5">Need your attention today</p>

            <div className="mt-auto">
              {([
                { label: 'Approvals awaiting you', val: data.myApprovals.length, hot: data.myApprovals.length > 0, go: () => nav({ name: 'approvals' }) },
                { label: 'Tasks assigned to you', val: data.myOpenTasks.length || data.openTasks.length, hot: data.overdueTasks.length > 0, go: () => nav({ name: 'tasks' }) },
                { label: 'Meetings ahead', val: data.upcoming.length, hot: false, go: () => nav({ name: 'calendar' }) },
                { label: 'Open correspondence', val: data.pendingCorr.length, hot: data.overdueCorr.length > 0, go: () => nav({ name: 'correspondence' }) },
                ...(data.invitesWaiting > 0 ? [{ label: 'Invitations awaiting a response', val: data.invitesWaiting, hot: true, go: () => nav({ name: 'correspondence' }) }] : []),
              ]).map((row) => (
                <button
                  key={row.label}
                  type="button"
                  onClick={row.go}
                  className="w-full flex items-center justify-between py-3 border-t border-line-soft text-[11px] hover:text-ink transition-colors cursor-pointer text-left group"
                >
                  <span className="text-ink-soft group-hover:text-ink transition-colors">{row.label}</span>
                  <b className={cx('font-mono text-[11.5px] font-medium tabular-nums', row.hot ? 'text-brass-600' : 'text-ink')}>
                    {pad2(row.val)}
                  </b>
                </button>
              ))}
            </div>
          </aside>
        )}
      </section>

      <SectorPriorities />

      <QuickAccess variant="bar" />

      {/* ── C. Mid Row: Connected Office Constellation + Decision Queue ── */}
      {(prefs.showConstellation || prefs.showQueue) && (
        <section className={cx('grid gap-4', prefs.showConstellation && prefs.showQueue ? 'grid-cols-1 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]' : 'grid-cols-1')}>
          {prefs.showConstellation && (
            <article className="card p-6 flex flex-col justify-between min-h-[248px]">
              <div className="flex items-start justify-between gap-3 mb-5">
                <div>
                  <p className="cx-kicker">The connected office</p>
                  <h3 className="font-display font-bold text-[13.5px] text-ink mt-1.5">One system. Every workstream.</h3>
                </div>
                <span className="cx-kicker tabular-nums">01 — 04</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[164px_minmax(0,1fr)] items-center gap-6">
                <div className="cx-orbit">
                  <div className="cx-orbit-core" aria-hidden="true">
                    <IcLink size={24} variant="branded" />
                  </div>
                  <button type="button" onClick={() => nav({ name: 'documents' })} title="Documents" className="cx-orbit-node cursor-pointer" style={{ top: -2, left: 60 }}>
                    <IcFile size={13} />
                  </button>
                  <button type="button" onClick={() => nav({ name: 'tasks' })} title="Tasks" className="cx-orbit-node cursor-pointer" style={{ right: -2, top: 60 }}>
                    <IcCheckSquare size={13} />
                  </button>
                  <button type="button" onClick={() => nav({ name: backend ? 'connect' : 'matters' })} title={backend ? 'Connect' : 'Matters'} className="cx-orbit-node cursor-pointer" style={{ bottom: -2, left: 60 }}>
                    {backend ? <IcLink size={13} /> : <IcSeal size={13} />}
                  </button>
                  <button type="button" onClick={() => nav({ name: 'reports' })} title="Reports" className="cx-orbit-node cursor-pointer" style={{ left: -2, top: 60 }}>
                    <IcChart size={13} />
                  </button>
                </div>

                <div className="grid gap-3.5">
                  {([
                    { label: 'Documents & records', val: data.docs.length, color: 'var(--cx-accent)', go: () => nav({ name: 'documents' }) },
                    { label: 'Decisions in progress', val: data.approvals.length, color: 'var(--cx-gold)', go: () => nav({ name: 'approvals' }) },
                    { label: 'Active matters', val: data.openMatters.length, color: 'var(--cx-green)', go: () => nav({ name: 'matters' }) },
                    { label: 'Open tasks moving', val: data.openTasks.length, color: 'var(--cx-accent)', go: () => nav({ name: 'tasks' }) },
                  ]).map((row) => (
                    <button
                      key={row.label}
                      type="button"
                      onClick={row.go}
                      className="flex items-center gap-3 text-left cursor-pointer group"
                    >
                      <i className="w-[7px] h-[7px] rounded-[2px] shrink-0" style={{ background: row.color }} aria-hidden="true" />
                      <span className="text-[11.5px] text-ink-soft group-hover:text-ink transition-colors flex-1">{row.label}</span>
                      <b className="font-mono text-[12px] font-medium text-ink tabular-nums">{pad2(row.val)}</b>
                    </button>
                  ))}
                </div>
              </div>
            </article>
          )}

          {prefs.showQueue && (
            <article className="card p-6">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <p className="cx-kicker">Decision queue</p>
                  <h3 className="font-display font-bold text-[13.5px] text-ink mt-1.5">Where you make the difference</h3>
                </div>
                <button
                  type="button"
                  onClick={() => nav({ name: 'approvals' })}
                  className="text-[11px] font-medium hover:underline cursor-pointer whitespace-nowrap"
                  style={{ color: 'var(--cx-accent)' }}
                >
                  Open queue ↗
                </button>
              </div>

              {data.queue.length === 0 ? (
                <div className="py-10 text-center">
                  <div className="w-10 h-10 rounded-xl bg-surface-elevated border border-line grid place-items-center text-moss-600 mx-auto mb-3">
                    <IcCheck size={18} />
                  </div>
                  <p className="text-[13px] font-medium text-ink">Queue is completely clear</p>
                  <p className="text-[11.5px] text-ink-faint mt-1">New approvals, correspondence, and urgent actions surface here.</p>
                </div>
              ) : (
                <div>
                  {data.queue.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      data-record={item.title}
                      className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3.5 py-3.5 border-t border-line-soft group"
                    >
                      <button
                        type="button"
                        onClick={item.taskToggle ?? item.go}
                        title={item.taskToggle ? 'Complete task' : 'Open item'}
                        className="w-9 h-9 rounded-[12px] bg-surface-elevated border border-line-soft grid place-items-center cursor-pointer transition-colors hover:border-pine-600"
                        style={{ color: item.urgent ? 'var(--color-clay-600)' : 'var(--cx-accent)' }}
                      >
                        {item.urgent ? <IcAlert size={16} /> : item.icon}
                      </button>

                      <button type="button" data-open onClick={item.go} className="min-w-0 text-left cursor-pointer">
                        <strong className="block text-[12px] font-semibold text-ink group-hover:text-pine-600 transition-colors truncate">
                          {item.title}
                        </strong>
                        <small className="block text-[10.5px] text-ink-faint mt-0.5 truncate">
                          {item.meta}
                        </small>
                      </button>

                      <button
                        type="button"
                        onClick={item.go}
                        className={cx(
                          'font-mono text-[9.5px] px-2.5 py-1 rounded-[6px] whitespace-nowrap cursor-pointer',
                          item.urgent ? 'text-clay-600 bg-clay-100/60' : 'text-brass-600 bg-brass-100/50',
                        )}
                      >
                        {item.state}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </article>
          )}
        </section>
      )}

      {/* ── D. Bottom Row: Instruments Launchpad + Warm Paper Horizon Folio ── */}
      {(prefs.showInstruments || prefs.showHorizon) && (
        <section className={cx('grid gap-4', prefs.showInstruments && prefs.showHorizon ? 'grid-cols-1 xl:grid-cols-[1.35fr_0.85fr]' : 'grid-cols-1')}>
          {prefs.showInstruments && (
            <article className="card p-6">
              <div className="flex items-end justify-between gap-3 mb-4">
                <div>
                  <p className="cx-kicker">Your instruments</p>
                  <h3 className="font-display font-bold text-[13.5px] text-ink mt-1.5">Go straight to the work.</h3>
                </div>
                <span className="cx-kicker hidden sm:inline">Personal quick access</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                {instruments.map((tool) => (
                  <button key={tool.label} type="button" onClick={tool.go} className="cx-tool-tile">
                    <span
                      className="w-[32px] h-[32px] rounded-[10px] bg-surface-elevated grid place-items-center mb-3"
                      style={{ color: 'var(--cx-accent)' }}
                    >
                      {tool.icon}
                    </span>
                    <b className="text-[11.5px] font-semibold text-ink leading-tight">{tool.label}</b>
                    <small className="text-[9.5px] text-ink-faint mt-1 leading-tight">{tool.sub}</small>
                  </button>
                ))}
              </div>

              {/* Quiet recent documents strip directly underneath */}
              {data.recentDocs.length > 0 && (
                <div className="mt-5 pt-4 border-t border-line-soft flex flex-wrap items-center gap-x-5 gap-y-2">
                  <span className="cx-kicker shrink-0">Recent files</span>
                  {data.recentDocs.slice(0, 3).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      data-record={d.title}
                      data-ref={d.fileNumber}
                      data-open
                      onClick={() => nav({ name: 'documents', id: d.id })}
                      className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-soft hover:text-ink transition-colors cursor-pointer min-w-0 max-w-[220px]"
                    >
                      <span className="truncate">{d.title}</span>
                      <IcChevR size={12} className="shrink-0 opacity-60" />
                    </button>
                  ))}
                </div>
              )}
            </article>
          )}

          {prefs.showHorizon && (
            <article className="cx-paper-card p-6">
              <p className="font-mono text-[9.5px] tracking-[0.15em] uppercase opacity-60">The next few hours</p>
              <h3 className="font-editorial font-medium text-[26px] leading-tight mt-1.5 mb-5 tracking-[-0.03em]">
                On your horizon.
              </h3>

              {data.horizon.length === 0 ? (
                <p className="text-[12px] opacity-65 py-4 border-t border-[#170f42]/15">
                  Your horizon is clear. Upcoming meetings and deadlines will appear on this desk folio.
                </p>
              ) : (
                <div className="relative z-10">
                  {data.horizon.map((ev, i) => (
                    <button
                      key={i}
                      type="button"
                      data-record={ev.title}
                      data-open
                      onClick={ev.go}
                      className="w-full grid grid-cols-[54px_1fr] gap-3 py-3 border-t border-[#170f42]/14 text-left cursor-pointer hover:opacity-75 transition-opacity"
                    >
                      <time className="font-mono text-[9.5px] tracking-[0.06em] opacity-65 pt-0.5 tabular-nums">{ev.time}</time>
                      <div className="min-w-0">
                        <b className="block text-[11.5px] font-semibold truncate">{ev.title}</b>
                        <small className="block text-[10px] opacity-65 mt-0.5 truncate">{ev.sub}</small>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </article>
          )}
        </section>
      )}

      {/* ── Personalise Modal ── */}
      <Modal
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        title="Customize command centre"
        subtitle="Select which modules appear on your workspace canvas"
        w="max-w-md"
        footer={<button className="btn-primary" onClick={() => setPrefsOpen(false)}>Done</button>}
      >
        <div className="divide-y divide-line-soft">
          {([
            ['showPulse', 'Office pulse', 'Live count of approvals, tasks, meetings, and correspondence'],
            ['showConstellation', 'Connected office orbit', 'Interactive workstream constellation and live counters'],
            ['showQueue', 'Decision queue', 'Prioritized items requiring review or action'],
            ['showInstruments', 'Your instruments', 'Quick launchpad to core office engines and recent files'],
            ['showHorizon', 'On your horizon', 'Warm-paper itinerary card of upcoming commitments'],
          ] as [keyof DashPrefs, string, string][]).map(([key, title, desc]) => (
            <div key={key} className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-[13px] font-semibold text-ink">{title}</p>
                <p className="text-[11.5px] text-ink-faint">{desc}</p>
              </div>
              <Toggle checked={prefs[key]} onChange={(v) => savePrefs({ [key]: v })} />
            </div>
          ))}
        </div>
      </Modal>

      <QAHost open={qa} onClose={() => setQa(null)} />
    </div>
  );
}
