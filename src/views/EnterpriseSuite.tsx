import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Drawer, EmptyState, Field, KV, Modal, PageHead, Stat, Tabs } from '../components/ui';
import { cx, daysUntil, download, fmtDate, toCSV } from '../lib/utils';
import {
  IcCheck, IcDownload, IcFile, IcLink, IcPlus, IcSearch, IcShield, IcTrash, IcUsers,
} from '../components/icons';
import {
  ENTERPRISE_EVENT, defaultDate, eid, futureDate, loadEnterprise, updateEnterprise,
  type ContractKind, type ContractRecord, type ContractStatus,
  type EnterpriseState, type HrAppraisalRecord, type HrEmployeeProfile,
  type HrJobOpening, type HrLeaveRequest, type HrTrainingRecord,
  type LeaveType, type ProcurementRequest, type ProjectHealth,
  type ProjectRecord, type RequisitionStatus, type VendorRecord, type VendorStatus,
} from '../lib/enterprise-modules';

/* ── Shared Helpers ──────────────────────────────────────────────────── */
function useEnterpriseState() {
  const { me } = useStore();
  const orgId = me?.orgId ?? 'org_demo';
  const [state, setState] = useState<EnterpriseState>(() => loadEnterprise(orgId));
  useEffect(() => {
    setState(loadEnterprise(orgId));
    const sync = () => setState(loadEnterprise(orgId));
    window.addEventListener(ENTERPRISE_EVENT, sync);
    return () => window.removeEventListener(ENTERPRISE_EVENT, sync);
  }, [orgId]);
  const mutate = (fn: (draft: EnterpriseState) => void) => setState(updateEnterprise(fn, orgId));
  return { state, orgId, mutate };
}

const fmtMoney = (currency: string, amount: number) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'NGN', maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency || 'NGN'} ${Number(amount || 0).toLocaleString()}`;
  }
};

function MetricCard({ label, value, sub, tone = 'pine' }: { label: string; value: string; sub?: string; tone?: 'pine' | 'brass' | 'steel' }) {
  const toneCls = tone === 'brass' ? 'text-brass-700' : tone === 'steel' ? 'text-steel-600' : 'text-pine-700';
  return (
    <div className="card p-3.5 text-left">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{label}</p>
      <p className={cx('font-display font-bold text-[22px] leading-tight mt-1 tabular-nums truncate', toneCls)}>{value}</p>
      {sub && <p className="text-[11.5px] text-ink-faint mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

function LinkedDocsBlock({
  docIds,
  onLink,
  onUnlink,
}: {
  docIds: string[];
  onLink: (docId: string) => void;
  onUnlink: (docId: string) => void;
}) {
  const { db, me, nav } = useStore();
  const [pick, setPick] = useState('');
  const allDocs = useMemo(
    () => db.documents.filter((d) => d.orgId === me?.orgId && !d.archived),
    [db.documents, me?.orgId],
  );
  const linked = allDocs.filter((d) => docIds.includes(d.id));
  const choices = allDocs.filter((d) => !docIds.includes(d.id));

  return (
    <div className="card p-3.5 space-y-2.5">
      <p className="label flex items-center gap-1.5"><IcLink size={12} /> Linked vault documents ({linked.length})</p>
      {linked.length === 0 ? (
        <p className="text-[12px] text-ink-faint">No documents linked yet. Attach executed copies, briefs, quotes, or approvals.</p>
      ) : (
        <div className="divide-y divide-line-soft border border-line-soft rounded-md">
          {linked.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
              <button
                type="button"
                className="text-left min-w-0 flex-1 hover:text-pine-700 cursor-pointer"
                onClick={() => nav({ name: 'documents', id: d.id })}
              >
                <span className="font-mono text-[11px] text-pine-700 mr-2">{d.fileNumber}</span>
                <span className="text-ink font-medium truncate">{d.title}</span>
              </button>
              <button
                type="button"
                className="text-[11.5px] text-clay-600 hover:underline cursor-pointer shrink-0"
                onClick={() => onUnlink(d.id)}
              >
                Unlink
              </button>
            </div>
          ))}
        </div>
      )}
      {choices.length > 0 && (
        <div className="flex gap-2">
          <select className="input !h-8 !text-[12px] flex-1 min-w-0" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Attach document from vault…</option>
            {choices.map((d) => (
              <option key={d.id} value={d.id}>{d.fileNumber} — {d.title}</option>
            ))}
          </select>
          <button
            type="button"
            className="btn-ghost btn-sm !h-8 shrink-0"
            disabled={!pick}
            onClick={() => { onLink(pick); setPick(''); }}
          >
            Link
          </button>
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   1. CONTRACTS LIFECYCLE & OBLIGATION REGISTER
   ====================================================================== */
const CONTRACT_KINDS: ContractKind[] = [
  'Service Agreement', 'Supply Contract', 'Consultancy', 'Lease / Tenancy',
  'MOU / Partnership', 'NDA', 'Grant Agreement', 'Maintenance / SLA', 'Employment', 'Other',
];
const CONTRACT_STATUSES: ContractStatus[] = [
  'Draft', 'In Review', 'Active', 'Expiring Soon', 'Renewed', 'Expired', 'Terminated',
];

export function ContractsView() {
  const { me, departments, nav, toast } = useStore();
  const { state, orgId, mutate } = useEnterpriseState();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [obDraft, setObDraft] = useState({ title: '', dueDate: futureDate(14), owner: '' });

  const [form, setForm] = useState({
    title: '', kind: 'Service Agreement' as ContractKind, counterparty: '',
    counterpartyContact: '', departmentName: departments[0]?.name ?? 'Administration',
    currency: 'NGN', value: '0', startDate: defaultDate(), endDate: futureDate(365),
    autoRenew: false, noticeDays: '30', status: 'Active' as ContractStatus, summary: '',
  });

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return state.contracts
      .filter((c) => !c.orgId || c.orgId === orgId)
      .filter((c) => !statusFilter || c.status === statusFilter)
      .filter((c) => !qq || [c.ref, c.title, c.counterparty, c.kind, c.departmentName].some((s) => s.toLowerCase().includes(qq)))
      .sort((a, b) => a.endDate.localeCompare(b.endDate));
  }, [state.contracts, orgId, q, statusFilter]);

  const sel = rows.find((r) => r.id === selectedId) ?? state.contracts.find((r) => r.id === selectedId);
  const totalValue = rows.filter((r) => ['Active', 'Expiring Soon', 'Renewed'].includes(r.status)).reduce((s, r) => s + r.value, 0);
  const expiringSoon = rows.filter((r) => {
    const d = daysUntil(r.endDate);
    return ['Active', 'Expiring Soon'].includes(r.status) && d >= 0 && d <= 45;
  }).length;
  const openObligations = rows.reduce((s, r) => s + r.obligations.filter((o) => !o.done).length, 0);

  const createContract = () => {
    if (!form.title.trim() || !form.counterparty.trim()) {
      toast('Enter both contract title and counterparty.', 'error');
      return;
    }
    const now = new Date().toISOString();
    const rec: ContractRecord = {
      id: eid('ctr'),
      orgId,
      ref: `CTR/${new Date().getFullYear()}/${String(state.contracts.length + 1).padStart(3, '0')}`,
      title: form.title.trim(),
      kind: form.kind,
      counterparty: form.counterparty.trim(),
      counterpartyContact: form.counterpartyContact.trim() || undefined,
      departmentName: form.departmentName,
      ownerName: me?.name ?? 'User',
      currency: form.currency || 'NGN',
      value: Math.max(0, Number(form.value) || 0),
      startDate: form.startDate,
      endDate: form.endDate,
      autoRenew: form.autoRenew,
      noticeDays: Math.max(0, Number(form.noticeDays) || 30),
      status: form.status,
      summary: form.summary.trim(),
      linkedDocIds: [],
      obligations: [],
      createdAt: now,
      updatedAt: now,
    };
    mutate((d) => { d.contracts.unshift(rec); });
    setCreating(false);
    setForm({ ...form, title: '', counterparty: '', counterpartyContact: '', value: '0', summary: '' });
    setSelectedId(rec.id);
    toast(`Contract ${rec.ref} registered`, 'success');
  };

  const exportCsv = () => {
    download(
      `cortexa-contracts-${defaultDate()}.csv`,
      toCSV(rows.map((r) => ({
        Ref: r.ref, Title: r.title, Type: r.kind, Counterparty: r.counterparty,
        Department: r.departmentName, Currency: r.currency, Value: r.value,
        Start: r.startDate, End: r.endDate, AutoRenew: r.autoRenew ? 'Yes' : 'No',
        Status: r.status,
      }))),
      'text/csv',
    );
    toast('Contracts register exported to CSV');
  };

  return (
    <div className="space-y-4">
      <PageHead
        kicker="Legal & commercial governance"
        title="Contracts register"
        sub="Manage agreements, SLAs, leases, MOUs, NDAs, renewal notices, obligations, and linked vault records."
      >
        <button type="button" className="btn-ghost" onClick={() => nav({ name: 'documents', tab: 'issue' })}>
          <IcFile size={14} /> Issue NDA / Award
        </button>
        <button type="button" className="btn-ghost" onClick={exportCsv}>
          <IcDownload size={14} /> Export CSV
        </button>
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
          <IcPlus size={14} /> New contract
        </button>
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active contracts" value={rows.filter((r) => r.status === 'Active' || r.status === 'Expiring Soon').length} tone="pine" sub={`${rows.length} total on register`} />
        <Stat label="Expiring ≤ 45 days" value={expiringSoon} tone={expiringSoon > 0 ? 'brass' : 'pine'} sub="Renewal notice tracked" />
        <Stat label="Open obligations" value={openObligations} tone="steel" sub="Deliverables & reviews" />
        <MetricCard label="Active value" value={fmtMoney(rows[0]?.currency ?? 'NGN', totalValue)} tone="pine" sub="Combined committed value" />
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
          <input className="input !pl-8" placeholder="Search reference, title, counterparty…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          {CONTRACT_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<IcShield size={20} />} title="No contracts registered" body="Log your service agreements, leases, grants, NDAs, and supply contracts to track renewals and obligations.">
            <button type="button" className="btn-primary" onClick={() => setCreating(true)}><IcPlus size={14} /> Register first contract</button>
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr>
                  <th className="th">Ref</th>
                  <th className="th">Agreement &amp; counterparty</th>
                  <th className="th">Department</th>
                  <th className="th">Value</th>
                  <th className="th">End date</th>
                  <th className="th">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const rem = daysUntil(c.endDate);
                  return (
                    <tr key={c.id} className="cursor-pointer hover:bg-pine-50/70 transition-colors" onClick={() => setSelectedId(c.id)}>
                      <td className="td ref text-pine-700 font-medium whitespace-nowrap">{c.ref}</td>
                      <td className="td min-w-[240px]">
                        <p className="font-semibold text-ink">{c.title}</p>
                        <p className="text-[12px] text-ink-faint">{c.counterparty} · {c.kind}{c.autoRenew ? ' · Auto-renew' : ''}</p>
                      </td>
                      <td className="td text-[12.5px] text-ink-soft whitespace-nowrap">{c.departmentName}</td>
                      <td className="td ref whitespace-nowrap text-ink">{fmtMoney(c.currency, c.value)}</td>
                      <td className="td whitespace-nowrap text-[12.5px]">
                        <span className={rem <= 30 && rem >= 0 ? 'text-brass-700 font-semibold' : rem < 0 ? 'text-clay-600 font-semibold' : 'text-ink-soft'}>
                          {fmtDate(c.endDate)}
                        </span>
                        <span className="block text-[11px] text-ink-faint">{rem < 0 ? `${Math.abs(rem)}d past` : `${rem}d left`}</span>
                      </td>
                      <td className="td whitespace-nowrap text-[12.5px] font-medium text-ink">{c.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Modal */}
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Register contract"
        subtitle="Track obligations, notice windows, and executed documents"
        w="max-w-2xl"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={createContract}>Save contract</button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Field label="Contract title" req><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Cloud Hosting & Support SLA" /></Field>
          </div>
          <Field label="Counterparty / Vendor" req><input className="input" value={form.counterparty} onChange={(e) => setForm({ ...form, counterparty: e.target.value })} /></Field>
          <Field label="Contract type">
            <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ContractKind })}>
              {CONTRACT_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </Field>
          <Field label="Department">
            <select className="input" value={form.departmentName} onChange={(e) => setForm({ ...form, departmentName: e.target.value })}>
              {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              <option value="Administration">Administration</option>
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ContractStatus })}>
              {CONTRACT_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Currency"><input className="input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} maxLength={5} /></Field>
          <Field label="Contract value"><input type="number" min={0} className="input" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
          <Field label="Start date"><input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
          <Field label="End / renewal date"><input type="date" className="input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
          <Field label="Notice window (days)"><input type="number" min={0} className="input" value={form.noticeDays} onChange={(e) => setForm({ ...form, noticeDays: e.target.value })} /></Field>
          <Field label="Counterparty contact"><input className="input" value={form.counterpartyContact} onChange={(e) => setForm({ ...form, counterpartyContact: e.target.value })} placeholder="email or phone" /></Field>
          <label className="sm:col-span-2 flex items-center gap-2 text-[13px] text-ink-soft cursor-pointer">
            <input type="checkbox" checked={form.autoRenew} onChange={(e) => setForm({ ...form, autoRenew: e.target.checked })} />
            Auto-renews unless written notice is issued before the notice window
          </label>
          <div className="sm:col-span-2">
            <Field label="Scope & key terms"><textarea className="textarea" rows={3} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      {/* Detail Drawer */}
      {sel && (
        <Drawer
          open
          onClose={() => setSelectedId(null)}
          w="max-w-2xl"
          title={<span className="font-mono text-pine-700 text-[13px]">{sel.ref} · <span className="font-sans text-ink font-semibold">{sel.status}</span></span>}
          subtitle={`${sel.counterparty} · ${sel.kind}`}
          footer={
            <div className="flex flex-wrap gap-2 w-full justify-between">
              <button
                type="button"
                className="btn-ghost btn-sm !text-clay-600"
                onClick={() => {
                  mutate((d) => { d.contracts = d.contracts.filter((x) => x.id !== sel.id); });
                  setSelectedId(null);
                  toast('Contract removed', 'info');
                }}
              >
                <IcTrash size={13} /> Delete
              </button>
              <select
                aria-label="Update contract status"
                className="input !h-8 !text-[12px] !w-auto"
                value={sel.status}
                onChange={(e) => {
                  const st = e.target.value as ContractStatus;
                  mutate((d) => {
                    const hit = d.contracts.find((x) => x.id === sel.id);
                    if (hit) { hit.status = st; hit.updatedAt = new Date().toISOString(); }
                  });
                  toast(`Status updated to ${st}`, 'success');
                }}
              >
                {CONTRACT_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          }
        >
          <div className="space-y-4">
            <h3 className="font-display font-bold text-[18px] text-ink">{sel.title}</h3>
            {sel.summary && <p className="text-[13px] text-ink-soft leading-relaxed">{sel.summary}</p>}
            <div className="card p-3.5">
              <KV k="Counterparty" v={sel.counterparty} />
              <KV k="Value" v={fmtMoney(sel.currency, sel.value)} mono />
              <KV k="Department" v={sel.departmentName} />
              <KV k="Term" v={`${fmtDate(sel.startDate)} → ${fmtDate(sel.endDate)}`} />
              <KV k="Renewal notice" v={`${sel.noticeDays} days · ${sel.autoRenew ? 'Auto-renew enabled' : 'Manual renewal'}`} />
            </div>

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Obligations &amp; deliverables ({sel.obligations.length})</p>
              {sel.obligations.length === 0 ? (
                <p className="text-[12px] text-ink-faint">No obligations recorded yet.</p>
              ) : (
                <div className="divide-y divide-line-soft">
                  {sel.obligations.map((ob) => (
                    <label key={ob.id} className="flex items-center gap-2.5 py-2 cursor-pointer text-[13px]">
                      <input
                        type="checkbox"
                        checked={ob.done}
                        onChange={() => {
                          mutate((d) => {
                            const hit = d.contracts.find((x) => x.id === sel.id);
                            const o = hit?.obligations.find((y) => y.id === ob.id);
                            if (o) o.done = !o.done;
                          });
                        }}
                      />
                      <span className={cx('flex-1', ob.done && 'line-through text-ink-faint')}>{ob.title}</span>
                      <span className="text-[11.5px] text-ink-faint">{ob.owner} · {fmtDate(ob.dueDate)}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="grid sm:grid-cols-3 gap-2 pt-1">
                <input className="input !h-8 !text-[12px] sm:col-span-2" placeholder="Add obligation or review…" value={obDraft.title} onChange={(e) => setObDraft({ ...obDraft, title: e.target.value })} />
                <div className="flex gap-1.5">
                  <input type="date" className="input !h-8 !text-[12px] flex-1 min-w-0" value={obDraft.dueDate} onChange={(e) => setObDraft({ ...obDraft, dueDate: e.target.value })} />
                  <button
                    type="button"
                    className="btn-ghost btn-sm !h-8"
                    disabled={!obDraft.title.trim()}
                    onClick={() => {
                      mutate((d) => {
                        const hit = d.contracts.find((x) => x.id === sel.id);
                        if (hit) hit.obligations.push({ id: eid('ob'), title: obDraft.title.trim(), dueDate: obDraft.dueDate, owner: obDraft.owner || me?.name || 'Owner', done: false });
                      });
                      setObDraft({ title: '', dueDate: futureDate(14), owner: '' });
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <LinkedDocsBlock
              docIds={sel.linkedDocIds}
              onLink={(docId) => mutate((d) => {
                const hit = d.contracts.find((x) => x.id === sel.id);
                if (hit && !hit.linkedDocIds.includes(docId)) hit.linkedDocIds.push(docId);
              })}
              onUnlink={(docId) => mutate((d) => {
                const hit = d.contracts.find((x) => x.id === sel.id);
                if (hit) hit.linkedDocIds = hit.linkedDocIds.filter((x) => x !== docId);
              })}
            />
          </div>
        </Drawer>
      )}
    </div>
  );
}

/* ======================================================================
   2. PROJECT MANAGEMENT WORKSPACE
   ====================================================================== */
const HEALTHS: ProjectHealth[] = ['On Track', 'At Risk', 'Delayed', 'On Hold', 'Completed'];

export function ProjectsView() {
  const { me, departments, toast } = useStore();
  const { state, orgId, mutate } = useEnterpriseState();
  const [q, setQ] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [msDraft, setMsDraft] = useState({ title: '', dueDate: futureDate(14) });
  const [riskDraft, setRiskDraft] = useState({ title: '', severity: 'Medium' as 'Low' | 'Medium' | 'High' | 'Critical', mitigation: '' });

  const [form, setForm] = useState({
    title: '', departmentName: departments[0]?.name ?? 'Administration',
    startDate: defaultDate(), endDate: futureDate(90), currency: 'NGN',
    budget: '0', objective: '', health: 'On Track' as ProjectHealth,
  });

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return state.projects
      .filter((p) => !p.orgId || p.orgId === orgId)
      .filter((p) => !healthFilter || p.health === healthFilter)
      .filter((p) => !qq || [p.code, p.title, p.departmentName, p.managerName].some((s) => s.toLowerCase().includes(qq)));
  }, [state.projects, orgId, q, healthFilter]);

  const sel = rows.find((r) => r.id === selectedId) ?? state.projects.find((r) => r.id === selectedId);
  const totalBudget = rows.reduce((s, r) => s + r.budget, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const avgProgress = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length) : 0;

  const createProject = () => {
    if (!form.title.trim()) { toast('Enter a project title.', 'error'); return; }
    const now = new Date().toISOString();
    const rec: ProjectRecord = {
      id: eid('prj'), orgId,
      code: `PRJ/${new Date().getFullYear()}/${String(state.projects.length + 1).padStart(2, '0')}`,
      title: form.title.trim(), departmentName: form.departmentName,
      managerName: me?.name ?? 'User', startDate: form.startDate, endDate: form.endDate,
      currency: form.currency || 'NGN', budget: Math.max(0, Number(form.budget) || 0),
      spent: 0, progress: 0, health: form.health, objective: form.objective.trim(),
      team: [me?.name ?? 'Lead'], linkedDocIds: [], milestones: [], risks: [],
      createdAt: now, updatedAt: now,
    };
    mutate((d) => { d.projects.unshift(rec); });
    setCreating(false);
    setForm({ ...form, title: '', budget: '0', objective: '' });
    setSelectedId(rec.id);
    toast(`Project ${rec.code} created`, 'success');
  };

  const recalcProgress = (p: ProjectRecord) => {
    if (!p.milestones.length) return;
    p.progress = Math.round((p.milestones.filter((m) => m.status === 'Completed').length / p.milestones.length) * 100);
  };

  return (
    <div className="space-y-4">
      <PageHead
        kicker="Delivery & programmes"
        title="Project management"
        sub="Coordinate initiatives, budgets, milestones, risks, teams, and linked institutional records."
      >
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            download(
              `cortexa-projects-${defaultDate()}.csv`,
              toCSV(rows.map((r) => ({ Code: r.code, Title: r.title, Department: r.departmentName, Manager: r.managerName, Budget: r.budget, Spent: r.spent, Progress: `${r.progress}%`, Health: r.health, End: r.endDate }))),
              'text/csv',
            );
            toast('Projects exported to CSV');
          }}
        >
          <IcDownload size={14} /> Export CSV
        </button>
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
          <IcPlus size={14} /> New project
        </button>
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active projects" value={rows.filter((r) => r.health !== 'Completed').length} tone="pine" sub={`${rows.length} total`} />
        <MetricCard label="Average progress" value={`${avgProgress}%`} tone="steel" sub="Across portfolio" />
        <MetricCard label="Total budget" value={fmtMoney(rows[0]?.currency ?? 'NGN', totalBudget)} tone="pine" sub="Approved allocation" />
        <MetricCard label="Spent to date" value={fmtMoney(rows[0]?.currency ?? 'NGN', totalSpent)} tone="brass" sub={totalBudget > 0 ? `${Math.round((totalSpent / totalBudget) * 100)}% utilised` : 'No spend recorded'} />
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
          <input className="input !pl-8" placeholder="Search code, title, department…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-auto" value={healthFilter} onChange={(e) => setHealthFilter(e.target.value)}>
          <option value="">All health</option>
          {HEALTHS.map((h) => <option key={h}>{h}</option>)}
        </select>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<IcCheck size={20} />} title="No projects yet" body="Launch projects with budgets, milestones, risk registers, and linked vault documents.">
            <button type="button" className="btn-primary" onClick={() => setCreating(true)}><IcPlus size={14} /> Start first project</button>
          </EmptyState>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3.5">
          {rows.map((p) => {
            const doneMs = p.milestones.filter((m) => m.status === 'Completed').length;
            const openRisks = p.risks.filter((r) => r.status === 'Open').length;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className="card p-4 text-left hover:border-pine-500/60 transition-colors cursor-pointer space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-mono text-pine-700 font-semibold">{p.code} · {p.departmentName}</p>
                    <h3 className="font-display font-bold text-[16px] text-ink mt-0.5 truncate">{p.title}</h3>
                  </div>
                  <span className={cx('text-[12px] font-semibold shrink-0', p.health === 'At Risk' ? 'text-brass-700' : p.health === 'Delayed' ? 'text-clay-600' : 'text-pine-700')}>
                    {p.health}
                  </span>
                </div>
                <div>
                  <div className="flex justify-between text-[12px] text-ink-faint mb-1">
                    <span>Completion</span>
                    <span className="font-mono text-ink font-semibold">{p.progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-line-soft overflow-hidden">
                    <div className="h-full rounded-full bg-pine-600 transition-all" style={{ width: `${Math.min(100, Math.max(0, p.progress))}%` }} />
                  </div>
                </div>
                <p className="text-[12px] text-ink-faint">
                  {doneMs}/{p.milestones.length} milestones · {openRisks} open risk{openRisks === 1 ? '' : 's'} · Due {fmtDate(p.endDate)} · {fmtMoney(p.currency, p.budget)}
                </p>
              </button>
            );
          })}
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New project"
        subtitle="Define timeline, budget, and delivery objective"
        w="max-w-xl"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={createProject}>Create project</button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Field label="Project title" req><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          </div>
          <Field label="Department">
            <select className="input" value={form.departmentName} onChange={(e) => setForm({ ...form, departmentName: e.target.value })}>
              {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              <option value="Administration">Administration</option>
            </select>
          </Field>
          <Field label="Health">
            <select className="input" value={form.health} onChange={(e) => setForm({ ...form, health: e.target.value as ProjectHealth })}>
              {HEALTHS.map((h) => <option key={h}>{h}</option>)}
            </select>
          </Field>
          <Field label="Start date"><input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
          <Field label="Target completion"><input type="date" className="input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
          <Field label="Currency"><input className="input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} maxLength={5} /></Field>
          <Field label="Approved budget"><input type="number" min={0} className="input" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} /></Field>
          <div className="sm:col-span-2">
            <Field label="Objective & deliverables"><textarea className="textarea" rows={3} value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      {sel && (
        <Drawer
          open
          onClose={() => setSelectedId(null)}
          w="max-w-2xl"
          title={<span className="font-mono text-pine-700 text-[13px]">{sel.code} · <span className="font-sans text-ink font-semibold">{sel.health}</span></span>}
          subtitle={`${sel.departmentName} · Lead: ${sel.managerName}`}
          footer={
            <div className="flex flex-wrap justify-between gap-2 w-full">
              <button
                type="button"
                className="btn-ghost btn-sm !text-clay-600"
                onClick={() => {
                  mutate((d) => { d.projects = d.projects.filter((x) => x.id !== sel.id); });
                  setSelectedId(null);
                  toast('Project removed', 'info');
                }}
              >
                <IcTrash size={13} /> Delete
              </button>
              <select
                aria-label="Project health"
                className="input !h-8 !text-[12px] !w-auto"
                value={sel.health}
                onChange={(e) => mutate((d) => { const p = d.projects.find((x) => x.id === sel.id); if (p) p.health = e.target.value as ProjectHealth; })}
              >
                {HEALTHS.map((h) => <option key={h}>{h}</option>)}
              </select>
            </div>
          }
        >
          <div className="space-y-4">
            <h3 className="font-display font-bold text-[18px] text-ink">{sel.title}</h3>
            {sel.objective && <p className="text-[13px] text-ink-soft leading-relaxed">{sel.objective}</p>}
            <div className="card p-3.5 grid sm:grid-cols-2 gap-3">
              <div>
                <KV k="Budget" v={fmtMoney(sel.currency, sel.budget)} mono />
                <KV k="Spent" v={fmtMoney(sel.currency, sel.spent)} mono />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-ink-faint uppercase tracking-wide block mb-1">Update spent amount</label>
                <input
                  type="number"
                  min={0}
                  className="input !h-8 !text-[12.5px]"
                  value={sel.spent}
                  onChange={(e) => mutate((d) => { const p = d.projects.find((x) => x.id === sel.id); if (p) p.spent = Math.max(0, Number(e.target.value) || 0); })}
                />
              </div>
            </div>

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Milestones ({sel.milestones.length}) · {sel.progress}% complete</p>
              <div className="divide-y divide-line-soft">
                {sel.milestones.map((m) => (
                  <label key={m.id} className="flex items-center gap-2.5 py-2 cursor-pointer text-[13px]">
                    <input
                      type="checkbox"
                      checked={m.status === 'Completed'}
                      onChange={() => mutate((d) => {
                        const p = d.projects.find((x) => x.id === sel.id);
                        const ms = p?.milestones.find((y) => y.id === m.id);
                        if (p && ms) { ms.status = ms.status === 'Completed' ? 'In Progress' : 'Completed'; recalcProgress(p); }
                      })}
                    />
                    <span className={cx('flex-1', m.status === 'Completed' && 'line-through text-ink-faint')}>{m.title}</span>
                    <span className="text-[11.5px] text-ink-faint">{fmtDate(m.dueDate)}</span>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <input className="input !h-8 !text-[12px] flex-1 min-w-[160px]" placeholder="Add milestone…" value={msDraft.title} onChange={(e) => setMsDraft({ ...msDraft, title: e.target.value })} />
                <input type="date" className="input !h-8 !text-[12px] !w-auto" value={msDraft.dueDate} onChange={(e) => setMsDraft({ ...msDraft, dueDate: e.target.value })} />
                <button
                  type="button"
                  className="btn-ghost btn-sm !h-8"
                  disabled={!msDraft.title.trim()}
                  onClick={() => {
                    mutate((d) => {
                      const p = d.projects.find((x) => x.id === sel.id);
                      if (p) { p.milestones.push({ id: eid('ms'), title: msDraft.title.trim(), dueDate: msDraft.dueDate, owner: me?.name ?? 'Lead', status: 'Planned' }); recalcProgress(p); }
                    });
                    setMsDraft({ title: '', dueDate: futureDate(14) });
                  }}
                >
                  Add
                </button>
              </div>
            </div>

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Risk &amp; issue log ({sel.risks.length})</p>
              {sel.risks.map((rk) => (
                <div key={rk.id} className="py-2 border-b border-line-soft last:border-0 text-[12.5px]">
                  <p className="font-semibold text-ink">{rk.title} <span className="font-normal text-ink-faint">· {rk.severity} · {rk.status}</span></p>
                  <p className="text-ink-soft mt-0.5">{rk.mitigation}</p>
                </div>
              ))}
              <div className="grid sm:grid-cols-3 gap-2">
                <input className="input !h-8 !text-[12px] sm:col-span-2" placeholder="Risk or blocker…" value={riskDraft.title} onChange={(e) => setRiskDraft({ ...riskDraft, title: e.target.value })} />
                <select className="input !h-8 !text-[12px]" value={riskDraft.severity} onChange={(e) => setRiskDraft({ ...riskDraft, severity: e.target.value as typeof riskDraft.severity })}>
                  {['Low', 'Medium', 'High', 'Critical'].map((s) => <option key={s}>{s}</option>)}
                </select>
                <input className="input !h-8 !text-[12px] sm:col-span-2" placeholder="Mitigation plan…" value={riskDraft.mitigation} onChange={(e) => setRiskDraft({ ...riskDraft, mitigation: e.target.value })} />
                <button
                  type="button"
                  className="btn-ghost btn-sm !h-8"
                  disabled={!riskDraft.title.trim()}
                  onClick={() => {
                    mutate((d) => {
                      const p = d.projects.find((x) => x.id === sel.id);
                      if (p) p.risks.push({ id: eid('rk'), title: riskDraft.title.trim(), severity: riskDraft.severity, mitigation: riskDraft.mitigation.trim() || 'Under review', status: 'Open' });
                    });
                    setRiskDraft({ title: '', severity: 'Medium', mitigation: '' });
                  }}
                >
                  Log risk
                </button>
              </div>
            </div>

            <LinkedDocsBlock
              docIds={sel.linkedDocIds}
              onLink={(docId) => mutate((d) => { const p = d.projects.find((x) => x.id === sel.id); if (p && !p.linkedDocIds.includes(docId)) p.linkedDocIds.push(docId); })}
              onUnlink={(docId) => mutate((d) => { const p = d.projects.find((x) => x.id === sel.id); if (p) p.linkedDocIds = p.linkedDocIds.filter((x) => x !== docId); })}
            />
          </div>
        </Drawer>
      )}
    </div>
  );
}

/* ======================================================================
   3. PROCUREMENT & VENDOR MANAGEMENT
   ====================================================================== */
const REQ_STATUSES: RequisitionStatus[] = ['Draft', 'Submitted', 'Approved', 'RFQ Issued', 'Ordered', 'Received', 'Rejected'];
const VENDOR_STATUSES: VendorStatus[] = ['Approved', 'Preferred', 'Under Review', 'Suspended'];

export function ProcurementView() {
  const { me, departments, nav, toast } = useStore();
  const { state, orgId, mutate } = useEnterpriseState();
  const [tab, setTab] = useState<'requests' | 'vendors'>('requests');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);
  const [reqOpen, setReqOpen] = useState(false);
  const [vndOpen, setVndOpen] = useState(false);
  const [quoteDraft, setQuoteDraft] = useState({ vendorName: '', amount: '', deliveryDays: '7', note: '' });

  const [reqForm, setReqForm] = useState({
    title: '', departmentName: departments[0]?.name ?? 'Administration',
    currency: 'NGN', estimatedAmount: '0', neededBy: futureDate(21), justification: '',
  });
  const [vndForm, setVndForm] = useState({
    name: '', category: '', contactName: '', email: '', phone: '', taxId: '', status: 'Approved' as VendorStatus,
  });

  const requests = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return state.procurements
      .filter((r) => !r.orgId || r.orgId === orgId)
      .filter((r) => !qq || [r.ref, r.title, r.departmentName, r.poNumber ?? ''].some((s) => s.toLowerCase().includes(qq)));
  }, [state.procurements, orgId, q]);

  const vendors = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return state.vendors
      .filter((v) => !v.orgId || v.orgId === orgId)
      .filter((v) => !qq || [v.name, v.category, v.contactName, v.email].some((s) => s.toLowerCase().includes(qq)));
  }, [state.vendors, orgId, q]);

  const sel = requests.find((r) => r.id === selId) ?? state.procurements.find((r) => r.id === selId);

  const saveReq = () => {
    if (!reqForm.title.trim()) { toast('Enter a requisition title.', 'error'); return; }
    const now = new Date().toISOString();
    const rec: ProcurementRequest = {
      id: eid('prc'), orgId,
      ref: `REQ/${new Date().getFullYear()}/${String(state.procurements.length + 1).padStart(3, '0')}`,
      title: reqForm.title.trim(), departmentName: reqForm.departmentName,
      requestedBy: me?.name ?? 'User', currency: reqForm.currency || 'NGN',
      estimatedAmount: Math.max(0, Number(reqForm.estimatedAmount) || 0),
      neededBy: reqForm.neededBy, justification: reqForm.justification.trim(),
      status: 'Submitted', quotes: [], linkedDocIds: [], createdAt: now, updatedAt: now,
    };
    mutate((d) => { d.procurements.unshift(rec); });
    setReqOpen(false);
    setReqForm({ ...reqForm, title: '', estimatedAmount: '0', justification: '' });
    setSelId(rec.id);
    toast(`Requisition ${rec.ref} submitted`, 'success');
  };

  const saveVendor = () => {
    if (!vndForm.name.trim()) { toast('Enter a vendor name.', 'error'); return; }
    const rec: VendorRecord = {
      id: eid('vnd'), orgId, name: vndForm.name.trim(), category: vndForm.category.trim() || 'General',
      contactName: vndForm.contactName.trim() || 'Account desk', email: vndForm.email.trim(),
      phone: vndForm.phone.trim() || undefined, taxId: vndForm.taxId.trim() || undefined,
      rating: 4.5, status: vndForm.status, createdAt: new Date().toISOString(),
    };
    mutate((d) => { d.vendors.unshift(rec); });
    setVndOpen(false);
    setVndForm({ name: '', category: '', contactName: '', email: '', phone: '', taxId: '', status: 'Approved' });
    toast(`Vendor ${rec.name} added`, 'success');
  };

  const advanceStatus = (r: ProcurementRequest, next: RequisitionStatus) => {
    mutate((d) => {
      const hit = d.procurements.find((x) => x.id === r.id);
      if (!hit) return;
      hit.status = next;
      hit.updatedAt = new Date().toISOString();
      if (next === 'Ordered' && !hit.poNumber) hit.poNumber = `PO/${new Date().getFullYear()}/${String(Math.floor(Math.random() * 900) + 100)}`;
      if (next === 'Received' && !hit.grnNumber) hit.grnNumber = `GRN/${new Date().getFullYear()}/${String(Math.floor(Math.random() * 900) + 100)}`;
    });
    toast(`Moved to ${next}`, 'success');
  };

  return (
    <div className="space-y-4">
      <PageHead
        kicker="Supply chain & purchasing"
        title="Procurement & vendors"
        sub="Requisitions, vendor quotations, purchase orders, goods received notes, and approved supplier register."
      >
        <button type="button" className="btn-ghost" onClick={() => nav({ name: 'documents', tab: 'issue' })}>
          <IcFile size={14} /> Issue Purchase Order
        </button>
        {tab === 'vendors' ? (
          <button type="button" className="btn-primary" onClick={() => setVndOpen(true)}><IcPlus size={14} /> Add vendor</button>
        ) : (
          <button type="button" className="btn-primary" onClick={() => setReqOpen(true)}><IcPlus size={14} /> New requisition</button>
        )}
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Open requisitions" value={requests.filter((r) => !['Received', 'Rejected'].includes(r.status)).length} tone="pine" sub={`${requests.length} total`} />
        <Stat label="Active POs" value={requests.filter((r) => r.status === 'Ordered').length} tone="steel" sub="Awaiting delivery" />
        <Stat label="Approved vendors" value={vendors.filter((v) => v.status === 'Approved' || v.status === 'Preferred').length} tone="pine" sub={`${vendors.length} registered`} />
        <MetricCard label="Committed spend" value={fmtMoney(requests[0]?.currency ?? 'NGN', requests.filter((r) => r.status !== 'Rejected').reduce((s, r) => s + r.estimatedAmount, 0))} tone="brass" sub="Total requisitions" />
      </div>

      <Tabs
        active={tab}
        onChange={(t) => setTab(t as 'requests' | 'vendors')}
        tabs={[
          { id: 'requests', label: `Requisitions & POs (${requests.length})` },
          { id: 'vendors', label: `Approved vendors (${vendors.length})` },
        ]}
      />

      <div className="card p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
          <input className="input !pl-8" placeholder={tab === 'vendors' ? 'Search supplier, category, contact…' : 'Search requisition, PO number, item…'} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {tab === 'requests' ? (
        requests.length === 0 ? (
          <div className="card">
            <EmptyState icon={<IcFile size={20} />} title="No procurement requisitions" body="Submit purchase requisitions, compare vendor quotes, issue POs, and record goods received.">
              <button type="button" className="btn-primary" onClick={() => setReqOpen(true)}><IcPlus size={14} /> New requisition</button>
            </EmptyState>
          </div>
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr>
                    <th className="th">Ref / PO</th>
                    <th className="th">Item / service</th>
                    <th className="th">Department</th>
                    <th className="th">Estimate</th>
                    <th className="th">Needed by</th>
                    <th className="th">Stage</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-pine-50/70 transition-colors" onClick={() => setSelId(r.id)}>
                      <td className="td ref text-pine-700 font-medium whitespace-nowrap">
                        {r.ref}
                        {r.poNumber && <span className="block text-[11px] text-ink-faint">{r.poNumber}</span>}
                      </td>
                      <td className="td min-w-[240px]">
                        <p className="font-semibold text-ink">{r.title}</p>
                        <p className="text-[12px] text-ink-faint">{r.quotes.length} quote{r.quotes.length === 1 ? '' : 's'}{r.selectedVendorName ? ` · Selected: ${r.selectedVendorName}` : ''}</p>
                      </td>
                      <td className="td text-[12.5px] text-ink-soft whitespace-nowrap">{r.departmentName}</td>
                      <td className="td ref whitespace-nowrap text-ink">{fmtMoney(r.currency, r.estimatedAmount)}</td>
                      <td className="td whitespace-nowrap text-[12.5px] text-ink-soft">{fmtDate(r.neededBy)}</td>
                      <td className="td whitespace-nowrap text-[12.5px] font-medium text-ink">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th">Vendor</th>
                  <th className="th">Category</th>
                  <th className="th">Contact</th>
                  <th className="th">Tax ID</th>
                  <th className="th">Rating</th>
                  <th className="th">Status</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.id} className="hover:bg-pine-50/40">
                    <td className="td font-semibold text-ink">{v.name}</td>
                    <td className="td text-[12.5px] text-ink-soft">{v.category}</td>
                    <td className="td text-[12.5px] text-ink-soft">{v.contactName}{v.email ? ` · ${v.email}` : ''}</td>
                    <td className="td ref text-ink-faint">{v.taxId ?? '—'}</td>
                    <td className="td ref text-ink">{v.rating.toFixed(1)} / 5</td>
                    <td className="td text-[12.5px] font-medium text-ink">{v.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Requisition Modal */}
      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title="New purchase requisition"
        w="max-w-xl"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setReqOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveReq}>Submit requisition</button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Field label="Item or service" req><input className="input" value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} /></Field>
          </div>
          <Field label="Department">
            <select className="input" value={reqForm.departmentName} onChange={(e) => setReqForm({ ...reqForm, departmentName: e.target.value })}>
              {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              <option value="Administration">Administration</option>
            </select>
          </Field>
          <Field label="Needed by"><input type="date" className="input" value={reqForm.neededBy} onChange={(e) => setReqForm({ ...reqForm, neededBy: e.target.value })} /></Field>
          <Field label="Currency"><input className="input" value={reqForm.currency} onChange={(e) => setReqForm({ ...reqForm, currency: e.target.value.toUpperCase() })} maxLength={5} /></Field>
          <Field label="Estimated amount"><input type="number" min={0} className="input" value={reqForm.estimatedAmount} onChange={(e) => setReqForm({ ...reqForm, estimatedAmount: e.target.value })} /></Field>
          <div className="sm:col-span-2">
            <Field label="Business justification"><textarea className="textarea" rows={3} value={reqForm.justification} onChange={(e) => setReqForm({ ...reqForm, justification: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      {/* Vendor Modal */}
      <Modal
        open={vndOpen}
        onClose={() => setVndOpen(false)}
        title="Add approved vendor"
        w="max-w-lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setVndOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveVendor}>Save vendor</button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><Field label="Company / vendor name" req><input className="input" value={vndForm.name} onChange={(e) => setVndForm({ ...vndForm, name: e.target.value })} /></Field></div>
          <Field label="Category"><input className="input" value={vndForm.category} onChange={(e) => setVndForm({ ...vndForm, category: e.target.value })} placeholder="IT, Printing, Logistics…" /></Field>
          <Field label="Status">
            <select className="input" value={vndForm.status} onChange={(e) => setVndForm({ ...vndForm, status: e.target.value as VendorStatus })}>
              {VENDOR_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Contact person"><input className="input" value={vndForm.contactName} onChange={(e) => setVndForm({ ...vndForm, contactName: e.target.value })} /></Field>
          <Field label="Email"><input type="email" className="input" value={vndForm.email} onChange={(e) => setVndForm({ ...vndForm, email: e.target.value })} /></Field>
          <Field label="Phone"><input className="input" value={vndForm.phone} onChange={(e) => setVndForm({ ...vndForm, phone: e.target.value })} /></Field>
          <Field label="Tax ID / TIN"><input className="input" value={vndForm.taxId} onChange={(e) => setVndForm({ ...vndForm, taxId: e.target.value })} /></Field>
        </div>
      </Modal>

      {sel && (
        <Drawer
          open
          onClose={() => setSelId(null)}
          w="max-w-2xl"
          title={<span className="font-mono text-pine-700 text-[13px]">{sel.ref} · <span className="font-sans text-ink font-semibold">{sel.status}</span></span>}
          subtitle={`${sel.departmentName} · Requested by ${sel.requestedBy}`}
          footer={
            <div className="flex flex-wrap justify-between gap-2 w-full">
              <button
                type="button"
                className="btn-ghost btn-sm !text-clay-600"
                onClick={() => {
                  mutate((d) => { d.procurements = d.procurements.filter((x) => x.id !== sel.id); });
                  setSelId(null);
                  toast('Requisition deleted', 'info');
                }}
              >
                <IcTrash size={13} /> Delete
              </button>
              <select
                aria-label="Requisition stage"
                className="input !h-8 !text-[12px] !w-auto"
                value={sel.status}
                onChange={(e) => advanceStatus(sel, e.target.value as RequisitionStatus)}
              >
                {REQ_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          }
        >
          <div className="space-y-4">
            <h3 className="font-display font-bold text-[18px] text-ink">{sel.title}</h3>
            {sel.justification && <p className="text-[13px] text-ink-soft leading-relaxed">{sel.justification}</p>}
            <div className="card p-3.5">
              <KV k="Estimated amount" v={fmtMoney(sel.currency, sel.estimatedAmount)} mono />
              <KV k="Needed by" v={fmtDate(sel.neededBy)} />
              <KV k="Purchase order" v={sel.poNumber ?? 'Not issued yet'} mono={!!sel.poNumber} />
              <KV k="Goods received note" v={sel.grnNumber ?? 'Pending delivery'} mono={!!sel.grnNumber} />
              <KV k="Selected vendor" v={sel.selectedVendorName ?? '—'} />
            </div>

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Vendor quotes &amp; bid comparison ({sel.quotes.length})</p>
              {sel.quotes.map((qt) => (
                <div key={qt.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-line-soft last:border-0 text-[12.5px]">
                  <div>
                    <p className="font-semibold text-ink">{qt.vendorName} {qt.selected && <span className="text-pine-700 font-medium">· Selected</span>}</p>
                    <p className="text-ink-faint">{qt.deliveryDays} days delivery{qt.note ? ` · ${qt.note}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-ink">{fmtMoney(sel.currency, qt.amount)}</span>
                    {!qt.selected && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm !h-7"
                        onClick={() => mutate((d) => {
                          const hit = d.procurements.find((x) => x.id === sel.id);
                          if (!hit) return;
                          hit.quotes.forEach((x) => { x.selected = x.id === qt.id; });
                          hit.selectedVendorName = qt.vendorName;
                          hit.estimatedAmount = qt.amount;
                        })}
                      >
                        Award
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className="grid sm:grid-cols-4 gap-2 pt-1">
                <input className="input !h-8 !text-[12px] sm:col-span-2" placeholder="Vendor name…" value={quoteDraft.vendorName} onChange={(e) => setQuoteDraft({ ...quoteDraft, vendorName: e.target.value })} />
                <input type="number" className="input !h-8 !text-[12px]" placeholder="Amount" value={quoteDraft.amount} onChange={(e) => setQuoteDraft({ ...quoteDraft, amount: e.target.value })} />
                <button
                  type="button"
                  className="btn-ghost btn-sm !h-8"
                  disabled={!quoteDraft.vendorName.trim()}
                  onClick={() => {
                    mutate((d) => {
                      const hit = d.procurements.find((x) => x.id === sel.id);
                      if (hit) hit.quotes.push({ id: eid('qt'), vendorId: '', vendorName: quoteDraft.vendorName.trim(), amount: Math.max(0, Number(quoteDraft.amount) || 0), deliveryDays: Math.max(1, Number(quoteDraft.deliveryDays) || 7), selected: false, note: quoteDraft.note.trim() || undefined });
                    });
                    setQuoteDraft({ vendorName: '', amount: '', deliveryDays: '7', note: '' });
                  }}
                >
                  Add quote
                </button>
              </div>
            </div>

            <LinkedDocsBlock
              docIds={sel.linkedDocIds}
              onLink={(docId) => mutate((d) => { const r = d.procurements.find((x) => x.id === sel.id); if (r && !r.linkedDocIds.includes(docId)) r.linkedDocIds.push(docId); })}
              onUnlink={(docId) => mutate((d) => { const r = d.procurements.find((x) => x.id === sel.id); if (r) r.linkedDocIds = r.linkedDocIds.filter((x) => x !== docId); })}
            />
          </div>
        </Drawer>
      )}
    </div>
  );
}

/* ======================================================================
   4. HUMAN RESOURCES ADMINISTRATION
   ====================================================================== */
const LEAVE_TYPES: LeaveType[] = ['Annual', 'Sick', 'Maternity / Paternity', 'Study', 'Compassionate', 'Unpaid'];

export function HrAdminView() {
  const { me, departments, nav, toast } = useStore();
  const { state, orgId, mutate } = useEnterpriseState();
  const [tab, setTab] = useState<'staff' | 'leave' | 'recruitment' | 'appraisals' | 'training'>('staff');
  const [modalKind, setModalKind] = useState<null | 'staff' | 'leave' | 'job' | 'appraisal' | 'training'>(null);

  const [empF, setEmpF] = useState({ fullName: '', jobTitle: '', departmentName: departments[0]?.name ?? 'Administration', employmentType: 'Full-time' as HrEmployeeProfile['employmentType'], grade: 'GL 08', email: '', hireDate: defaultDate(), annualLeaveBalance: '20' });
  const [lvF, setLvF] = useState({ employeeName: me?.name ?? '', departmentName: departments[0]?.name ?? 'Administration', leaveType: 'Annual' as LeaveType, startDate: futureDate(7), endDate: futureDate(11), days: '5', reliefOfficer: '', reason: '' });
  const [jobF, setJobF] = useState({ title: '', departmentName: departments[0]?.name ?? 'Administration', employmentType: 'Full-time', openings: '1', closingDate: futureDate(21) });
  const [aprF, setAprF] = useState({ employeeName: '', departmentName: departments[0]?.name ?? 'Administration', period: 'FY 2027 H1', score: '4', summary: '' });
  const [trnF, setTrnF] = useState({ title: '', provider: '', employeeName: me?.name ?? '', date: futureDate(14), hours: '6' });

  const employees = state.employees.filter((e) => !e.orgId || e.orgId === orgId);
  const leaves = state.leaveRequests.filter((l) => !l.orgId || l.orgId === orgId);
  const jobs = state.jobOpenings.filter((j) => !j.orgId || j.orgId === orgId);
  const appraisals = state.appraisals.filter((a) => !a.orgId || a.orgId === orgId);
  const trainings = state.trainings.filter((t) => !t.orgId || t.orgId === orgId);

  return (
    <div className="space-y-4">
      <PageHead
        kicker="People & workforce governance"
        title="HR administration"
        sub="Staff records, leave approvals, recruitment pipeline, appraisals, and training logs. Sensitive payroll figures remain local-only and are never stored on the server."
      >
        <button type="button" className="btn-ghost" onClick={() => nav({ name: 'documents', tab: 'issue' })}>
          <IcFile size={14} /> Issue Offer / Leave / Payslip
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setModalKind(tab === 'leave' ? 'leave' : tab === 'recruitment' ? 'job' : tab === 'appraisals' ? 'appraisal' : tab === 'training' ? 'training' : 'staff')}
        >
          <IcPlus size={14} /> {tab === 'leave' ? 'Request leave' : tab === 'recruitment' ? 'New opening' : tab === 'appraisals' ? 'Record appraisal' : tab === 'training' ? 'Log training' : 'Add staff record'}
        </button>
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Staff records" value={employees.length} tone="pine" sub={`${employees.filter((e) => e.status === 'Active').length} active`} />
        <Stat label="Pending leave" value={leaves.filter((l) => l.status === 'Pending').length} tone="brass" sub={`${leaves.length} total requests`} />
        <Stat label="Open roles" value={jobs.filter((j) => !['Filled', 'Closed'].includes(j.stage)).length} tone="steel" sub="Recruitment pipeline" />
        <Stat label="CPD hours logged" value={trainings.reduce((s, t) => s + t.hours, 0)} tone="pine" sub={`${trainings.length} programmes`} />
      </div>

      <Tabs
        active={tab}
        onChange={(t) => setTab(t as typeof tab)}
        tabs={[
          { id: 'staff', label: `Staff (${employees.length})` },
          { id: 'leave', label: `Leave (${leaves.length})` },
          { id: 'recruitment', label: `Recruitment (${jobs.length})` },
          { id: 'appraisals', label: `Appraisals (${appraisals.length})` },
          { id: 'training', label: `Training (${trainings.length})` },
        ]}
      />

      {tab === 'staff' && (
        <div className="card overflow-hidden">
          {employees.length === 0 ? (
            <EmptyState icon={<IcUsers size={20} />} title="No staff records yet" body="Add employees to manage grades, leave balances, appraisals, and training history." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead><tr><th className="th">Staff №</th><th className="th">Name &amp; role</th><th className="th">Department</th><th className="th">Type &amp; grade</th><th className="th">Leave bal.</th><th className="th">Status</th></tr></thead>
                <tbody>
                  {employees.map((e) => (
                    <tr key={e.id} className="hover:bg-pine-50/40">
                      <td className="td ref text-pine-700 font-medium">{e.staffNo}</td>
                      <td className="td"><p className="font-semibold text-ink">{e.fullName}</p><p className="text-[12px] text-ink-faint">{e.jobTitle} · {e.email}</p></td>
                      <td className="td text-[12.5px] text-ink-soft">{e.departmentName}</td>
                      <td className="td text-[12.5px] text-ink-soft">{e.employmentType} · {e.grade}</td>
                      <td className="td ref text-ink">{e.annualLeaveBalance}d</td>
                      <td className="td text-[12.5px] font-medium text-ink">{e.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'leave' && (
        <div className="card overflow-hidden">
          {leaves.length === 0 ? (
            <EmptyState icon={<IcUsers size={20} />} title="No leave requests" body="Staff can log Annual, Sick, Study, Maternity/Paternity, and Compassionate leave here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead><tr><th className="th">Employee</th><th className="th">Type</th><th className="th">Dates</th><th className="th">Days</th><th className="th">Status</th><th className="th">Action</th></tr></thead>
                <tbody>
                  {leaves.map((l) => (
                    <tr key={l.id} className="hover:bg-pine-50/40">
                      <td className="td"><p className="font-semibold text-ink">{l.employeeName}</p><p className="text-[12px] text-ink-faint">{l.departmentName}{l.reliefOfficer ? ` · Relief: ${l.reliefOfficer}` : ''}</p></td>
                      <td className="td text-[12.5px] text-ink-soft">{l.leaveType}</td>
                      <td className="td text-[12.5px] text-ink-soft whitespace-nowrap">{fmtDate(l.startDate)} → {fmtDate(l.endDate)}</td>
                      <td className="td ref text-ink">{l.days}</td>
                      <td className="td text-[12.5px] font-medium text-ink">{l.status}</td>
                      <td className="td whitespace-nowrap">
                        {l.status === 'Pending' && (
                          <div className="flex gap-1.5">
                            <button type="button" className="btn-ghost btn-sm !h-7" onClick={() => { mutate((d) => { const x = d.leaveRequests.find((r) => r.id === l.id); if (x) { x.status = 'Approved'; x.decidedBy = me?.name; } }); toast('Leave approved', 'success'); }}>Approve</button>
                            <button type="button" className="btn-ghost btn-sm !h-7 !text-clay-600" onClick={() => { mutate((d) => { const x = d.leaveRequests.find((r) => r.id === l.id); if (x) { x.status = 'Declined'; x.decidedBy = me?.name; } }); toast('Leave declined', 'info'); }}>Decline</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'recruitment' && (
        <div className="card overflow-hidden">
          {jobs.length === 0 ? (
            <EmptyState icon={<IcUsers size={20} />} title="No open roles" body="Track hiring pipelines from job requisition through interview to offer." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead><tr><th className="th">Code</th><th className="th">Role</th><th className="th">Department</th><th className="th">Closing</th><th className="th">Applicants</th><th className="th">Stage</th></tr></thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id} className="hover:bg-pine-50/40">
                      <td className="td ref text-pine-700 font-medium">{j.code}</td>
                      <td className="td"><p className="font-semibold text-ink">{j.title}</p><p className="text-[12px] text-ink-faint">{j.employmentType} · {j.openings} seat{j.openings === 1 ? '' : 's'}</p></td>
                      <td className="td text-[12.5px] text-ink-soft">{j.departmentName}</td>
                      <td className="td text-[12.5px] text-ink-soft">{fmtDate(j.closingDate)}</td>
                      <td className="td ref text-ink">{j.applicantsCount}</td>
                      <td className="td">
                        <select className="input !h-7 !text-[12px] !w-auto" value={j.stage} onChange={(e) => mutate((d) => { const x = d.jobOpenings.find((r) => r.id === j.id); if (x) x.stage = e.target.value as HrJobOpening['stage']; })}>
                          {['Draft', 'Open', 'Shortlisting', 'Interviewing', 'Offer', 'Filled', 'Closed'].map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'appraisals' && (
        <div className="grid md:grid-cols-2 gap-3">
          {appraisals.length === 0 ? (
            <div className="card md:col-span-2"><EmptyState icon={<IcCheck size={20} />} title="No appraisals recorded" body="Capture review cycles, ratings, and manager feedback." /></div>
          ) : appraisals.map((a) => (
            <div key={a.id} className="card p-4 space-y-1.5">
              <div className="flex justify-between gap-2">
                <p className="font-semibold text-ink">{a.employeeName}</p>
                <span className="font-mono text-[13px] text-pine-700 font-semibold">{a.score.toFixed(1)} / 5</span>
              </div>
              <p className="text-[12px] text-ink-faint">{a.period} · {a.departmentName} · {a.status} · Reviewer: {a.reviewerName}</p>
              <p className="text-[13px] text-ink-soft pt-1">{a.summary}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'training' && (
        <div className="card overflow-hidden">
          {trainings.length === 0 ? (
            <EmptyState icon={<IcFile size={20} />} title="No training records" body="Log workshops, certifications, and CPD hours for compliance audits." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead><tr><th className="th">Programme</th><th className="th">Staff member</th><th className="th">Provider</th><th className="th">Date</th><th className="th">Hours</th><th className="th">Status</th></tr></thead>
                <tbody>
                  {trainings.map((t) => (
                    <tr key={t.id} className="hover:bg-pine-50/40">
                      <td className="td font-semibold text-ink">{t.title}</td>
                      <td className="td text-[12.5px] text-ink-soft">{t.employeeName}</td>
                      <td className="td text-[12.5px] text-ink-soft">{t.provider}</td>
                      <td className="td text-[12.5px] text-ink-soft">{fmtDate(t.date)}</td>
                      <td className="td ref text-ink">{t.hours}h</td>
                      <td className="td text-[12.5px] font-medium text-ink">{t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <Modal open={modalKind === 'staff'} onClose={() => setModalKind(null)} title="Add staff record" w="max-w-lg" footer={<><button type="button" className="btn-ghost" onClick={() => setModalKind(null)}>Cancel</button><button type="button" className="btn-primary" onClick={() => { if (!empF.fullName.trim()) return; const rec: HrEmployeeProfile = { id: eid('emp'), orgId, staffNo: `STF-${String(state.employees.length + 1).padStart(3, '0')}`, fullName: empF.fullName.trim(), jobTitle: empF.jobTitle.trim() || 'Officer', departmentName: empF.departmentName, employmentType: empF.employmentType, grade: empF.grade.trim() || 'GL 08', hireDate: empF.hireDate, email: empF.email.trim(), annualLeaveBalance: Math.max(0, Number(empF.annualLeaveBalance) || 20), status: 'Active' }; mutate((d) => { d.employees.unshift(rec); }); setModalKind(null); toast('Staff record added', 'success'); }}>Save</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Full name" req><input className="input" value={empF.fullName} onChange={(e) => setEmpF({ ...empF, fullName: e.target.value })} /></Field>
          <Field label="Job title"><input className="input" value={empF.jobTitle} onChange={(e) => setEmpF({ ...empF, jobTitle: e.target.value })} /></Field>
          <Field label="Department"><select className="input" value={empF.departmentName} onChange={(e) => setEmpF({ ...empF, departmentName: e.target.value })}>{departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}<option value="Administration">Administration</option></select></Field>
          <Field label="Employment type"><select className="input" value={empF.employmentType} onChange={(e) => setEmpF({ ...empF, employmentType: e.target.value as HrEmployeeProfile['employmentType'] })}>{['Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Grade / level"><input className="input" value={empF.grade} onChange={(e) => setEmpF({ ...empF, grade: e.target.value })} /></Field>
          <Field label="Annual leave balance (days)"><input type="number" className="input" value={empF.annualLeaveBalance} onChange={(e) => setEmpF({ ...empF, annualLeaveBalance: e.target.value })} /></Field>
          <Field label="Work email"><input type="email" className="input" value={empF.email} onChange={(e) => setEmpF({ ...empF, email: e.target.value })} /></Field>
          <Field label="Hire date"><input type="date" className="input" value={empF.hireDate} onChange={(e) => setEmpF({ ...empF, hireDate: e.target.value })} /></Field>
        </div>
      </Modal>

      <Modal open={modalKind === 'leave'} onClose={() => setModalKind(null)} title="Submit leave request" w="max-w-lg" footer={<><button type="button" className="btn-ghost" onClick={() => setModalKind(null)}>Cancel</button><button type="button" className="btn-primary" onClick={() => { if (!lvF.employeeName.trim()) return; const rec: HrLeaveRequest = { id: eid('lv'), orgId, employeeName: lvF.employeeName.trim(), departmentName: lvF.departmentName, leaveType: lvF.leaveType, startDate: lvF.startDate, endDate: lvF.endDate, days: Math.max(1, Number(lvF.days) || 1), reliefOfficer: lvF.reliefOfficer.trim() || undefined, reason: lvF.reason.trim(), status: 'Pending', createdAt: new Date().toISOString() }; mutate((d) => { d.leaveRequests.unshift(rec); }); setModalKind(null); toast('Leave request submitted', 'success'); }}>Submit</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Employee" req><input className="input" value={lvF.employeeName} onChange={(e) => setLvF({ ...lvF, employeeName: e.target.value })} /></Field>
          <Field label="Leave type"><select className="input" value={lvF.leaveType} onChange={(e) => setLvF({ ...lvF, leaveType: e.target.value as LeaveType })}>{LEAVE_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Start date"><input type="date" className="input" value={lvF.startDate} onChange={(e) => setLvF({ ...lvF, startDate: e.target.value })} /></Field>
          <Field label="End date"><input type="date" className="input" value={lvF.endDate} onChange={(e) => setLvF({ ...lvF, endDate: e.target.value })} /></Field>
          <Field label="Days"><input type="number" min={1} className="input" value={lvF.days} onChange={(e) => setLvF({ ...lvF, days: e.target.value })} /></Field>
          <Field label="Relief officer"><input className="input" value={lvF.reliefOfficer} onChange={(e) => setLvF({ ...lvF, reliefOfficer: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Notes / handover"><textarea className="textarea" rows={2} value={lvF.reason} onChange={(e) => setLvF({ ...lvF, reason: e.target.value })} /></Field></div>
        </div>
      </Modal>

      <Modal open={modalKind === 'job'} onClose={() => setModalKind(null)} title="New job opening" w="max-w-lg" footer={<><button type="button" className="btn-ghost" onClick={() => setModalKind(null)}>Cancel</button><button type="button" className="btn-primary" onClick={() => { if (!jobF.title.trim()) return; const rec: HrJobOpening = { id: eid('job'), orgId, code: `REC/${new Date().getFullYear()}/${String(state.jobOpenings.length + 1).padStart(2, '0')}`, title: jobF.title.trim(), departmentName: jobF.departmentName, employmentType: jobF.employmentType, openings: Math.max(1, Number(jobF.openings) || 1), closingDate: jobF.closingDate, applicantsCount: 0, stage: 'Open', createdAt: new Date().toISOString() }; mutate((d) => { d.jobOpenings.unshift(rec); }); setModalKind(null); toast('Job opening created', 'success'); }}>Publish</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><Field label="Role title" req><input className="input" value={jobF.title} onChange={(e) => setJobF({ ...jobF, title: e.target.value })} /></Field></div>
          <Field label="Department"><select className="input" value={jobF.departmentName} onChange={(e) => setJobF({ ...jobF, departmentName: e.target.value })}>{departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}<option value="Administration">Administration</option></select></Field>
          <Field label="Openings"><input type="number" min={1} className="input" value={jobF.openings} onChange={(e) => setJobF({ ...jobF, openings: e.target.value })} /></Field>
          <Field label="Employment type"><input className="input" value={jobF.employmentType} onChange={(e) => setJobF({ ...jobF, employmentType: e.target.value })} /></Field>
          <Field label="Closing date"><input type="date" className="input" value={jobF.closingDate} onChange={(e) => setJobF({ ...jobF, closingDate: e.target.value })} /></Field>
        </div>
      </Modal>

      <Modal open={modalKind === 'appraisal'} onClose={() => setModalKind(null)} title="Record appraisal" w="max-w-lg" footer={<><button type="button" className="btn-ghost" onClick={() => setModalKind(null)}>Cancel</button><button type="button" className="btn-primary" onClick={() => { if (!aprF.employeeName.trim()) return; const rec: HrAppraisalRecord = { id: eid('apr'), orgId, employeeName: aprF.employeeName.trim(), departmentName: aprF.departmentName, period: aprF.period, reviewerName: me?.name ?? 'Reviewer', score: Math.min(5, Math.max(1, Number(aprF.score) || 3)), summary: aprF.summary.trim(), status: 'Manager review', createdAt: new Date().toISOString() }; mutate((d) => { d.appraisals.unshift(rec); }); setModalKind(null); toast('Appraisal saved', 'success'); }}>Save</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Employee" req><input className="input" value={aprF.employeeName} onChange={(e) => setAprF({ ...aprF, employeeName: e.target.value })} /></Field>
          <Field label="Period"><input className="input" value={aprF.period} onChange={(e) => setAprF({ ...aprF, period: e.target.value })} /></Field>
          <Field label="Department"><select className="input" value={aprF.departmentName} onChange={(e) => setAprF({ ...aprF, departmentName: e.target.value })}>{departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}<option value="Administration">Administration</option></select></Field>
          <Field label="Score (1–5)"><input type="number" min={1} max={5} step={0.5} className="input" value={aprF.score} onChange={(e) => setAprF({ ...aprF, score: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Evaluation summary"><textarea className="textarea" rows={3} value={aprF.summary} onChange={(e) => setAprF({ ...aprF, summary: e.target.value })} /></Field></div>
        </div>
      </Modal>

      <Modal open={modalKind === 'training'} onClose={() => setModalKind(null)} title="Log training / CPD" w="max-w-lg" footer={<><button type="button" className="btn-ghost" onClick={() => setModalKind(null)}>Cancel</button><button type="button" className="btn-primary" onClick={() => { if (!trnF.title.trim()) return; const rec: HrTrainingRecord = { id: eid('trn'), orgId, title: trnF.title.trim(), provider: trnF.provider.trim() || 'Internal', employeeName: trnF.employeeName.trim() || me?.name || 'Staff', date: trnF.date, hours: Math.max(0.5, Number(trnF.hours) || 1), status: 'Planned', createdAt: new Date().toISOString() }; mutate((d) => { d.trainings.unshift(rec); }); setModalKind(null); toast('Training logged', 'success'); }}>Save</button></>}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><Field label="Programme title" req><input className="input" value={trnF.title} onChange={(e) => setTrnF({ ...trnF, title: e.target.value })} /></Field></div>
          <Field label="Provider"><input className="input" value={trnF.provider} onChange={(e) => setTrnF({ ...trnF, provider: e.target.value })} /></Field>
          <Field label="Staff member"><input className="input" value={trnF.employeeName} onChange={(e) => setTrnF({ ...trnF, employeeName: e.target.value })} /></Field>
          <Field label="Date"><input type="date" className="input" value={trnF.date} onChange={(e) => setTrnF({ ...trnF, date: e.target.value })} /></Field>
          <Field label="Hours"><input type="number" min={0.5} step={0.5} className="input" value={trnF.hours} onChange={(e) => setTrnF({ ...trnF, hours: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
