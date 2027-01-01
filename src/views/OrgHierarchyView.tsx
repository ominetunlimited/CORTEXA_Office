import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Confirm, Field, Modal, Tabs, Toggle } from '../components/ui';
import { IcPlus, IcSearch, IcEdit, IcTrash, IcCheck, IcShield } from '../components/icons';
import { ROLES, SECURITY_LEVELS, type Role, type SecurityLevel } from '../lib/types';
import { cx } from '../lib/utils';
import {
  AUTHORITY_TIER_META,
  HIERARCHY_PRESETS,
  ORG_HIERARCHY_EVENT,
  POSITION_FAMILIES,
  formatApprovalLimit,
  loadOrgHierarchy,
  saveOrgHierarchy,
  type ActingDelegation,
  type AuthorityTier,
  type HierarchyPresetKey,
  type OrgHierarchyState,
  type OrgPosition,
  type PositionFamily,
} from '../lib/org-hierarchy';

function useHierarchy() {
  const { me, db, toast } = useStore();
  const orgId = me?.orgId;
  const [state, setState] = useState<OrgHierarchyState>(() => loadOrgHierarchy(orgId));
  useEffect(() => {
    setState(loadOrgHierarchy(orgId));
    const sync = () => setState(loadOrgHierarchy(orgId));
    window.addEventListener(ORG_HIERARCHY_EVENT, sync);
    return () => window.removeEventListener(ORG_HIERARCHY_EVENT, sync);
  }, [orgId]);
  const orgUsers = useMemo(() => db.users.filter((u) => !orgId || u.orgId === orgId), [db.users, orgId]);
  const update = (next: OrgHierarchyState, msg?: string) => {
    setState(next);
    saveOrgHierarchy(orgId, next);
    if (msg) toast(msg, 'success');
  };
  return { state, update, orgUsers };
}

export function OrgHierarchyView({ embedded = false }: { embedded?: boolean }) {
  const { state, update, orgUsers } = useHierarchy();
  const [tab, setTab] = useState<'tree' | 'matrix' | 'delegations' | 'presets' | 'guide'>('tree');
  const [q, setQ] = useState('');
  const [familyFilter, setFamilyFilter] = useState('');
  const [tierFilter, setTierFilter] = useState('');
  const [editPos, setEditPos] = useState<OrgPosition | 'new' | null>(null);
  const [newDelOpen, setNewDelOpen] = useState(false);
  const [presetConfirm, setPresetConfirm] = useState<HierarchyPresetKey | null>(null);

  const byId = useMemo(() => new Map(state.positions.map((p) => [p.id, p])), [state.positions]);
  const execCount = state.positions.filter((p) => p.isExecutiveOffice || p.tier <= 3).length;
  const totalSeats = state.positions.reduce((s, p) => s + Math.max(1, p.seatCapacity), 0);
  const activeDelegates = state.delegations.filter((d) => d.active).length;

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return state.positions
      .filter((p) => {
        if (familyFilter && p.family !== familyFilter) return false;
        if (tierFilter && String(p.tier) !== tierFilter) return false;
        if (!ql) return true;
        return [p.title, p.code, p.gradeLabel, p.department, p.family, p.baseRole, ...p.holderNames].some((v) => v.toLowerCase().includes(ql));
      })
      .sort((a, b) => a.tier - b.tier || a.title.localeCompare(b.title));
  }, [state.positions, q, familyFilter, tierFilter]);

  const activeDelegationFor = (posId: string) => state.delegations.find((d) => d.active && d.positionId === posId);
  const staffNamesFor = (pos: OrgPosition) => {
    const linked = pos.assignedUserIds.map((id) => orgUsers.find((u) => u.id === id)?.name).filter(Boolean) as string[];
    return [...linked, ...pos.holderNames];
  };

  return (
    <div className={cx('space-y-5', !embedded && 'max-w-6xl')}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {!embedded && <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Authority &amp; Reporting Structure</p>}
          <h1 className={cx('font-display font-extrabold text-ink tracking-tight', embedded ? 'text-[20px]' : 'text-[24px]')}>
            Positions, Ranks &amp; Hierarchy
          </h1>
          <p className="text-[13px] text-ink-soft mt-0.5 max-w-2xl">
            Model multiple executives, directors, deputy/assistant directors, managers, officers, and support staff with custom grades, reporting lines, approval limits, security clearances, and acting delegates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setNewDelOpen(true)}>
            <IcPlus size={13} /> Appoint acting
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setEditPos('new')}>
            <IcPlus size={13} /> Add position
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4">
          <p className="text-[11px] font-medium text-ink-faint">Defined positions</p>
          <p className="font-display font-bold text-[22px] text-ink tabular-nums mt-1">{state.positions.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-medium text-ink-faint">Executive &amp; director offices</p>
          <p className="font-display font-bold text-[22px] text-pine-600 tabular-nums mt-1">{execCount}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-medium text-ink-faint">Total seat capacity</p>
          <p className="font-display font-bold text-[22px] text-ink tabular-nums mt-1">{totalSeats}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] font-medium text-ink-faint">Active acting cover</p>
          <p className={cx('font-display font-bold text-[22px] tabular-nums mt-1', activeDelegates > 0 ? 'text-brass-600' : 'text-ink')}>{activeDelegates}</p>
        </div>
      </div>

      <Tabs
        active={tab}
        onChange={(id) => setTab(id as typeof tab)}
        tabs={[
          { id: 'tree', label: 'Hierarchy tree' },
          { id: 'matrix', label: 'Positions & ranks', count: state.positions.length },
          { id: 'delegations', label: 'Acting delegates', count: activeDelegates },
          { id: 'presets', label: 'Sector templates' },
          { id: 'guide', label: 'Tier guide' },
        ]}
      />

      {(tab === 'tree' || tab === 'matrix') && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input className="input pl-9" placeholder="Search titles, grades (GL 17, VP), departments…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input !w-auto min-w-[170px]" value={familyFilter} onChange={(e) => setFamilyFilter(e.target.value)}>
            <option value="">All families</option>
            {POSITION_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <select className="input !w-auto min-w-[145px]" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
            <option value="">All tiers (1–7)</option>
            {([1, 2, 3, 4, 5, 6, 7] as AuthorityTier[]).map((t) => <option key={t} value={String(t)}>{AUTHORITY_TIER_META[t].short}</option>)}
          </select>
        </div>
      )}

      {/* 1. Tiered Hierarchy Tree */}
      {tab === 'tree' && (
        <div className="space-y-5">
          {([1, 2, 3, 4, 5, 6, 7] as AuthorityTier[]).map((tier) => {
            const tierItems = filtered.filter((p) => p.tier === tier);
            if (!tierItems.length) return null;
            return (
              <section key={tier} className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-1.5">
                  <h2 className="font-display font-bold text-[14px] text-ink">{AUTHORITY_TIER_META[tier].label}</h2>
                  <span className="text-[11.5px] text-ink-faint">{AUTHORITY_TIER_META[tier].description}</span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {tierItems.map((pos) => {
                    const parent = pos.reportsToId ? byId.get(pos.reportsToId) : undefined;
                    const acting = activeDelegationFor(pos.id);
                    const holders = staffNamesFor(pos);
                    return (
                      <article key={pos.id} className={cx('card p-4 space-y-2 flex flex-col justify-between', pos.isExecutiveOffice && 'border-pine-600/40')}>
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">
                              {pos.code} · {pos.gradeLabel} · {pos.seatCapacity === 1 ? '1 seat' : `${pos.seatCapacity} seats`}
                            </p>
                            <button type="button" onClick={() => setEditPos(pos)} className="text-ink-faint hover:text-pine-600 cursor-pointer p-1 -m-1" aria-label={`Edit ${pos.title}`}>
                              <IcEdit size={13} />
                            </button>
                          </div>
                          <h3 className="font-display font-bold text-[14.5px] text-ink leading-snug">{pos.title}</h3>
                          <p className="text-[12px] text-ink-soft">{pos.department} · {pos.family}</p>
                          <p className="text-[11.5px] text-ink-faint">
                            Base role: <strong className="text-ink-soft">{pos.baseRole}</strong> · {pos.clearance}
                          </p>
                          {parent && (
                            <p className="text-[11.5px] text-ink-faint">
                              Reports to: <span className="text-ink">{parent.title}</span>
                            </p>
                          )}
                          {pos.executiveAssistantName && (
                            <p className="text-[11.5px] text-ink-faint">
                              Secretariat / EA: <span className="text-ink-soft">{pos.executiveAssistantName}</span>
                            </p>
                          )}
                          {holders.length > 0 && (
                            <p className="text-[11.5px] text-pine-700">
                              Holders: {holders.slice(0, 3).join(', ')}{holders.length > 3 ? ` +${holders.length - 3}` : ''}
                            </p>
                          )}
                          {acting && (
                            <p className="text-[11.5px] text-brass-700 bg-brass-50/70 border border-brass-200 rounded-lg px-2.5 py-1.5 mt-1">
                              Acting: <strong>{acting.actingPersonName}</strong> until {acting.endDate} ({acting.scope})
                            </p>
                          )}
                        </div>
                        <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-faint">
                          <span>Limit: <strong className="text-ink">{formatApprovalLimit(pos.approvalLimit, state.currency)}</strong></span>
                          <span>{[pos.canMinute && 'Minute', pos.canSignOfficialDocs && 'Sign'].filter(Boolean).join(' · ') || 'View / Execute'}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {filtered.length === 0 && (
            <div className="card p-8 text-center text-[13px] text-ink-faint">No positions match your filter.</div>
          )}
        </div>
      )}

      {/* 2. Positions & Ranks Matrix Table */}
      {tab === 'matrix' && (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="bg-surface-elevated/55 text-[10.5px] font-mono uppercase tracking-[0.08em] text-ink-faint border-b border-line-soft">
              <tr>
                <th className="px-4 py-2.5">Position &amp; Code</th>
                <th className="px-4 py-2.5">Tier / Grade</th>
                <th className="px-4 py-2.5">Base Role</th>
                <th className="px-4 py-2.5">Approval Limit</th>
                <th className="px-4 py-2.5">Clearance</th>
                <th className="px-4 py-2.5">Seats</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {filtered.map((pos) => (
                <tr key={pos.id} className="hover:bg-surface-elevated/35">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{pos.title}</p>
                    <p className="text-[11px] font-mono text-ink-faint">{pos.code} · {pos.department}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-ink">T{pos.tier}</span>
                    <span className="block text-[11px] font-mono text-ink-faint">{pos.gradeLabel}</span>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{pos.baseRole}</td>
                  <td className="px-4 py-3 font-mono text-ink">{formatApprovalLimit(pos.approvalLimit, state.currency)}</td>
                  <td className="px-4 py-3 text-ink-soft">{pos.clearance}</td>
                  <td className="px-4 py-3 font-mono text-ink-soft">{staffNamesFor(pos).length}/{pos.seatCapacity}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setEditPos(pos)}>Edit</button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-clay-600"
                      onClick={() => update({ ...state, positions: state.positions.filter((x) => x.id !== pos.id) }, `${pos.title} removed`)}
                      aria-label={`Remove ${pos.title}`}
                    >
                      <IcTrash size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 3. Acting & Deputy Delegations */}
      {tab === 'delegations' && (
        <div className="space-y-3">
          <div className="card p-4 border-pine-600/30 bg-pine-50/30 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[12.5px] text-ink-soft max-w-2xl">
              Appoint a Deputy, Assistant Director, or Manager to act in place of any Executive or Director during leave, official travel, or vacancy. Revoke anytime.
            </p>
            <button type="button" className="btn-primary btn-sm" onClick={() => setNewDelOpen(true)}><IcPlus size={13} /> Appoint acting delegate</button>
          </div>
          <div className="card divide-y divide-line-soft overflow-hidden">
            {state.delegations.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-ink-faint">No acting delegations configured.</p>
            ) : state.delegations.map((d) => (
              <div key={d.id} className={cx('p-4 flex flex-wrap items-center justify-between gap-3', !d.active && 'opacity-60')}>
                <div>
                  <p className="text-[13.5px] font-semibold text-ink">
                    {d.actingPersonName} <span className="font-normal text-ink-faint">acting as</span> {d.positionTitle}
                  </p>
                  <p className="text-[12px] text-ink-soft mt-0.5">
                    For: {d.principalName} · Scope: {d.scope} · {d.startDate} → {d.endDate} · {d.reason}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cx('text-[12px] font-medium', d.active ? 'text-pine-600' : 'text-ink-faint')}>{d.active ? 'Active' : 'Ended'}</span>
                  <button
                    type="button"
                    className={cx('btn-ghost btn-sm', d.active && '!text-clay-600')}
                    onClick={() => update({ ...state, delegations: state.delegations.map((x) => (x.id === d.id ? { ...x, active: !x.active } : x)) }, d.active ? 'Acting delegation revoked' : 'Acting delegation reactivated')}
                  >
                    {d.active ? 'Revoke' : 'Restore'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Sector Templates */}
      {tab === 'presets' && (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(Object.keys(HIERARCHY_PRESETS) as HierarchyPresetKey[]).map((key) => {
            const p = HIERARCHY_PRESETS[key];
            const isCurrent = state.presetUsed === key;
            return (
              <div key={key} className={cx('card p-5 flex flex-col justify-between gap-4', isCurrent && 'border-pine-600/60')}>
                <div className="space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint">
                    {isCurrent ? 'Active template' : `${p.positions().length} positions`}
                  </p>
                  <h3 className="font-display font-bold text-[16px] text-ink">{p.label}</h3>
                  <p className="text-[12.5px] text-ink-soft leading-relaxed">{p.description}</p>
                </div>
                <button
                  type="button"
                  className={isCurrent ? 'btn-ghost btn-sm w-full' : 'btn-primary btn-sm w-full'}
                  onClick={() => setPresetConfirm(key)}
                >
                  {isCurrent ? <><IcCheck size={13} /> Reload template</> : 'Apply template'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* 5. Authority Tier Guide */}
      {tab === 'guide' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {([1, 2, 3, 4, 5, 6, 7] as AuthorityTier[]).map((t) => (
            <div key={t} className="p-4 flex flex-wrap items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-pine-50 text-pine-700 font-mono font-bold text-[13px] grid place-items-center shrink-0">T{t}</div>
              <div className="flex-1 min-w-[200px]">
                <h3 className="text-[13.5px] font-semibold text-ink">{AUTHORITY_TIER_META[t].label}</h3>
                <p className="text-[12.5px] text-ink-soft mt-0.5">{AUTHORITY_TIER_META[t].description}</p>
              </div>
              <IcShield size={15} className="text-ink-faint shrink-0 mt-1" />
            </div>
          ))}
        </div>
      )}

      {editPos && (
        <PositionModal
          initial={editPos === 'new' ? undefined : editPos}
          allPositions={state.positions}
          orgUsers={orgUsers}
          onClose={() => setEditPos(null)}
          onSave={(pos) => {
            const exists = state.positions.some((x) => x.id === pos.id);
            const nextPositions = exists
              ? state.positions.map((x) => (x.id === pos.id ? pos : x))
              : [pos, ...state.positions];
            update({ ...state, presetUsed: 'custom', positions: nextPositions }, exists ? `${pos.title} updated` : `${pos.title} added`);
            setEditPos(null);
          }}
        />
      )}

      {newDelOpen && (
        <NewDelegationModal
          positions={state.positions}
          onClose={() => setNewDelOpen(false)}
          onSave={(del) => {
            update({ ...state, delegations: [del, ...state.delegations] }, `${del.actingPersonName} appointed acting`);
            setNewDelOpen(false);
          }}
        />
      )}

      {presetConfirm && (
        <Confirm
          open
          title={`Apply ${HIERARCHY_PRESETS[presetConfirm].label} hierarchy?`}
          body="Replaces the current position list with this sector's multi-tier executive, director, manager, officer, and support structure. You can edit or add any custom title afterwards."
          confirmLabel="Apply template"
          onClose={() => setPresetConfirm(null)}
          onConfirm={() => {
            update({
              ...state,
              presetUsed: presetConfirm,
              positions: HIERARCHY_PRESETS[presetConfirm].positions(),
            }, `${HIERARCHY_PRESETS[presetConfirm].label} positions loaded`);
            setPresetConfirm(null);
            setTab('tree');
          }}
        />
      )}
    </div>
  );
}

function PositionModal({
  initial,
  allPositions,
  orgUsers,
  onClose,
  onSave,
}: {
  initial?: OrgPosition;
  allPositions: OrgPosition[];
  orgUsers: { id: string; name: string; role: Role }[];
  onClose: () => void;
  onSave: (p: OrgPosition) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [code, setCode] = useState(initial?.code ?? '');
  const [family, setFamily] = useState<PositionFamily>(initial?.family ?? 'Directorate & Management');
  const [tier, setTier] = useState<AuthorityTier>(initial?.tier ?? 3);
  const [gradeLabel, setGradeLabel] = useState(initial?.gradeLabel ?? 'GL 15');
  const [baseRole, setBaseRole] = useState<Role>(initial?.baseRole ?? 'Department Head');
  const [department, setDepartment] = useState(initial?.department ?? '');
  const [reportsToId, setReportsToId] = useState(initial?.reportsToId ?? '');
  const [unlimited, setUnlimited] = useState(initial ? initial.approvalLimit === null : false);
  const [approvalLimit, setApprovalLimit] = useState(initial?.approvalLimit ?? 1000000);
  const [clearance, setClearance] = useState<SecurityLevel>(initial?.clearance ?? 'Confidential');
  const [seatCapacity, setSeatCapacity] = useState(initial?.seatCapacity ?? 1);
  const [eaName, setEaName] = useState(initial?.executiveAssistantName ?? '');
  const [holdersText, setHoldersText] = useState((initial?.holderNames ?? []).join(', '));
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>(initial?.assignedUserIds ?? []);
  const [isExec, setIsExec] = useState(initial?.isExecutiveOffice ?? false);
  const [canMinute, setCanMinute] = useState(initial?.canMinute ?? true);
  const [canSign, setCanSign] = useState(initial?.canSignOfficialDocs ?? false);
  const [canDelegate, setCanDelegate] = useState(initial?.canDelegateActing ?? false);

  const toggleUser = (uid: string) => {
    setAssignedUserIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-xl"
      title={initial ? `Edit ${initial.title}` : 'Add custom position / executive tier'}
      subtitle="Supports high-level and lower-level executives, directors, managers, specialists, and support staff."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!title.trim()}
            onClick={() => onSave({
              id: initial?.id ?? `pos_${Date.now()}`,
              code: (code.trim() || title.trim().slice(0, 6)).toUpperCase().replace(/\s+/g, '-'),
              title: title.trim(),
              family,
              tier,
              gradeLabel: gradeLabel.trim() || `T${tier}`,
              baseRole,
              department: department.trim() || 'General',
              reportsToId: reportsToId || undefined,
              approvalLimit: unlimited ? null : Math.max(0, Number(approvalLimit) || 0),
              clearance,
              canMinute,
              canSignOfficialDocs: canSign,
              canDelegateActing: canDelegate,
              isExecutiveOffice: isExec,
              seatCapacity: Math.max(1, Number(seatCapacity) || 1),
              assignedUserIds,
              holderNames: holdersText.split(',').map((s) => s.trim()).filter(Boolean),
              executiveAssistantName: eaName.trim() || undefined,
            })}
          >
            {initial ? 'Save changes' : 'Add position'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid sm:grid-cols-[1fr_130px] gap-3">
          <Field label="Official position title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Deputy Director (Procurement)" /></Field>
          <Field label="Position code"><input className="input font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="DD-PROC" /></Field>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Family"><select className="input" value={family} onChange={(e) => setFamily(e.target.value as PositionFamily)}>{POSITION_FAMILIES.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Authority tier"><select className="input" value={tier} onChange={(e) => setTier(Number(e.target.value) as AuthorityTier)}>{([1, 2, 3, 4, 5, 6, 7] as AuthorityTier[]).map((t) => <option key={t} value={t}>{AUTHORITY_TIER_META[t].short}</option>)}</select></Field>
          <Field label="Grade / Rank label"><input className="input" value={gradeLabel} onChange={(e) => setGradeLabel(e.target.value)} placeholder="GL 15 / Band M2" /></Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="System base role (permissions)"><select className="input" value={baseRole} onChange={(e) => setBaseRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <Field label="Department / Directorate"><input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Administration" /></Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Reports to (parent position)">
            <select className="input" value={reportsToId} onChange={(e) => setReportsToId(e.target.value)}>
              <option value="">— Top level / Apex —</option>
              {allPositions.filter((p) => p.id !== initial?.id).map((p) => (
                <option key={p.id} value={p.id}>T{p.tier} · {p.title}</option>
              ))}
            </select>
          </Field>
          <Field label="Security clearance"><select className="input" value={clearance} onChange={(e) => setClearance(e.target.value as SecurityLevel)}>{SECURITY_LEVELS.map((c) => <option key={c}>{c}</option>)}</select></Field>
        </div>
        <div className="grid sm:grid-cols-3 gap-3 items-end">
          <Field label="Approval limit">
            <input type="number" min={0} disabled={unlimited} className="input" value={approvalLimit} onChange={(e) => setApprovalLimit(Number(e.target.value) || 0)} />
          </Field>
          <label className="flex items-center gap-2 text-[12px] text-ink-soft h-10 cursor-pointer">
            <Toggle checked={unlimited} onChange={setUnlimited} /> Unlimited
          </label>
          <Field label="Seat capacity"><input type="number" min={1} className="input" value={seatCapacity} onChange={(e) => setSeatCapacity(Number(e.target.value) || 1)} /></Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Executive assistant / secretary"><input className="input" value={eaName} onChange={(e) => setEaName(e.target.value)} placeholder="Optional paired office" /></Field>
          <Field label="Holder name(s) (comma-separated)"><input className="input" value={holdersText} onChange={(e) => setHoldersText(e.target.value)} placeholder="e.g. Jane Doe, John Obi" /></Field>
        </div>
        {orgUsers.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-line-soft">
            <p className="text-[11.5px] font-medium text-ink-soft">Link existing workspace staff accounts</p>
            <div className="flex flex-wrap gap-1.5">
              {orgUsers.map((u) => {
                const on = assignedUserIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u.id)}
                    className={cx('px-2.5 py-1 rounded-lg border text-[11.5px] cursor-pointer transition-colors', on ? 'bg-pine-600 text-white border-pine-600' : 'bg-card text-ink-soft border-line hover:text-ink')}
                  >
                    {u.name} ({u.role})
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-2.5 pt-2 border-t border-line-soft text-[12.5px]">
          <div className="flex items-center justify-between"><span>Counts as Executive / Director office</span><Toggle checked={isExec} onChange={setIsExec} /></div>
          <div className="flex items-center justify-between"><span>Can record official minutes</span><Toggle checked={canMinute} onChange={setCanMinute} /></div>
          <div className="flex items-center justify-between"><span>Can sign official documents</span><Toggle checked={canSign} onChange={setCanSign} /></div>
          <div className="flex items-center justify-between"><span>Can appoint acting delegate</span><Toggle checked={canDelegate} onChange={setCanDelegate} /></div>
        </div>
      </div>
    </Modal>
  );
}

function NewDelegationModal({
  positions,
  onClose,
  onSave,
}: {
  positions: OrgPosition[];
  onClose: () => void;
  onSave: (d: ActingDelegation) => void;
}) {
  const [posId, setPosId] = useState(positions[0]?.id ?? '');
  const [principalName, setPrincipalName] = useState('');
  const [actingPersonName, setActingPersonName] = useState('');
  const [scope, setScope] = useState<ActingDelegation['scope']>('Approvals & Minuting');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date(Date.now() + 86400000 * 7).toISOString().slice(0, 10));
  const pos = positions.find((p) => p.id === posId);
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Appoint acting / deputy delegate"
      subtitle="Ensures real office continuity when an Executive, Director, or Manager is away."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!pos || !actingPersonName.trim()}
            onClick={() => {
              if (!pos) return;
              onSave({
                id: `del_${Date.now()}`,
                positionId: pos.id,
                positionTitle: pos.title,
                principalName: principalName.trim() || pos.title,
                actingPersonName: actingPersonName.trim(),
                reason: reason.trim() || 'Temporary absence cover',
                scope,
                startDate,
                endDate,
                active: true,
              });
            }}
          >
            Appoint acting
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Office / Position covered" req>
          <select className="input" value={posId} onChange={(e) => setPosId(e.target.value)}>
            {positions.map((p) => <option key={p.id} value={p.id}>T{p.tier} · {p.title}</option>)}
          </select>
        </Field>
        <Field label="Substantive holder name"><input className="input" value={principalName} onChange={(e) => setPrincipalName(e.target.value)} /></Field>
        <Field label="Acting officer name" req><input className="input" value={actingPersonName} onChange={(e) => setActingPersonName(e.target.value)} /></Field>
        <Field label="Delegated scope">
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as ActingDelegation['scope'])}>
            <option>Full Authority</option><option>Approvals &amp; Minuting</option><option>Correspondence Only</option><option>Meetings &amp; Briefs</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date"><input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Field label="End date"><input type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual leave, official travel" /></Field>
      </div>
    </Modal>
  );
}
