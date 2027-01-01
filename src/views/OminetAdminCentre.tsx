import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { Tabs, Field, Modal, Toggle, Avatar } from '../components/ui';
import { GeometricField } from '../components/GeometricField';
import {
  IcPlus, IcSearch, IcShield, IcChart, IcCheck, IcLock, IcX, IcCopy, IcEdit, IcEye, IcHybrid,
} from '../components/icons';
import { cx, relTime } from '../lib/utils';
import {
  OFFICE_SCHEMAS, OFFICE_WORK_MODES, setActiveOfficeSchema, type OrgPosture, type WorkMode,
} from '../lib/office-schemas';
import { loadReportSchemas, saveReportSchema } from '../lib/report-schemas';
import { loadFinanceSchemas, saveFinanceSchema } from '../lib/finance-schemas';
import { loadAccessTokens, revokeAccessToken, ACCESS_TOKEN_EVENT, tokenStatus } from '../lib/access-control';
import { loadChatState } from '../lib/chat-service';
import { lockoutAfterFailures, type LoginAttemptState } from '../lib/security';
import {
  OMINET_EVENT,
  PLAN_CATALOG,
  PRIMARY_OWNER_EMAILS,
  READINESS_QUEUE,
  canAccessOminetAdmin,
  isPrimaryOwnerEmail,
  normalizeEmail,
  loadOminetState,
  loadOminetStateEncrypted,
  saveOminetStateEncrypted,
  hasCustomOminetLock,
  setOminetLockSecret,
  verifyOminetLockSecret,
  addPlatformAudit,
  type OminetPlatformState,
  type OminetVaultMeta,
  type OperatorRole,
  type PlanTier,
  type PlatformAuditItem,
  type PlatformTenant,
  type TenantStatus,
} from '../lib/ominet-platform';

import {
  PlansManagerPanel,
  PaymentsPanel,
  FeaturesPanel,
  BlogCmsPanel,
} from '../components/OminetPlatformPanels';

import {
  InvoicesPanel,
  SupportBroadcastsPanel,
  DevelopersPanel,
  SystemConfigPanel,
} from '../components/OminetOwnerExtraPanels';

import { STUDIO_ASSETS } from '../lib/studio-assets';

type OfficeSchema = (typeof OFFICE_SCHEMAS)[number];
type CentreTab =
  | 'overview'
  | 'tenants'
  | 'plans'
  | 'payments'
  | 'invoices'
  | 'features'
  | 'blog'
  | 'schemas'
  | 'operators'
  | 'support'
  | 'developers'
  | 'security'
  | 'system'
  | 'readiness';
const HERO_IMG = STUDIO_ASSETS.quantumHorizon;

export function OminetAdminCentre() {
  const { me, toast, nav } = useStore();
  const [tab, setTab] = useState<CentreTab>('overview');
  const [state, setState] = useState<OminetPlatformState>(() => loadOminetState());
  const [vault, setVault] = useState<OminetVaultMeta>({ encrypted: false, algorithm: 'AES-GCM-256', mode: 'fallback' });
  const [vaultReady, setVaultReady] = useState(false);
  const [locked, setLocked] = useState(false);
  const [tick, setTick] = useState(0);

  // Tenant filters
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [planFilter, setPlanFilter] = useState<string>('');
  const [postureFilter, setPostureFilter] = useState<string>('');

  // Modals & details
  const [newTenantOpen, setNewTenantOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<PlatformTenant | null>(null);
  const [newOpOpen, setNewOpOpen] = useState(false);
  const [passphraseOpen, setPassphraseOpen] = useState(false);
  const [selectedBlueprint, setSelectedBlueprint] = useState<OfficeSchema | null>(null);
  const [selectedAudit, setSelectedAudit] = useState<PlatformAuditItem | null>(null);
  const [selectedReadiness, setSelectedReadiness] = useState<(typeof READINESS_QUEUE)[number] | null>(null);
  const [showAllTokens, setShowAllTokens] = useState(false);

  // Decrypt vault on mount (mirrors src/lib/vault.ts AES-GCM 256-bit IndexedDB pattern)
  useEffect(() => {
    let alive = true;
    void loadOminetStateEncrypted().then(({ state: s, vault: v }) => {
      if (!alive) return;
      setState(s);
      setVault(v);
      setVaultReady(true);
    });
    const syncTok = () => setTick((n) => n + 1);
    const syncOminet = () => setTick((n) => n + 1);
    window.addEventListener(ACCESS_TOKEN_EVENT, syncTok);
    window.addEventListener(OMINET_EVENT, syncOminet);
    return () => {
      alive = false;
      window.removeEventListener(ACCESS_TOKEN_EVENT, syncTok);
      window.removeEventListener(OMINET_EVENT, syncOminet);
    };
  }, []);

  const commit = (next: OminetPlatformState, msg?: string) => {
    setState(next);
    void saveOminetStateEncrypted(next).then((meta) => setVault(meta));
    if (msg) toast(msg, 'success');
  };

  const commitWithAudit = (next: OminetPlatformState, action: string, target: string, msg?: string) => {
    commit(addPlatformAudit(next, me?.name ?? 'Ominet Admin', action, target), msg);
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied`);
    } catch {
      toast(`Could not copy ${label.toLowerCase()}`, 'error');
    }
  };

  const reportSchemas = useMemo(() => loadReportSchemas(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const finSchemas = useMemo(() => loadFinanceSchemas(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = useMemo(() => loadAccessTokens(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const chatState = useMemo(() => loadChatState(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeTokens = tokens.filter((t) => tokenStatus(t) === 'active').length;
  const totalSeatsUsed = state.tenants.reduce((s, t) => s + t.seatsUsed, 0);
  const totalSeatLimit = state.tenants.reduce((s, t) => s + t.seatLimit, 0);
  const activeTenants = state.tenants.filter((t) => t.status === 'Active').length;
  const totalStorage = state.tenants.reduce((s, t) => s + t.storageGb, 0);

  const hasFilters = Boolean(q.trim() || statusFilter || planFilter || postureFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPlanFilter('');
    setPostureFilter('');
  };

  const jumpToTenants = (opts?: { plan?: string; posture?: string; status?: string }) => {
    setPlanFilter(opts?.plan ?? '');
    setPostureFilter(opts?.posture ?? '');
    setStatusFilter(opts?.status ?? '');
    setTab('tenants');
  };

  const filteredTenants = state.tenants.filter((t) => {
    if (statusFilter && t.status !== statusFilter) return false;
    if (planFilter && t.plan !== planFilter) return false;
    if (postureFilter && t.posture !== postureFilter) return false;
    if (!q.trim()) return true;
    const qq = q.toLowerCase();
    return [t.name, t.code, t.posture, t.plan, t.adminEmail, t.workMode].some((v) => v.toLowerCase().includes(qq));
  });

  const planMix = useMemo(
    () => PLAN_CATALOG.map((p) => ({
      tier: p.tier,
      count: state.tenants.filter((t) => t.plan === p.tier).length,
      seats: state.tenants.filter((t) => t.plan === p.tier).reduce((s, t) => s + t.seatsUsed, 0),
    })),
    [state.tenants],
  );

  const postureMix = useMemo(() => {
    const map = new Map<string, number>();
    state.tenants.forEach((t) => map.set(t.posture, (map.get(t.posture) ?? 0) + 1));
    return Array.from(map.entries()).map(([posture, count]) => ({ posture, count })).sort((a, b) => b.count - a.count);
  }, [state.tenants]);

  if (!canAccessOminetAdmin(me?.email, state)) {
    return (
      <div className="max-w-xl mx-auto py-16 px-5 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-clay-100 text-clay-700 grid place-items-center mx-auto">
          <IcShield size={22} />
        </div>
        <h1 className="font-editorial font-medium text-[28px] text-ink">Owner Admin access restricted</h1>
        <p className="text-[13.5px] text-ink-soft leading-relaxed">
          Your current email (<strong className="text-ink">{me?.email || 'signed out'}</strong>) is not on the Owner Admin Centre allowlist.
          Only the primary platform owners ({PRIMARY_OWNER_EMAILS.join(' and ')}) and administrators explicitly added inside Authorised Access may open this console.
        </p>
        <button type="button" className="btn-primary" onClick={() => nav({ name: 'dashboard' })}>
          Return to workspace
        </button>
      </div>
    );
  }

  if (locked) {
    return (
      <OminetVaultLockGate
        fallbackHash={me?.pwdHash}
        vault={vault}
        onUnlock={() => setLocked(false)}
        onBack={() => nav({ name: 'dashboard' })}
      />
    );
  }

  const visibleTokens = showAllTokens ? tokens : tokens.slice(0, 8);

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Architectural Hero Header with AES-GCM encryption readout */}
      <section className="relative overflow-hidden rounded-[22px] border border-line bg-[#140e38] text-white p-6 sm:p-8">
        <img
          src={HERO_IMG}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#120d36]/94 via-[#120d36]/78 to-[#120d36]/62"
        />
        <GeometricField variant="hero" />

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-mono tracking-[0.14em] uppercase">
              <span className="text-[#05e1f7]">Ominet Digital · Platform Operations</span>
              <span className="text-white/35">·</span>
              <span className="inline-flex items-center gap-1.5 text-white/85">
                <IcShield size={12} className="text-[#05e1f7]" />
                {!vaultReady
                  ? 'Opening encrypted vault…'
                  : vault.encrypted
                    ? `AES-GCM 256-bit vault${vault.lastSealedAt ? ` · sealed ${relTime(vault.lastSealedAt)}` : ''}`
                    : 'Local storage fallback'}
              </span>
            </div>
            <h1 className="font-editorial font-medium text-[clamp(28px,3.2vw,40px)] leading-[1.06] tracking-[-0.03em]">
              Ominet Admin Centre
            </h1>
            <p className="text-[13.5px] text-white/80 leading-relaxed max-w-xl">
              Central encrypted console for provisioning client organisations, managing global office/report/finance schemas, enforcing access security, and coordinating platform staff.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => nav({ name: 'blog' })}
              className="h-10 px-3.5 rounded-[11px] border border-white/25 bg-white/10 hover:bg-white/18 text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <IcEye size={14} /> View blog
            </button>
            <button
              type="button"
              onClick={() => setLocked(true)}
              className="h-10 px-3.5 rounded-[11px] border border-white/25 bg-white/10 hover:bg-white/18 text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <IcLock size={14} /> Lock console
            </button>
            <button
              type="button"
              onClick={() => nav({ name: 'reports' })}
              className="h-10 px-3.5 rounded-[11px] border border-white/25 bg-white/10 hover:bg-white/18 text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <IcChart size={14} /> Charts &amp; reports
            </button>
            <button
              type="button"
              onClick={() => setNewTenantOpen(true)}
              className="h-10 px-4 rounded-[11px] bg-[#05e1f7] hover:bg-[#3ee9fa] text-[#0c0a24] text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <IcPlus size={14} /> Provision organisation
            </button>
          </div>
        </div>
      </section>

      <Tabs
        active={tab}
        onChange={(id) => setTab(id as CentreTab)}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'tenants', label: 'Organisations', count: state.tenants.length },
          { id: 'operators', label: 'Authorised access', count: state.operators.filter((o) => o.active).length },
          { id: 'plans', label: 'Plans & trials', count: state.plans.length },
          { id: 'payments', label: 'Payments' },
          { id: 'invoices', label: 'Invoices', count: state.invoices.length },
          { id: 'features', label: 'Features', count: state.features.length },
          { id: 'blog', label: 'Blog & updates', count: state.blog.length },
          { id: 'schemas', label: 'Global schemas', count: OFFICE_SCHEMAS.length + reportSchemas.length + finSchemas.length },
          { id: 'support', label: 'Support & notices', count: state.supportTickets.filter((t) => t.status !== 'Resolved').length },
          { id: 'developers', label: 'API & webhooks' },
          { id: 'security', label: 'Security & tokens', count: activeTokens },
          { id: 'system', label: 'Settings & backups' },
          { id: 'readiness', label: 'Readiness queue' },
        ]}
      />

      {/* 1. Overview */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Client organisations', value: state.tenants.length, note: `${activeTenants} active · manage`, onClick: () => jumpToTenants() },
              { label: 'Staff seats utilised', value: `${totalSeatsUsed} / ${totalSeatLimit}`, note: `${Math.round((totalSeatsUsed / Math.max(1, totalSeatLimit)) * 100)}% capacity · edit seats`, onClick: () => jumpToTenants() },
              { label: 'Active chat & Connect', value: chatState.channels.length, note: `${chatState.channels.filter((c) => c.kind === 'connect').length} partner rooms · open`, onClick: () => nav({ name: 'chat' }) },
              { label: 'Vault storage', value: `${totalStorage.toFixed(1)} GB`, note: `${activeTokens} active tokens · inspect`, onClick: () => setTab('security') },
            ].map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={k.onClick}
                className="card p-4 text-left hover:border-pine-600/50 transition-colors cursor-pointer group"
              >
                <p className="text-[11px] font-medium text-ink-faint group-hover:text-ink-soft transition-colors">{k.label}</p>
                <p className="font-display font-bold text-[24px] text-ink tabular-nums mt-1">{k.value}</p>
                <p className="text-[11px] text-pine-600 mt-0.5">{k.note}</p>
              </button>
            ))}
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            {/* Clickable subscription mix bars */}
            <div className="card p-5 space-y-3">
              <div className="pb-2.5 border-b border-line-soft flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-[14.5px] text-ink">Organisations by plan tier</h3>
                  <p className="text-[11.5px] text-ink-faint">Click any tier to filter organisations</p>
                </div>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setTab('plans')}>Plans</button>
              </div>
              <div className="space-y-2.5">
                {planMix.map((p) => (
                  <button
                    key={p.tier}
                    type="button"
                    onClick={() => jumpToTenants({ plan: p.tier })}
                    className="w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-[9px] hover:bg-surface-elevated/70 transition-colors cursor-pointer"
                  >
                    <div className="flex justify-between text-[12px]">
                      <span className="font-medium text-ink">{p.tier}</span>
                      <span className="font-mono text-ink-soft tabular-nums">{p.count} org{p.count === 1 ? '' : 's'} · {p.seats} seats</span>
                    </div>
                    <div className="h-2 rounded-full bg-line-soft overflow-hidden">
                      <div
                        className="h-full rounded-full bg-pine-600 transition-all duration-500"
                        style={{ width: `${Math.max(p.count ? 8 : 0, (p.count / Math.max(1, state.tenants.length)) * 100)}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Clickable posture mix bars */}
            <div className="card p-5 space-y-3">
              <div className="pb-2.5 border-b border-line-soft flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-[14.5px] text-ink">Ecosystem office postures</h3>
                  <p className="text-[11.5px] text-ink-faint">Click any sector posture to view its tenants</p>
                </div>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setTab('schemas')}>Schemas</button>
              </div>
              <div className="space-y-2.5">
                {postureMix.map((pm) => (
                  <button
                    key={pm.posture}
                    type="button"
                    onClick={() => jumpToTenants({ posture: pm.posture })}
                    className="w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-[9px] hover:bg-surface-elevated/70 transition-colors cursor-pointer"
                  >
                    <div className="flex justify-between text-[12px]">
                      <span className="capitalize font-medium text-ink">{pm.posture.replace(/_/g, ' ')}</span>
                      <span className="font-mono text-ink-soft tabular-nums">{pm.count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-line-soft overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brass-500 transition-all duration-500"
                        style={{ width: `${Math.max(10, (pm.count / Math.max(1, state.tenants.length)) * 100)}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Clickable Recent Platform Audit */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line-soft flex items-center justify-between">
              <h3 className="font-display font-bold text-[14.5px] text-ink">Recent platform activity</h3>
              <span className="font-mono text-[10.5px] text-ink-faint">{state.audit.length} encrypted entries</span>
            </div>
            <ul className="divide-y divide-line-soft">
              {state.audit.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedAudit(a)}
                    className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-left hover:bg-surface-elevated/60 transition-colors cursor-pointer"
                  >
                    <span className="text-ink-soft">
                      <strong className="text-ink">{a.actor}</strong> {a.action} · <span className="text-ink">{a.target}</span>
                    </span>
                    <span className="font-mono text-[11px] text-ink-faint">{relTime(a.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 2. Organisations (Tenants) */}
      {tab === 'tenants' && (
        <div className="space-y-3">
          <div className="card p-3 flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 h-[36px] rounded-[9px] border border-line bg-surface-elevated/50">
              <IcSearch size={14} className="text-ink-faint shrink-0" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search organisations, codes, postures, admin emails…"
                className="bg-transparent border-0 outline-none text-[12.5px] text-ink w-full placeholder:text-ink-faint"
              />
            </div>
            <select className="input !w-auto !py-1.5 text-[12.5px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              <option value="Active">Active</option>
              <option value="Trial">Trial</option>
              <option value="Suspended">Suspended</option>
            </select>
            <select className="input !w-auto !py-1.5 text-[12.5px]" value={planFilter} onChange={(e) => setPlanFilter(e.target.value)}>
              <option value="">All plans</option>
              {PLAN_CATALOG.map((p) => <option key={p.tier} value={p.tier}>{p.tier}</option>)}
            </select>
            {postureFilter && (
              <button
                type="button"
                onClick={() => setPostureFilter('')}
                className="btn-ghost btn-sm !h-[34px] capitalize"
              >
                {postureFilter.replace(/_/g, ' ')} <IcX size={12} />
              </button>
            )}
            {hasFilters && (
              <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr>
                  <th className="th">Organisation</th>
                  <th className="th">Posture &amp; mode</th>
                  <th className="th">Plan</th>
                  <th className="th">Seats</th>
                  <th className="th">Storage</th>
                  <th className="th">Status</th>
                  <th className="th">Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="td text-center py-8 text-[13px] text-ink-faint">
                      No organisations match those filters.{' '}
                      <button type="button" className="text-pine-600 font-semibold hover:underline cursor-pointer" onClick={clearFilters}>Reset filters</button>
                    </td>
                  </tr>
                ) : filteredTenants.map((t) => (
                  <tr key={t.id} className="tr-hover">
                    <td className="td">
                      <p className="font-semibold text-[13px] text-ink">{t.name}</p>
                      <button
                        type="button"
                        onClick={() => void copyText(t.adminEmail, 'Admin email')}
                        className="text-[11px] font-mono text-ink-faint hover:text-pine-600 inline-flex items-center gap-1 cursor-pointer mt-0.5"
                        title="Copy admin email"
                      >
                        {t.code} · {t.adminEmail} <IcCopy size={10} />
                      </button>
                    </td>
                    <td className="td text-[12px] text-ink-soft capitalize whitespace-nowrap">
                      {t.posture.replace(/_/g, ' ')} · {t.workMode}
                    </td>
                    <td className="td">
                      <select
                        className="input !py-1 !px-2 text-[12px] !w-auto"
                        value={t.plan}
                        onChange={(e) => {
                          const plan = e.target.value as PlanTier;
                          const next = addPlatformAudit(
                            { ...state, tenants: state.tenants.map((x) => (x.id === t.id ? { ...x, plan } : x)) },
                            me?.name ?? 'Ominet Admin',
                            `Changed plan to ${plan}`,
                            t.name,
                          );
                          commit(next, `${t.name} moved to ${plan}`);
                        }}
                      >
                        {PLAN_CATALOG.map((p) => <option key={p.tier} value={p.tier}>{p.tier}</option>)}
                      </select>
                    </td>
                    <td className="td font-mono text-[12px] tabular-nums whitespace-nowrap">{t.seatsUsed} / {t.seatLimit}</td>
                    <td className="td font-mono text-[12px] tabular-nums whitespace-nowrap">{t.storageGb.toFixed(1)} GB</td>
                    <td className={cx('td text-[12px] font-medium whitespace-nowrap', t.status === 'Active' ? 'text-pine-600' : t.status === 'Trial' ? 'text-brass-600' : 'text-clay-600')}>
                      {t.status}
                    </td>
                    <td className="td whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => setEditingTenant(t)}
                        >
                          <IcEdit size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className={cx('btn-ghost btn-sm', t.status !== 'Suspended' && '!text-clay-600')}
                          onClick={() => {
                            const nextStatus: TenantStatus = t.status === 'Suspended' ? 'Active' : 'Suspended';
                            const next = addPlatformAudit(
                              { ...state, tenants: state.tenants.map((x) => (x.id === t.id ? { ...x, status: nextStatus } : x)) },
                              me?.name ?? 'Ominet Admin',
                              nextStatus === 'Suspended' ? 'Suspended organisation' : 'Reactivated organisation',
                              t.name,
                            );
                            commit(next, `${t.name} ${nextStatus.toLowerCase()}`);
                          }}
                        >
                          {t.status === 'Suspended' ? 'Reactivate' : 'Suspend'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Global Schemas Registry */}
      {tab === 'schemas' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <div className="pb-2 border-b border-line-soft">
              <h3 className="font-display font-bold text-[15px] text-ink">Office blueprint schemas ({OFFICE_SCHEMAS.length})</h3>
              <p className="text-[12px] text-ink-faint">Click any blueprint to inspect its structure or preview it directly in the workspace.</p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {OFFICE_SCHEMAS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedBlueprint(s)}
                  className="p-3.5 rounded-[11px] border border-line bg-surface-elevated/30 hover:border-pine-600/60 hover:bg-surface-elevated/70 transition-colors text-left cursor-pointer"
                >
                  <p className="text-[10.5px] font-mono text-ink-faint uppercase">{s.posture.replace(/_/g, ' ')} · {s.workMode}</p>
                  <p className="text-[13px] font-semibold text-ink mt-0.5">{s.label}</p>
                  <p className="text-[11.5px] text-ink-soft mt-1 line-clamp-2">{s.tagline}</p>
                  <p className="text-[11px] text-pine-600 mt-2 inline-flex items-center gap-1"><IcEye size={12} /> Inspect blueprint</p>
                </button>
              ))}
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="card p-5 space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-line-soft">
                <h3 className="font-display font-bold text-[14.5px] text-ink">Report schemas ({reportSchemas.length})</h3>
                <button type="button" className="btn-ghost btn-sm" onClick={() => nav({ name: 'reports' })}>Open studio</button>
              </div>
              {reportSchemas.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-line-soft last:border-0">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-ink truncate">{s.name}</p>
                    <p className="text-[10.5px] font-mono text-ink-faint">{s.code} · {s.category} · {s.defaultCadence}</p>
                  </div>
                  <Toggle
                    checked={s.enabled !== false}
                    onChange={(v) => { saveReportSchema({ ...s, enabled: v }); setTick((n) => n + 1); toast(`${s.name} ${v ? 'enabled' : 'disabled'} globally`); }}
                  />
                </div>
              ))}
            </div>

            <div className="card p-5 space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-line-soft">
                <h3 className="font-display font-bold text-[14.5px] text-ink">Finance record schemas ({finSchemas.length})</h3>
                <button type="button" className="btn-ghost btn-sm" onClick={() => nav({ name: 'finance' })}>Open ledger</button>
              </div>
              {finSchemas.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-line-soft last:border-0">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-ink truncate">{s.name}</p>
                    <p className="text-[10.5px] font-mono text-ink-faint">{s.code} · {s.direction} · {s.postures.join(', ')}</p>
                  </div>
                  <Toggle
                    checked={s.enabled !== false}
                    onChange={(v) => { saveFinanceSchema({ ...s, enabled: v }); setTick((n) => n + 1); toast(`${s.name} ${v ? 'enabled' : 'disabled'} globally`); }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Authorised Access & Primary Owners */}
      {tab === 'operators' && (
        <div className="space-y-4">
          <div className="card p-4 border-pine-600/35 bg-pine-50/35 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 max-w-2xl">
              <p className="text-[12.5px] font-semibold text-ink">Strict Owner Admin Centre Allowlist</p>
              <p className="text-[12px] text-ink-soft leading-relaxed">
                Only emails listed as <strong>Active</strong> here may see or open the Owner Admin Centre.
                Primary owners (<span className="font-mono text-[11.5px]">{PRIMARY_OWNER_EMAILS.join(', ')}</span>) are permanently locked and cannot be suspended or removed. Add any additional administrator here before granting them access.
              </p>
            </div>
            <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => setNewOpOpen(true)}>
              <IcPlus size={13} /> Authorise email
            </button>
          </div>
          <div className="card divide-y divide-line-soft overflow-hidden">
            {state.operators.map((op) => {
              const primary = op.isPrimaryOwner || isPrimaryOwnerEmail(op.email);
              return (
                <div key={op.id} className={cx('p-4 flex flex-wrap items-center gap-3', !op.active && 'opacity-65')}>
                  <Avatar name={op.name} color={primary ? '#170f42' : '#0b8c78'} size={34} />
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[13.5px] font-semibold text-ink">
                      {op.name}{' '}
                      <span className="font-normal text-ink-faint">· {primary ? 'Primary Owner (Immutable)' : op.role}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-faint">
                      <button
                        type="button"
                        onClick={() => void copyText(op.email, 'Admin email')}
                        className="hover:text-pine-600 inline-flex items-center gap-1 cursor-pointer font-mono"
                      >
                        {op.email} <IcCopy size={10} />
                      </button>
                      <span>· Charts: {op.canViewCharts ? 'Yes' : 'No'}</span>
                      <span>· Tenants: {op.canManageTenants ? 'Yes' : 'No'}</span>
                      <span>· Tokens: {op.canManageTokens ? 'Yes' : 'No'}</span>
                    </div>
                  </div>
                  <span className={cx('text-[12px] font-medium', op.active ? 'text-pine-600' : 'text-clay-600')}>
                    {primary ? 'Protected' : op.active ? 'Active' : 'Revoked'}
                  </span>
                  {!primary && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => {
                          const next = addPlatformAudit(
                            { ...state, operators: state.operators.map((x) => (x.id === op.id ? { ...x, canViewCharts: !x.canViewCharts } : x)) },
                            me?.email ?? 'Ominet Owner',
                            `${op.canViewCharts ? 'Revoked' : 'Granted'} chart analytics access`,
                            op.email,
                          );
                          commit(next, `Chart access updated for ${op.name}`);
                        }}
                      >
                        {op.canViewCharts ? 'Revoke charts' : 'Grant charts'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => {
                          const next = addPlatformAudit(
                            { ...state, operators: state.operators.map((x) => (x.id === op.id ? { ...x, canManageTenants: !x.canManageTenants } : x)) },
                            me?.email ?? 'Ominet Owner',
                            `${op.canManageTenants ? 'Revoked' : 'Granted'} tenant management`,
                            op.email,
                          );
                          commit(next, `Tenant access updated for ${op.name}`);
                        }}
                      >
                        {op.canManageTenants ? 'Revoke tenants' : 'Grant tenants'}
                      </button>
                      <button
                        type="button"
                        className={cx('btn-ghost btn-sm', op.active && '!text-clay-600')}
                        onClick={() => {
                          const next = addPlatformAudit(
                            { ...state, operators: state.operators.map((x) => (x.id === op.id ? { ...x, active: !x.active } : x)) },
                            me?.email ?? 'Ominet Owner',
                            op.active ? 'Suspended admin access' : 'Restored admin access',
                            op.email,
                          );
                          commit(next, `${op.email} ${op.active ? 'suspended' : 'restored'}`);
                        }}
                      >
                        {op.active ? 'Suspend' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm !text-clay-600"
                        onClick={() => {
                          const next = addPlatformAudit(
                            { ...state, operators: state.operators.filter((x) => x.id !== op.id) },
                            me?.email ?? 'Ominet Owner',
                            'Removed admin from allowlist',
                            op.email,
                          );
                          commit(next, `${op.email} removed from Owner Admin allowlist`);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. Ecosystem Security & Tokens */}
      {tab === 'security' && (
        <div className="grid lg:grid-cols-2 gap-4 items-start">
          <div className="card p-5 space-y-4">
            <div className="pb-2 border-b border-line-soft flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
                  <IcShield size={16} className="text-pine-600" /> Ecosystem security policies
                </h3>
                <p className="text-[12px] text-ink-faint mt-0.5">Persisted inside the AES-GCM 256-bit encrypted platform vault.</p>
              </div>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setPassphraseOpen(true)}>
                <IcLock size={13} /> Console passphrase
              </button>
            </div>
            {([
              ['enforceAutoChatEviction', 'Auto-evict offboarded staff from Chat & Connect', 'Immediately strips removed staff from all rooms and revokes active tokens.'],
              ['requireAccessTokensForFinance', 'Require role or token for Finance & sensitive pages', 'Prevents unauthorised access to Finance, Assets, Executive Desk, and Audit.'],
              ['requireMfaForAdmins', 'Require MFA for organisation admins', 'Enforces second-factor verification on privileged accounts.'],
              ['allowCrossOrgConnect', 'Enable CORTEXA Connect partner workspaces', 'Allows scoped cross-organisation messaging and document sharing.'],
            ] as const).map(([key, title, sub]) => (
              <div key={key} className="flex items-start justify-between gap-3 py-1">
                <div>
                  <p className="text-[13px] font-medium text-ink">{title}</p>
                  <p className="text-[11.5px] text-ink-faint">{sub}</p>
                </div>
                <Toggle
                  checked={state.policies[key]}
                  onChange={(val) => {
                    const next = addPlatformAudit(
                      { ...state, policies: { ...state.policies, [key]: val } },
                      me?.name ?? 'Ominet Admin',
                      `${val ? 'Enabled' : 'Disabled'} ${title}`,
                      'Global policy',
                    );
                    commit(next, 'Security policy sealed to encrypted vault');
                  }}
                />
              </div>
            ))}
          </div>

          <div className="card p-5 space-y-3">
            <div className="pb-2 border-b border-line-soft flex items-center justify-between">
              <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
                <IcLock size={15} className="text-brass-600" /> Active access tokens ({activeTokens})
              </h3>
              <button type="button" className="btn-ghost btn-sm" onClick={() => nav({ name: 'admin' })}>Org tokens</button>
            </div>
            {tokens.length === 0 ? (
              <p className="text-[12.5px] text-ink-faint py-4">No tokens issued yet.</p>
            ) : (
              <>
                <ul className="divide-y divide-line-soft">
                  {visibleTokens.map((tok) => {
                    const st = tokenStatus(tok);
                    return (
                      <li key={tok.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-medium text-ink truncate">
                            {tok.targetUserName || 'Any staff'} ·{' '}
                            <button
                              type="button"
                              onClick={() => void copyText(tok.code, 'Access token')}
                              className="font-mono text-[11px] hover:text-pine-600 cursor-pointer"
                            >
                              {tok.code}
                            </button>
                          </p>
                          <p className="text-[11px] text-ink-faint">{tok.scopes.join(', ')} · {st}</p>
                        </div>
                        {st === 'active' && (
                          <button
                            type="button"
                            className="btn-ghost btn-sm !text-clay-600"
                            onClick={() => { revokeAccessToken(tok.id, me?.name ?? 'Ominet Admin'); setTick((n) => n + 1); toast('Token revoked'); }}
                          >
                            Revoke
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {tokens.length > 8 && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm w-full"
                    onClick={() => setShowAllTokens((v) => !v)}
                  >
                    {showAllTokens ? 'Show fewer tokens' : `View all ${tokens.length} tokens`}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 6. Plans & Free Trials Manager */}
      {tab === 'plans' && (
        <PlansManagerPanel
          state={state}
          onCommit={commitWithAudit}
          onViewTenantsForPlan={(tier) => jumpToTenants({ plan: tier })}
        />
      )}

      {/* 7. Payment Gateways, Billing & Promo Codes */}
      {tab === 'payments' && (
        <PaymentsPanel state={state} onCommit={commitWithAudit} />
      )}

      {/* 8. Global Feature Flags */}
      {tab === 'features' && (
        <FeaturesPanel state={state} onCommit={commitWithAudit} />
      )}

      {/* 9. Blog & Platform Updates CMS */}
      {tab === 'blog' && (
        <BlogCmsPanel
          state={state}
          actorName={me?.name ?? 'Ominet Digital Team'}
          onCommit={commitWithAudit}
        />
      )}

      {/* 10. Subscriptions & Invoices */}
      {tab === 'invoices' && (
        <InvoicesPanel state={state} onCommit={commitWithAudit} />
      )}

      {/* 11. Support Desk & Platform Broadcasts */}
      {tab === 'support' && (
        <SupportBroadcastsPanel
          state={state}
          actorEmail={me?.email ?? 'ominet2031@gmail.com'}
          onCommit={commitWithAudit}
        />
      )}

      {/* 12. Developer API Keys & Webhooks */}
      {tab === 'developers' && (
        <DevelopersPanel
          state={state}
          actorEmail={me?.email ?? 'ominet2031@gmail.com'}
          onCommit={commitWithAudit}
          onCopy={(v, l) => void copyText(v, l)}
        />
      )}

      {/* 13. System Settings, Domains, SEO & Backups */}
      {tab === 'system' && (
        <SystemConfigPanel state={state} onCommit={commitWithAudit} />
      )}

      {/* 7. Honest Engineering Readiness Queue */}
      {tab === 'readiness' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {READINESS_QUEUE.map((r) => (
            <button
              key={r.item}
              type="button"
              onClick={() => setSelectedReadiness(r)}
              className="w-full p-4 flex flex-wrap items-start justify-between gap-3 text-left hover:bg-surface-elevated/60 transition-colors cursor-pointer"
            >
              <div className="min-w-[220px] flex-1">
                <p className="text-[13.5px] font-semibold text-ink">{r.item} <span className="font-normal text-ink-faint">· {r.area}</span></p>
                <p className="text-[12px] text-ink-soft mt-0.5">{r.note}</p>
              </div>
              <span className={cx(
                'text-[12px] font-medium shrink-0 inline-flex items-center gap-1',
                r.status === 'Ready' ? 'text-pine-600' : r.status === 'Verification' ? 'text-brass-600' : 'text-ink-faint',
              )}>
                {r.status === 'Ready' && <IcCheck size={13} />}
                {r.status}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Modals */}
      {newTenantOpen && (
        <ProvisionTenantModal
          onClose={() => setNewTenantOpen(false)}
          onCreate={(t) => {
            const next = addPlatformAudit(
              { ...state, tenants: [t, ...state.tenants] },
              me?.name ?? 'Ominet Admin',
              `Provisioned organisation (${t.plan})`,
              t.name,
            );
            commit(next, `${t.name} provisioned & sealed`);
            setNewTenantOpen(false);
          }}
        />
      )}

      {editingTenant && (
        <EditTenantModal
          tenant={editingTenant}
          onClose={() => setEditingTenant(null)}
          onSave={(patch) => {
            const next = addPlatformAudit(
              { ...state, tenants: state.tenants.map((x) => (x.id === editingTenant.id ? { ...x, ...patch } : x)) },
              me?.name ?? 'Ominet Admin',
              'Updated tenant allocation',
              editingTenant.name,
            );
            commit(next, `${editingTenant.name} updated`);
            setEditingTenant(null);
          }}
        />
      )}

      {newOpOpen && (
        <AddOperatorModal
          onClose={() => setNewOpOpen(false)}
          onAdd={(op) => {
            const next = addPlatformAudit(
              { ...state, operators: [...state.operators, op] },
              me?.name ?? 'Ominet Admin',
              `Added platform operator (${op.role})`,
              op.name,
            );
            commit(next, `${op.name} added to Ominet Digital team`);
            setNewOpOpen(false);
          }}
        />
      )}

      {passphraseOpen && (
        <PassphraseModal
          onClose={() => setPassphraseOpen(false)}
          onSave={(secret) => {
            setOminetLockSecret(secret);
            const next = addPlatformAudit(state, me?.name ?? 'Ominet Admin', 'Updated console vault passphrase', 'Ominet Admin Centre');
            commit(next, 'Console passphrase updated');
            setPassphraseOpen(false);
          }}
        />
      )}

      {selectedBlueprint && (
        <Modal
          open
          onClose={() => setSelectedBlueprint(null)}
          w="max-w-lg"
          title={selectedBlueprint.label}
          subtitle={`${selectedBlueprint.posture.replace(/_/g, ' ')} · ${selectedBlueprint.workMode}`}
          footer={
            <>
              <button type="button" className="btn-ghost" onClick={() => setSelectedBlueprint(null)}>Close</button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setActiveOfficeSchema(selectedBlueprint.id);
                  toast(`Previewing ${selectedBlueprint.label} blueprint`);
                  setSelectedBlueprint(null);
                  nav({ name: 'dashboard' });
                }}
              >
                <IcHybrid size={14} /> Preview in workspace
              </button>
            </>
          }
        >
          <div className="space-y-3 text-[13px] text-ink-soft">
            <p>{selectedBlueprint.tagline}</p>
            <div className="rounded-xl border border-line bg-surface-elevated/40 p-3.5 space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.1em] text-ink-faint">Included defaults</p>
              <p className="text-[12.5px] text-ink">Primary operating mode: <strong className="capitalize">{selectedBlueprint.workMode}</strong></p>
              <p className="text-[12.5px] text-ink">Sector posture: <strong className="capitalize">{selectedBlueprint.posture.replace(/_/g, ' ')}</strong></p>
            </div>
          </div>
        </Modal>
      )}

      {selectedAudit && (
        <Modal
          open
          onClose={() => setSelectedAudit(null)}
          w="max-w-md"
          title="Platform audit record"
          subtitle="Encrypted inside the Ominet Admin Centre vault"
          footer={<button type="button" className="btn-primary" onClick={() => setSelectedAudit(null)}>Close</button>}
        >
          <dl className="space-y-2.5 text-[13px]">
            <div><dt className="text-[11px] font-mono uppercase text-ink-faint">Actor</dt><dd className="text-ink font-medium">{selectedAudit.actor}</dd></div>
            <div><dt className="text-[11px] font-mono uppercase text-ink-faint">Action</dt><dd className="text-ink">{selectedAudit.action}</dd></div>
            <div><dt className="text-[11px] font-mono uppercase text-ink-faint">Target</dt><dd className="text-ink">{selectedAudit.target}</dd></div>
            <div><dt className="text-[11px] font-mono uppercase text-ink-faint">Timestamp</dt><dd className="font-mono text-[12px] text-ink-soft">{new Date(selectedAudit.at).toLocaleString()}</dd></div>
          </dl>
        </Modal>
      )}

      {selectedReadiness && (
        <Modal
          open
          onClose={() => setSelectedReadiness(null)}
          w="max-w-md"
          title={selectedReadiness.item}
          subtitle={`${selectedReadiness.area} · ${selectedReadiness.status}`}
          footer={<button type="button" className="btn-primary" onClick={() => setSelectedReadiness(null)}>Close</button>}
        >
          <p className="text-[13px] text-ink-soft leading-relaxed">{selectedReadiness.note}</p>
        </Modal>
      )}
    </div>
  );
}

/* Encrypted Console Lock Gate matching LockScreen.tsx */
function OminetVaultLockGate({
  fallbackHash,
  vault,
  onUnlock,
  onBack,
}: {
  fallbackHash?: string;
  vault: OminetVaultMeta;
  onUnlock: () => void;
  onBack: () => void;
}) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const attempts = useRef<LoginAttemptState | undefined>(undefined);
  const customSet = hasCustomOminetLock();

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw || wait > 0) return;
    if (verifyOminetLockSecret(pw, fallbackHash)) {
      attempts.current = undefined;
      onUnlock();
      return;
    }
    const r = lockoutAfterFailures(attempts.current);
    attempts.current = r.next;
    setPw('');
    if (r.locked) {
      setWait(r.waitS);
      setErr(`Too many failed attempts. Wait ${r.waitS}s.`);
    } else {
      setErr('Incorrect console passphrase.');
    }
  };

  return (
    <div className="relative overflow-hidden rounded-[24px] border border-line bg-[#140e38] text-white min-h-[540px] grid place-items-center p-6">
      <img src={HERO_IMG} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45" />
      <div className="pointer-events-none absolute inset-0 bg-[#120d36]/75" aria-hidden="true" />
      <GeometricField variant="lock" />

      <form onSubmit={submit} className="relative z-10 w-full max-w-sm rounded-2xl bg-[#11153a]/88 border border-white/15 backdrop-blur-md p-6 text-center shadow-2xl space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#05e1f7]/15 border border-[#05e1f7]/40 text-[#05e1f7] grid place-items-center mx-auto">
          <IcLock size={22} />
        </div>
        <div>
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#05e1f7]">
            {vault.encrypted ? 'AES-GCM 256-bit vault locked' : 'Console locked'}
          </p>
          <h2 className="font-display font-bold text-[20px] mt-1">Ominet Admin Centre</h2>
          <p className="text-[12px] text-white/70 mt-1">
            {customSet ? 'Enter your console passphrase to unlock.' : 'Enter your account password (or demo password) to unlock.'}
          </p>
        </div>
        <input
          type="password"
          autoFocus
          value={pw}
          disabled={wait > 0}
          onChange={(e) => setPw(e.target.value)}
          placeholder="Console passphrase"
          className="w-full rounded-lg bg-white/10 border border-white/25 px-3.5 py-2.5 text-[14px] text-white placeholder:text-white/45 outline-none focus:border-[#05e1f7]"
        />
        {err && <p className="text-[12px] text-[#ffb4a8]" role="alert">{err}</p>}
        <button
          type="submit"
          disabled={!pw || wait > 0}
          className="w-full rounded-lg bg-[#05e1f7] text-[#0c0a24] font-bold text-[13.5px] py-2.5 disabled:opacity-50 cursor-pointer"
        >
          {wait > 0 ? `Wait ${wait}s` : 'Unlock console'}
        </button>
        <button type="button" onClick={onBack} className="text-[12px] text-white/70 hover:text-white cursor-pointer">
          Return to workspace
        </button>
      </form>
    </div>
  );
}

function PassphraseModal({ onClose, onSave }: { onClose: () => void; onSave: (secret: string) => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const valid = a.length >= 6 && a === b;
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-sm"
      title="Set console passphrase"
      subtitle="Protects locking and unlocking the Ominet Admin Centre."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={!valid} onClick={() => onSave(a)}>Save passphrase</button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="New passphrase" hint="At least 6 characters."><input type="password" className="input" value={a} onChange={(e) => setA(e.target.value)} /></Field>
        <Field label="Confirm passphrase"><input type="password" className="input" value={b} onChange={(e) => setB(e.target.value)} /></Field>
        {a && b && a !== b && <p className="text-[12px] text-clay-600">Passphrases do not match.</p>}
      </div>
    </Modal>
  );
}

function EditTenantModal({
  tenant,
  onClose,
  onSave,
}: {
  tenant: PlatformTenant;
  onClose: () => void;
  onSave: (patch: Partial<PlatformTenant>) => void;
}) {
  const [seatLimit, setSeatLimit] = useState(tenant.seatLimit);
  const [workMode, setWorkMode] = useState<WorkMode>(tenant.workMode);
  const [adminEmail, setAdminEmail] = useState(tenant.adminEmail);
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title={`Edit ${tenant.name}`}
      subtitle={`${tenant.code} · ${tenant.posture.replace(/_/g, ' ')}`}
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!adminEmail.includes('@')}
            onClick={() => onSave({ seatLimit: Math.max(tenant.seatsUsed, seatLimit), workMode, adminEmail: adminEmail.trim() })}
          >
            Save changes
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Primary admin email" req><input className="input" type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} /></Field>
        <Field label="Seat limit" hint={`Currently using ${tenant.seatsUsed} seats.`}>
          <input type="number" min={tenant.seatsUsed} className="input" value={seatLimit} onChange={(e) => setSeatLimit(Number(e.target.value) || tenant.seatLimit)} />
        </Field>
        <Field label="Operating mode">
          <select className="input" value={workMode} onChange={(e) => setWorkMode(e.target.value as WorkMode)}>
            {OFFICE_WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.shortLabel}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

function ProvisionTenantModal({ onClose, onCreate }: { onClose: () => void; onCreate: (t: PlatformTenant) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [posture, setPosture] = useState<OrgPosture>('government');
  const [workMode, setWorkMode] = useState<WorkMode>('hybrid');
  const [plan, setPlan] = useState<PlanTier>('Growth');
  const [seatLimit, setSeatLimit] = useState(50);

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-lg"
      title="Provision client organisation"
      subtitle="Creates a workspace configured with the matching office, report, and finance schemas."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || !email.includes('@')}
            onClick={() => onCreate({
              id: `ten_${Date.now()}`,
              name: name.trim(),
              code: (code.trim() || name.trim().slice(0, 4)).toUpperCase(),
              posture,
              workMode,
              plan,
              status: 'Active',
              seatsUsed: 1,
              seatLimit: Math.max(5, seatLimit),
              storageGb: 0.1,
              currency: 'NGN',
              adminEmail: email.trim(),
              country: 'NG',
              createdAt: new Date().toISOString().slice(0, 10),
            })}
          >
            Provision
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Organisation name" req><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lagos Urban Development Authority" /></Field>
          <Field label="Short code"><input className="input uppercase font-mono" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="LUDA" /></Field>
        </div>
        <Field label="Primary admin email" req><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@organisation.org" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Office posture">
            <select className="input" value={posture} onChange={(e) => setPosture(e.target.value as OrgPosture)}>
              <option value="government">Government</option>
              <option value="private">Private</option>
              <option value="hybrid_public_private">Hybrid Public/Private</option>
              <option value="ngo">NGO / Donor</option>
              <option value="healthcare">Healthcare</option>
              <option value="education">Education</option>
              <option value="manufacturing">Manufacturing</option>
            </select>
          </Field>
          <Field label="Work mode">
            <select className="input" value={workMode} onChange={(e) => setWorkMode(e.target.value as WorkMode)}>
              {OFFICE_WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.shortLabel}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Plan tier">
            <select className="input" value={plan} onChange={(e) => setPlan(e.target.value as PlanTier)}>
              {PLAN_CATALOG.map((p) => <option key={p.tier} value={p.tier}>{p.tier}</option>)}
            </select>
          </Field>
          <Field label="Seat limit"><input type="number" min={5} className="input" value={seatLimit} onChange={(e) => setSeatLimit(Number(e.target.value) || 25)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function AddOperatorModal({ onClose, onAdd }: { onClose: () => void; onAdd: (op: OminetPlatformState['operators'][number]) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OperatorRole>('Support Engineer');
  const [canViewCharts, setCanViewCharts] = useState(true);
  const [canManageTenants, setCanManageTenants] = useState(false);
  const [canManageTokens, setCanManageTokens] = useState(false);
  const cleanEmail = normalizeEmail(email);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Authorise platform admin email"
      subtitle="Grant an additional email permission to open the Owner Admin Centre."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || !validEmail}
            onClick={() => onAdd({
              id: `op_${Date.now()}`,
              name: name.trim(),
              email: cleanEmail,
              role,
              canViewCharts,
              canManageTenants,
              canManageTokens,
              active: true,
              addedAt: new Date().toISOString().slice(0, 10),
            })}
          >
            Authorise email
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Full name" req><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email address" req hint="They must sign in with this exact email to enter."><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@example.com" /></Field>
        <Field label="Operator role">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as OperatorRole)}>
            <option>Platform Owner</option>
            <option>Security Auditor</option>
            <option>Onboarding Lead</option>
            <option>Support Engineer</option>
          </select>
        </Field>
        <div className="space-y-2 pt-2 border-t border-line-soft">
          <div className="flex items-center justify-between text-[12.5px]">
            <span>Graphs &amp; charts access</span>
            <Toggle checked={canViewCharts} onChange={setCanViewCharts} />
          </div>
          <div className="flex items-center justify-between text-[12.5px]">
            <span>Provision &amp; manage organisations</span>
            <Toggle checked={canManageTenants} onChange={setCanManageTenants} />
          </div>
          <div className="flex items-center justify-between text-[12.5px]">
            <span>Token oversight &amp; revocation</span>
            <Toggle checked={canManageTokens} onChange={setCanManageTokens} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
