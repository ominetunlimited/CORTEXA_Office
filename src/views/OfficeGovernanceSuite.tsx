import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal, Tabs } from '../components/ui';
import { IcPlus, IcSearch, IcCheck } from '../components/icons';
import { cx } from '../lib/utils';
import {
  OFFICE_OPS_EVENT,
  exportOpsCsv,
  fmtMoney,
  loadOfficeOps,
  saveOfficeOps,
  type ComplianceFiling,
  type ExpenseClaim,
  type HelpdeskTicket,
  type IncidentEntry,
  type OfficeOpsState,
  type RiskEntry,
  type ServiceCase,
  type TravelRequest,
} from '../lib/office-ops-modules';

function useOpsState() {
  const { me, toast } = useStore();
  const orgId = me?.orgId;
  const [state, setState] = useState<OfficeOpsState>(() => loadOfficeOps(orgId));
  useEffect(() => {
    setState(loadOfficeOps(orgId));
    const sync = () => setState(loadOfficeOps(orgId));
    window.addEventListener(OFFICE_OPS_EVENT, sync);
    return () => window.removeEventListener(OFFICE_OPS_EVENT, sync);
  }, [orgId]);
  const update = (next: OfficeOpsState, msg?: string) => {
    setState(next);
    saveOfficeOps(orgId, next);
    if (msg) toast(msg, 'success');
  };
  return { state, update, me };
}

function Kpi({ label, value, tone }: { label: string; value: string | number; tone?: 'pine' | 'clay' | 'brass' }) {
  return (
    <div className="card p-4">
      <p className="text-[11px] font-medium text-ink-faint">{label}</p>
      <p className={cx('font-display font-bold text-[22px] tabular-nums mt-1', tone === 'pine' ? 'text-pine-600' : tone === 'clay' ? 'text-clay-600' : tone === 'brass' ? 'text-brass-600' : 'text-ink')}>
        {value}
      </p>
    </div>
  );
}

/* ── 5. Internal Helpdesk & Service Tickets ───────────────────────────── */
export function HelpdeskView() {
  const { state, update, me } = useOpsState();
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);

  const open = state.helpdesk.filter((t) => !['Resolved', 'Closed'].includes(t.status)).length;
  const urgent = state.helpdesk.filter((t) => ['Urgent', 'Critical'].includes(t.priority) && t.status !== 'Closed').length;
  const list = state.helpdesk.filter((t) => !q.trim() || [t.ref, t.subject, t.category, t.requester, t.assignee].some((s) => s.toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Internal Support</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Helpdesk &amp; Requests</h1>
        </div>
        <button type="button" className="btn-primary btn-sm" onClick={() => setNewOpen(true)}><IcPlus size={13} /> New ticket</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Open tickets" value={open} tone={open > 0 ? 'brass' : 'pine'} />
        <Kpi label="Urgent / Critical" value={urgent} tone={urgent > 0 ? 'clay' : undefined} />
        <Kpi label="Resolved" value={state.helpdesk.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length} tone="pine" />
        <Kpi label="Total logged" value={state.helpdesk.length} />
      </div>

      <div className="relative w-full sm:w-72">
        <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
        <input className="input pl-9" placeholder="Search tickets…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card divide-y divide-line-soft overflow-hidden">
        {list.map((t) => (
          <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-ink">{t.subject} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {t.ref}</span></p>
              <p className="text-[12px] text-ink-soft">{t.category} · {t.priority} · From {t.requester} → {t.assignee} · SLA due {t.slaDue}</p>
            </div>
            <select
              className="input !w-auto min-w-[138px]"
              aria-label={`Status for ${t.ref}`}
              value={t.status}
              onChange={(e) => update({ ...state, helpdesk: state.helpdesk.map((x) => (x.id === t.id ? { ...x, status: e.target.value as HelpdeskTicket['status'] } : x)) }, `${t.ref} updated`)}
            >
              <option>Open</option><option>In Progress</option><option>Waiting</option><option>Resolved</option><option>Closed</option>
            </select>
          </div>
        ))}
      </div>

      {newOpen && (
        <NewTicketModal
          requesterDefault={me?.name ?? 'Staff'}
          nextRef={`HD-${new Date().getFullYear()}-${String(31 + state.helpdesk.length + 1).padStart(3, '0')}`}
          onClose={() => setNewOpen(false)}
          onSave={(t) => { update({ ...state, helpdesk: [t, ...state.helpdesk] }, `${t.ref} submitted`); setNewOpen(false); }}
        />
      )}
    </div>
  );
}

function NewTicketModal({ requesterDefault, nextRef, onClose, onSave }: { requesterDefault: string; nextRef: string; onClose: () => void; onSave: (t: HelpdeskTicket) => void }) {
  const [category, setCategory] = useState<HelpdeskTicket['category']>('IT Support');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<HelpdeskTicket['priority']>('Normal');
  const [assignee, setAssignee] = useState('IT Support Desk');
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Submit helpdesk ticket" subtitle={nextRef} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!subject.trim()} onClick={() => onSave({ id: `hd_${Date.now()}`, ref: nextRef, category, subject: subject.trim(), description: description.trim(), requester: requesterDefault, assignee, priority, slaDue: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), status: 'Open', createdAt: new Date().toISOString().slice(0, 10) })}>Submit</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Team / Category"><select className="input" value={category} onChange={(e) => setCategory(e.target.value as HelpdeskTicket['category'])}><option>IT Support</option><option>Facilities</option><option>HR Query</option><option>Finance</option><option>Registry</option><option>Access &amp; Security</option></select></Field>
          <Field label="Priority"><select className="input" value={priority} onChange={(e) => setPriority(e.target.value as HelpdeskTicket['priority'])}><option>Normal</option><option>High</option><option>Urgent</option><option>Critical</option></select></Field>
        </div>
        <Field label="Subject" req><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Details"><textarea rows={3} className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Assign to"><input className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ── 6. Travel Requests & Expense Claims ──────────────────────────────── */
export function TravelView() {
  const { state, update, me } = useOpsState();
  const [tab, setTab] = useState<'travel' | 'expenses'>('travel');
  const [trvOpen, setTrvOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);

  const trvBudget = state.travelRequests.reduce((s, t) => s + t.estimatedBudget, 0);
  const expTotal = state.expenseClaims.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Mobility &amp; Reimbursements</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Travel &amp; Expenses</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setExpOpen(true)}><IcPlus size={13} /> Submit expense</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setTrvOpen(true)}><IcPlus size={13} /> Request travel</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Travel requests" value={state.travelRequests.length} />
        <Kpi label="Planned travel budget" value={fmtMoney(trvBudget)} />
        <Kpi label="Expense claims" value={state.expenseClaims.length} />
        <Kpi label="Claims total" value={fmtMoney(expTotal)} />
      </div>

      <Tabs active={tab} onChange={(id) => setTab(id as typeof tab)} tabs={[
        { id: 'travel', label: 'Travel Requests', count: state.travelRequests.length },
        { id: 'expenses', label: 'Expense Claims', count: state.expenseClaims.length },
      ]} />

      {tab === 'travel' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.travelRequests.map((t) => (
            <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{t.destination} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {t.ref}</span></p>
                <p className="text-[12px] text-ink-soft">{t.staffName} · {t.department} · {t.departDate} → {t.returnDate} · {t.mode} · {fmtMoney(t.estimatedBudget)}</p>
              </div>
              <div className="flex items-center gap-2">
                {t.status === 'Pending' ? (
                  <>
                    <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, travelRequests: state.travelRequests.map((x) => (x.id === t.id ? { ...x, status: 'Approved' } : x)) }, `${t.ref} approved`)}>Approve</button>
                    <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => update({ ...state, travelRequests: state.travelRequests.map((x) => (x.id === t.id ? { ...x, status: 'Rejected' } : x)) }, `${t.ref} rejected`)}>Reject</button>
                  </>
                ) : <span className={cx('text-[12px] font-medium', t.status === 'Approved' ? 'text-pine-600' : 'text-clay-600')}>{t.status}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'expenses' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.expenseClaims.map((ex) => (
            <div key={ex.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{ex.description} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {ex.ref}</span></p>
                <p className="text-[12px] text-ink-soft">{ex.staffName} · {ex.category} · Receipt: {ex.receiptRef} · {ex.date} · <strong>{fmtMoney(ex.amount)}</strong></p>
              </div>
              <div className="flex items-center gap-2">
                {ex.status === 'Submitted' && (
                  <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, expenseClaims: state.expenseClaims.map((x) => (x.id === ex.id ? { ...x, status: 'Approved' } : x)) }, `${ex.ref} approved`)}>Approve</button>
                )}
                {ex.status === 'Approved' && (
                  <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, expenseClaims: state.expenseClaims.map((x) => (x.id === ex.id ? { ...x, status: 'Reimbursed' } : x)) }, `${ex.ref} reimbursed`)}>Mark reimbursed</button>
                )}
                <span className="text-[12px] font-medium text-ink-soft">{ex.status}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {trvOpen && <NewTravelModal defaultName={me?.name ?? 'Staff'} nextRef={`TRV-${new Date().getFullYear()}-${String(4 + state.travelRequests.length + 1).padStart(3, '0')}`} onClose={() => setTrvOpen(false)} onSave={(t) => { update({ ...state, travelRequests: [t, ...state.travelRequests] }, 'Travel request submitted'); setTrvOpen(false); }} />}
      {expOpen && <NewExpenseModal defaultName={me?.name ?? 'Staff'} nextRef={`EXP-${new Date().getFullYear()}-${String(9 + state.expenseClaims.length + 1).padStart(3, '0')}`} onClose={() => setExpOpen(false)} onSave={(e) => { update({ ...state, expenseClaims: [e, ...state.expenseClaims] }, 'Expense claim submitted'); setExpOpen(false); }} />}
    </div>
  );
}

function NewTravelModal({ defaultName, nextRef, onClose, onSave }: { defaultName: string; nextRef: string; onClose: () => void; onSave: (t: TravelRequest) => void }) {
  const [destination, setDestination] = useState('');
  const [purpose, setPurpose] = useState('');
  const [departDate, setDepartDate] = useState(new Date().toISOString().slice(0, 10));
  const [returnDate, setReturnDate] = useState(new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10));
  const [mode, setMode] = useState<TravelRequest['mode']>('Flight');
  const [budget, setBudget] = useState(150000);
  return (
    <Modal open onClose={onClose} w="max-w-md" title="New travel request" subtitle={nextRef} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!destination.trim()} onClick={() => onSave({ id: `tv_${Date.now()}`, ref: nextRef, staffName: defaultName, department: 'Operations', destination: destination.trim(), purpose: purpose.trim() || 'Official assignment', departDate, returnDate, mode, estimatedBudget: Math.max(0, budget), status: 'Pending' })}>Submit request</button></>}>
      <div className="space-y-3">
        <Field label="Destination" req><input className="input" value={destination} onChange={(e) => setDestination(e.target.value)} /></Field>
        <Field label="Purpose"><input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Depart"><input type="date" className="input" value={departDate} onChange={(e) => setDepartDate(e.target.value)} /></Field>
          <Field label="Return"><input type="date" className="input" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Transport mode"><select className="input" value={mode} onChange={(e) => setMode(e.target.value as TravelRequest['mode'])}><option>Flight</option><option>Road / Fleet</option><option>Rail</option><option>Mixed</option></select></Field>
          <Field label="Estimated budget"><input type="number" min={0} className="input" value={budget} onChange={(e) => setBudget(Number(e.target.value) || 0)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function NewExpenseModal({ defaultName, nextRef, onClose, onSave }: { defaultName: string; nextRef: string; onClose: () => void; onSave: (e: ExpenseClaim) => void }) {
  const [category, setCategory] = useState<ExpenseClaim['category']>('Transport');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [receiptRef, setReceiptRef] = useState('');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Submit expense claim" subtitle={nextRef} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!description.trim() || amount <= 0} onClick={() => onSave({ id: `ex_${Date.now()}`, ref: nextRef, staffName: defaultName, category, description: description.trim(), amount, receiptRef: receiptRef.trim() || 'PENDING', date: new Date().toISOString().slice(0, 10), status: 'Submitted' })}>Submit claim</button></>}>
      <div className="space-y-3">
        <Field label="Category"><select className="input" value={category} onChange={(e) => setCategory(e.target.value as ExpenseClaim['category'])}><option>Transport</option><option>Accommodation</option><option>Meals &amp; Per Diem</option><option>Field Operations</option><option>Communications</option><option>Other</option></select></Field>
        <Field label="Description" req><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" req><input type="number" min={0} className="input" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} /></Field>
          <Field label="Receipt ref"><input className="input font-mono" value={receiptRef} onChange={(e) => setReceiptRef(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

/* ── 7. Compliance, Risk, HSE Incidents & Policies ────────────────────── */
export function ComplianceView() {
  const { state, update } = useOpsState();
  const [tab, setTab] = useState<'filings' | 'risks' | 'incidents' | 'policies'>('filings');
  const [filingOpen, setFilingOpen] = useState(false);
  const [riskOpen, setRiskOpen] = useState(false);
  const [incOpen, setIncOpen] = useState(false);

  const overdue = state.filings.filter((f) => f.status === 'Overdue').length;
  const highRisks = state.risks.filter((r) => r.likelihood * r.impact >= 12 && r.status === 'Active').length;
  const openInc = state.incidents.filter((i) => i.status !== 'Closed').length;

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">GRC &amp; HSE</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Compliance, Risk &amp; Safety</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === 'filings' && <button type="button" className="btn-primary btn-sm" onClick={() => setFilingOpen(true)}><IcPlus size={13} /> Add filing</button>}
          {tab === 'risks' && <button type="button" className="btn-primary btn-sm" onClick={() => setRiskOpen(true)}><IcPlus size={13} /> Add risk</button>}
          {tab === 'incidents' && <button type="button" className="btn-primary btn-sm" onClick={() => setIncOpen(true)}><IcPlus size={13} /> Report incident</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Overdue filings" value={overdue} tone={overdue > 0 ? 'clay' : 'pine'} />
        <Kpi label="High active risks" value={highRisks} tone={highRisks > 0 ? 'brass' : 'pine'} />
        <Kpi label="Open HSE incidents" value={openInc} tone={openInc > 0 ? 'brass' : undefined} />
        <Kpi label="Active policies" value={state.policies.length} />
      </div>

      <Tabs active={tab} onChange={(id) => setTab(id as typeof tab)} tabs={[
        { id: 'filings', label: 'Regulatory Filings', count: state.filings.length },
        { id: 'risks', label: 'Risk Register', count: state.risks.length },
        { id: 'incidents', label: 'HSE & Incidents', count: state.incidents.length },
        { id: 'policies', label: 'Policies & SOPs', count: state.policies.length },
      ]} />

      {tab === 'filings' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.filings.map((f) => (
            <div key={f.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{f.title} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {f.ref}</span></p>
                <p className="text-[12px] text-ink-soft">{f.authority} · {f.category} · Due {f.dueDate} · Owner: {f.owner}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={cx('text-[12px] font-medium', f.status === 'Filed' ? 'text-pine-600' : f.status === 'Overdue' ? 'text-clay-600' : 'text-ink-soft')}>{f.status}</span>
                {f.status !== 'Filed' && <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, filings: state.filings.map((x) => (x.id === f.id ? { ...x, status: 'Filed' } : x)) }, `${f.ref} marked filed`)}><IcCheck size={13} /> Mark filed</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'risks' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.risks.map((r) => {
            const score = r.likelihood * r.impact;
            return (
              <div key={r.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-ink">{r.title} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {r.ref} · Score {score}/25</span></p>
                  <p className="text-[12px] text-ink-soft mt-0.5">{r.category} · L{r.likelihood} × I{r.impact} · Owner: {r.owner}</p>
                  <p className="text-[12px] text-ink-faint mt-1">Mitigation: {r.mitigation}</p>
                </div>
                <select className="input !w-auto" value={r.status} onChange={(e) => update({ ...state, risks: state.risks.map((x) => (x.id === r.id ? { ...x, status: e.target.value as RiskEntry['status'] } : x)) }, `${r.ref} updated`)}>
                  <option>Active</option><option>Mitigated</option><option>Accepted</option>
                </select>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'incidents' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.incidents.map((i) => (
            <div key={i.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{i.title} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {i.ref}</span></p>
                <p className="text-[12px] text-ink-soft">{i.type} · {i.severity} · {i.location} · {i.date}</p>
                <p className="text-[12px] text-ink-faint mt-0.5">{i.actionTaken}</p>
              </div>
              {i.status !== 'Closed' ? <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, incidents: state.incidents.map((x) => (x.id === i.id ? { ...x, status: 'Closed' } : x)) }, `${i.ref} closed`)}>Close</button> : <span className="text-[12px] font-medium text-pine-600">Closed</span>}
            </div>
          ))}
        </div>
      )}

      {tab === 'policies' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.policies.map((p) => (
            <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{p.title} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {p.code} · {p.version}</span></p>
                <p className="text-[12px] text-ink-soft">Owner: {p.owner} · Next review: {p.reviewDate}</p>
              </div>
              <span className="font-mono text-[12px] text-pine-600">{p.acknowledgedCount}/{p.totalStaff} signed</span>
            </div>
          ))}
        </div>
      )}

      {filingOpen && <NewFilingModal nextRef={`CMP-${String(state.filings.length + 1).padStart(3, '0')}`} onClose={() => setFilingOpen(false)} onSave={(f) => { update({ ...state, filings: [f, ...state.filings] }, 'Filing added'); setFilingOpen(false); }} />}
      {riskOpen && <NewRiskModal nextRef={`RSK-${String(state.risks.length + 1).padStart(3, '0')}`} onClose={() => setRiskOpen(false)} onSave={(r) => { update({ ...state, risks: [r, ...state.risks] }, 'Risk added'); setRiskOpen(false); }} />}
      {incOpen && <NewIncidentModal nextRef={`INC-${new Date().getFullYear()}-${String(state.incidents.length + 3).padStart(3, '0')}`} onClose={() => setIncOpen(false)} onSave={(i) => { update({ ...state, incidents: [i, ...state.incidents] }, 'Incident reported'); setIncOpen(false); }} />}
    </div>
  );
}

function NewFilingModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (f: ComplianceFiling) => void }) {
  const [title, setTitle] = useState(''); const [authority, setAuthority] = useState(''); const [dueDate, setDueDate] = useState(new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10)); const [owner, setOwner] = useState('Compliance Officer');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Add compliance filing" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!title.trim()} onClick={() => onSave({ id: `fl_${Date.now()}`, ref: nextRef, title: title.trim(), authority: authority.trim() || 'Regulator', category: 'Tax & Statutory', dueDate, owner, status: 'Upcoming' })}>Save</button></>}>
      <div className="space-y-3">
        <Field label="Filing title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Authority"><input className="input" value={authority} onChange={(e) => setAuthority(e.target.value)} /></Field>
        <Field label="Due date"><input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        <Field label="Owner"><input className="input" value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function NewRiskModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (r: RiskEntry) => void }) {
  const [title, setTitle] = useState(''); const [likelihood, setLikelihood] = useState<RiskEntry['likelihood']>(3); const [impact, setImpact] = useState<RiskEntry['impact']>(3); const [mitigation, setMitigation] = useState('');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Register risk" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!title.trim()} onClick={() => onSave({ id: `rk_${Date.now()}`, ref: nextRef, title: title.trim(), category: 'Operational', likelihood, impact, owner: 'Risk Owner', mitigation: mitigation.trim() || 'Monitor monthly', status: 'Active' })}>Save</button></>}>
      <div className="space-y-3">
        <Field label="Risk title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Likelihood (1-5)"><input type="number" min={1} max={5} className="input" value={likelihood} onChange={(e) => setLikelihood(Math.min(5, Math.max(1, Number(e.target.value) || 1)) as RiskEntry['likelihood'])} /></Field>
          <Field label="Impact (1-5)"><input type="number" min={1} max={5} className="input" value={impact} onChange={(e) => setImpact(Math.min(5, Math.max(1, Number(e.target.value) || 1)) as RiskEntry['impact'])} /></Field>
        </div>
        <Field label="Mitigation plan"><textarea rows={2} className="input" value={mitigation} onChange={(e) => setMitigation(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function NewIncidentModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (i: IncidentEntry) => void }) {
  const [title, setTitle] = useState(''); const [location, setLocation] = useState(''); const [severity, setSeverity] = useState<IncidentEntry['severity']>('Low'); const [actionTaken, setActionTaken] = useState('');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Report HSE / security incident" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!title.trim()} onClick={() => onSave({ id: `inc_${Date.now()}`, ref: nextRef, title: title.trim(), type: 'Safety / HSE', location: location.trim() || 'Main Office', severity, reportedBy: 'Staff', date: new Date().toISOString().slice(0, 10), actionTaken: actionTaken.trim() || 'Logged for review', status: 'Open' })}>Report</button></>}>
      <div className="space-y-3">
        <Field label="Summary" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Location"><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
          <Field label="Severity"><select className="input" value={severity} onChange={(e) => setSeverity(e.target.value as IncidentEntry['severity'])}><option>Low</option><option>Moderate</option><option>High</option><option>Critical</option></select></Field>
        </div>
        <Field label="Immediate action taken"><textarea rows={2} className="input" value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ── 8. Payroll Prep & Attendance Liaison ─────────────────────────────── */
export function PayrollView() {
  const { state, update } = useOpsState();
  const doneSteps = state.payrollChecklist.filter((c) => c.done).length;
  const gross = state.payrollEntries.reduce((s, e) => s + e.basePay + e.allowances, 0);
  const net = state.payrollEntries.reduce((s, e) => s + e.basePay + e.allowances - e.deductions, 0);

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Pre-Payroll Liaison · {state.payrollMonth}</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Payroll Prep &amp; Attendance</h1>
        </div>
        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => exportOpsCsv(`payroll-prep-${state.payrollMonth}.csv`, ['Staff No', 'Name', 'Department', 'Days Worked', 'OT Hours', 'Unpaid Leave', 'Base Pay', 'Allowances', 'Deductions', 'Est Net', 'Status'], state.payrollEntries.map((e) => [e.staffNo, e.staffName, e.department, e.daysWorked, e.overtimeHours, e.leaveDaysUnpaid, e.basePay, e.allowances, e.deductions, e.basePay + e.allowances - e.deductions, e.status]))}
        >
          Export schedule (CSV)
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Checklist progress" value={`${doneSteps}/${state.payrollChecklist.length}`} tone={doneSteps === state.payrollChecklist.length ? 'pine' : 'brass'} />
        <Kpi label="Gross payroll prep" value={fmtMoney(gross)} />
        <Kpi label="Estimated net total" value={fmtMoney(net)} tone="pine" />
        <Kpi label="Staff in cycle" value={state.payrollEntries.length} />
      </div>

      <div className="grid lg:grid-cols-[0.9fr_1.4fr] gap-4 items-start">
        <div className="card p-5 space-y-3">
          <h3 className="font-display font-bold text-[14.5px] text-ink">Monthly sign-off checklist</h3>
          <div className="space-y-2.5">
            {state.payrollChecklist.map((c) => (
              <label key={c.id} className="flex items-start gap-2.5 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={c.done}
                  className="mt-0.5 accent-pine-600"
                  onChange={() => update({ ...state, payrollChecklist: state.payrollChecklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })}
                />
                <span className={c.done ? 'line-through text-ink-faint' : 'text-ink'}>{c.label}</span>
              </label>
            ))}
          </div>
          <p className="text-[11px] text-ink-faint pt-2 border-t border-line-soft">
            Prepares verified inputs for hand-off to Finance or your bank disbursement platform.
          </p>
        </div>

        <div className="card overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="bg-surface-elevated/55 text-[10.5px] font-mono uppercase tracking-[0.08em] text-ink-faint border-b border-line-soft">
              <tr>
                <th className="px-4 py-2.5">Staff</th>
                <th className="px-4 py-2.5">Attendance</th>
                <th className="px-4 py-2.5">Est. Net</th>
                <th className="px-4 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {state.payrollEntries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{e.staffName}</p>
                    <p className="text-[11px] font-mono text-ink-faint">{e.staffNo} · {e.department}</p>
                  </td>
                  <td className="px-4 py-3 text-[12px] text-ink-soft">{e.daysWorked}d · {e.overtimeHours}h OT · {e.leaveDaysUnpaid}d unpaid</td>
                  <td className="px-4 py-3 font-mono font-semibold text-ink">{fmtMoney(e.basePay + e.allowances - e.deductions)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      className={cx('btn-ghost btn-sm', e.status !== 'Draft' && '!text-pine-600')}
                      onClick={() => update({ ...state, payrollEntries: state.payrollEntries.map((x) => (x.id === e.id ? { ...x, status: x.status === 'Draft' ? 'Verified' : 'Ready for Finance' } : x)) }, `${e.staffName} updated`)}
                    >
                      {e.status}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ── 9. Client / Citizen Service Desk (311 / CRM / Permits) ───────────── */
export function ServiceDeskView() {
  const { state, update } = useOpsState();
  const [newOpen, setNewOpen] = useState(false);
  const [q, setQ] = useState('');

  const list = state.serviceCases.filter((c) => !q.trim() || [c.ref, c.subject, c.requesterName, c.caseType, c.assignedUnit].some((s) => s.toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">External Stakeholders</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Service Desk &amp; Inquiries</h1>
        </div>
        <button type="button" className="btn-primary btn-sm" onClick={() => setNewOpen(true)}><IcPlus size={13} /> Log case</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Open cases" value={state.serviceCases.filter((c) => !['Resolved', 'Closed'].includes(c.status)).length} tone="brass" />
        <Kpi label="Permits & licences" value={state.serviceCases.filter((c) => c.caseType === 'Permit / License').length} />
        <Kpi label="Complaints / grievances" value={state.serviceCases.filter((c) => c.caseType === 'Complaint / Grievance').length} />
        <Kpi label="Resolved / closed" value={state.serviceCases.filter((c) => ['Resolved', 'Closed'].includes(c.status)).length} tone="pine" />
      </div>

      <div className="relative w-full sm:w-72">
        <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
        <input className="input pl-9" placeholder="Search cases, requester…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card divide-y divide-line-soft overflow-hidden">
        {list.map((c) => (
          <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-ink">{c.subject} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {c.ref}</span></p>
              <p className="text-[12px] text-ink-soft">{c.caseType} · {c.channel} · {c.requesterName} ({c.contact}) → {c.assignedUnit} · SLA {c.slaDue}</p>
            </div>
            <select className="input !w-auto min-w-[140px]" value={c.status} onChange={(e) => update({ ...state, serviceCases: state.serviceCases.map((x) => (x.id === c.id ? { ...x, status: e.target.value as ServiceCase['status'] } : x)) }, `${c.ref} updated`)}>
              <option>New</option><option>In Review</option><option>Awaiting Client</option><option>Resolved</option><option>Closed</option>
            </select>
          </div>
        ))}
      </div>

      {newOpen && <NewServiceCaseModal nextRef={`CAS-${new Date().getFullYear()}-${String(19 + state.serviceCases.length + 1).padStart(3, '0')}`} onClose={() => setNewOpen(false)} onSave={(c) => { update({ ...state, serviceCases: [c, ...state.serviceCases] }, `${c.ref} logged`); setNewOpen(false); }} />}
    </div>
  );
}

function NewServiceCaseModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (c: ServiceCase) => void }) {
  const [caseType, setCaseType] = useState<ServiceCase['caseType']>('Inquiry');
  const [channel, setChannel] = useState<ServiceCase['channel']>('Walk-in');
  const [subject, setSubject] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [contact, setContact] = useState('');
  const [assignedUnit, setAssignedUnit] = useState('Registry');
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Log client / citizen case" subtitle={nextRef} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!subject.trim() || !requesterName.trim()} onClick={() => onSave({ id: `sc_${Date.now()}`, ref: nextRef, channel, caseType, subject: subject.trim(), requesterName: requesterName.trim(), contact: contact.trim() || 'Not provided', assignedUnit, priority: 'Normal', slaDue: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10), status: 'New', createdAt: new Date().toISOString().slice(0, 10) })}>Log case</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Case type"><select className="input" value={caseType} onChange={(e) => setCaseType(e.target.value as ServiceCase['caseType'])}><option>Inquiry</option><option>Complaint / Grievance</option><option>Permit / License</option><option>Service Request</option><option>Client Account</option><option>Escalation</option></select></Field>
          <Field label="Channel"><select className="input" value={channel} onChange={(e) => setChannel(e.target.value as ServiceCase['channel'])}><option>Walk-in</option><option>Phone</option><option>Email</option><option>Portal</option><option>Letter</option></select></Field>
        </div>
        <Field label="Subject" req><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Requester name" req><input className="input" value={requesterName} onChange={(e) => setRequesterName(e.target.value)} /></Field>
          <Field label="Phone / Email"><input className="input" value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
        </div>
        <Field label="Assigned unit"><input className="input" value={assignedUnit} onChange={(e) => setAssignedUnit(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
