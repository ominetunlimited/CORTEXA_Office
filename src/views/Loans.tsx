/* Asset loans and custody: staff request to take items out, an administrator or secretary approves, hands over,
   records the return with its condition, edits, or marks the item lost. */
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Chip, EmptyState, Modal, Field, Seg, Avatar } from '../components/ui';
import { dateOnly, fmtDate } from '../lib/utils';
import type { AssetLoan, LoanableAsset, LoanStatus } from '../lib/types';
import { IcPlus, IcColumns } from '../components/icons';

const LMETA: Record<LoanStatus | 'Overdue', { chip: string; dot: string }> = {
  Requested: { chip: 'bg-brass-100 text-brass-700', dot: 'bg-brass-500' },
  Approved: { chip: 'bg-steel-100 text-steel-700', dot: 'bg-steel-500' },
  Rejected: { chip: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500' },
  Out: { chip: 'bg-pine-50 text-pine-700', dot: 'bg-pine-600' },
  Returned: { chip: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600' },
  Lost: { chip: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500' },
  Cancelled: { chip: 'bg-line-soft text-ink-faint', dot: 'bg-ink-faint' },
  Overdue: { chip: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500' },
};
const CONDITIONS = ['New', 'Good', 'Fair', 'Worn', 'Damaged'];
export const isOverdue = (l: AssetLoan) => l.status === 'Out' && !!l.expectedReturn && l.expectedReturn < dateOnly(0);

type View = 'mine' | 'queue' | 'out' | 'all';

export function LoansPanel() {
  const { db, me, users, canUser, requestLoan, decideLoan, handOverLoan, returnLoan, markLoanLost, cancelLoan, editLoan, loanableAssets } = useStore();
  const approver = canUser('approveLoans');
  const [view, setView] = useState<View>(approver ? 'queue' : 'mine');
  const [form, setForm] = useState<'new' | null>(null);
  const [act, setAct] = useState<{ kind: 'decline' | 'handover' | 'return' | 'lost' | 'edit'; loan: AssetLoan } | null>(null);
  const [show, setShow] = useState<string | null>(null);

  const all = useMemo(() => (db.assetLoans ?? []).filter((l) => l.orgId === me?.orgId), [db.assetLoans, me]);
  const mine = all.filter((l) => l.borrowerId === me?.id || l.requestedBy === me?.id);
  const queue = all.filter((l) => ['Requested', 'Approved'].includes(l.status));
  const out = all.filter((l) => l.status === 'Out');
  const list = view === 'mine' ? mine : view === 'queue' ? queue : view === 'out' ? out : all;
  const overdue = out.filter(isOverdue).length;
  const name = (id?: string) => users.find((u) => u.id === id)?.name ?? 'Unknown';

  return (
    <div>
      <div className="card p-3 mb-4 flex flex-wrap items-center gap-2">
        <Seg<View> value={view} onChange={setView} options={[
          { v: 'mine', label: `My loans (${mine.length})` },
          ...(approver ? [{ v: 'queue' as View, label: `To action (${queue.length})` }] : []),
          { v: 'out', label: `Out now (${out.length})` },
          ...(approver || canUser('finance') || canUser('viewAudit') ? [{ v: 'all' as View, label: `All (${all.length})` }] : []),
        ]} />
        {overdue > 0 && <span className="chip bg-clay-100 text-clay-700"><span className="dot bg-clay-500" />{overdue} overdue</span>}
        <button className="btn-primary ml-auto" onClick={() => setForm('new')}><IcPlus size={14} /> Request to take out</button>
      </div>

      <div className="space-y-3">
        {list.length === 0 && <div className="card"><EmptyState icon={<IcColumns size={20} />} title={view === 'queue' ? 'Nothing waiting for you' : 'No loans here'}
          body="When staff take equipment, tools or materials out of the office, the request, hand-off and return are recorded here." /></div>}
        {list.map((l) => {
          const od = isOverdue(l);
          const open = show === l.id;
          const mineLoan = l.borrowerId === me?.id || l.requestedBy === me?.id;
          return (
            <div key={l.id} className="card p-4" data-loan={l.loanRef}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display font-bold text-[14.5px] text-ink leading-snug">{l.itemName}{l.quantity > 1 && <span className="text-ink-soft font-semibold"> × {l.quantity}</span>}</p>
                  <p className="ref text-pine-700 text-[11px] mt-0.5">{l.loanRef}{l.serial ? ` · SN ${l.serial}` : ''}</p>
                </div>
                <Chip meta={{ label: od ? 'Overdue' : l.status, ...LMETA[od ? 'Overdue' : l.status] }} />
              </div>
              <div className="mt-2.5 grid sm:grid-cols-2 xl:grid-cols-4 gap-x-4 gap-y-1 text-[11.5px] text-ink-soft">
                <p className="flex items-center gap-1.5"><Avatar name={name(l.borrowerId)} color={users.find((u) => u.id === l.borrowerId)?.color ?? '#5b6b8a'} size={18} />{name(l.borrowerId)}</p>
                <p>Hand-off <span className="font-semibold text-ink">{l.handOffDate ? fmtDate(l.handOffDate) : 'not set'}</span></p>
                <p>Due back <span className={od ? 'font-semibold text-clay-700' : 'font-semibold text-ink'}>{l.expectedReturn ? fmtDate(l.expectedReturn) : 'not set'}</span></p>
                <p>Condition out <span className="font-semibold text-ink">{l.conditionOut || 'not recorded'}</span></p>
                {l.destination && <p>Going to <span className="font-semibold text-ink">{l.destination}</span></p>}
                {l.status === 'Out' && l.quantity > 1 && <p>Returned <span className="font-semibold text-ink">{l.returnedQuantity} of {l.quantity}</span></p>}
                {l.returnedOn && <p>Returned <span className="font-semibold text-ink">{fmtDate(l.returnedOn)}</span></p>}
                {l.conditionIn && <p>Condition in <span className="font-semibold text-ink">{l.conditionIn}</span></p>}
              </div>
              {l.purpose && <p className="mt-2 text-[12px] text-ink-soft">{l.purpose}</p>}
              {open && (
                <div className="mt-2 text-[11.5px] text-ink-soft space-y-0.5">
                  {l.decidedBy && <p>Decided by {name(l.decidedBy)}{l.decisionNote ? `: ${l.decisionNote}` : ''}</p>}
                  {l.handedOverBy && <p>Handed over by {name(l.handedOverBy)}</p>}
                  {l.receivedBy && <p>Received by {name(l.receivedBy)}{l.returnNotes ? `: ${l.returnNotes}` : ''}</p>}
                  {l.status === 'Lost' && l.returnNotes && <p>Loss note: {l.returnNotes}</p>}
                  {l.requestedBy !== l.borrowerId && <p>Logged by {name(l.requestedBy)} on behalf of {name(l.borrowerId)}</p>}
                  <p>Requested {fmtDate(l.createdAt)}</p>
                </div>
              )}
              <div className="mt-3 pt-2.5 border-t border-line-soft flex flex-wrap items-center gap-2">
                <button className="btn-ghost btn-sm" onClick={() => setShow(open ? null : l.id)}>{open ? 'Less' : 'Details'}</button>
                <span className="flex-1" />
                {approver && l.status === 'Requested' && <>
                  <button className="btn-ghost btn-sm" onClick={() => setAct({ kind: 'decline', loan: l })}>Decline</button>
                  <button className="btn-primary btn-sm" onClick={() => void decideLoan(l.id, true)}>Approve</button></>}
                {approver && l.status === 'Approved' && <button className="btn-primary btn-sm" onClick={() => setAct({ kind: 'handover', loan: l })}>Hand over</button>}
                {approver && l.status === 'Out' && <>
                  <button className="btn-ghost btn-sm" onClick={() => setAct({ kind: 'lost', loan: l })}>Mark lost</button>
                  <button className="btn-primary btn-sm" onClick={() => setAct({ kind: 'return', loan: l })}>Record return</button></>}
                {approver && ['Requested', 'Approved', 'Out'].includes(l.status) && <button className="btn-ghost btn-sm" onClick={() => setAct({ kind: 'edit', loan: l })}>Edit</button>}
                {['Requested', 'Approved'].includes(l.status) && (mineLoan || approver) && <button className="btn-ghost btn-sm" onClick={() => void cancelLoan(l.id)}>Cancel</button>}
              </div>
            </div>
          );
        })}
      </div>

      {form === 'new' && <LoanForm title="Request to take out" onClose={() => setForm(null)} loanableAssets={loanableAssets} approver={approver}
        onSubmit={(v) => requestLoan(v)} users={users.filter((u) => u.orgId === me?.orgId && u.active)} meId={me?.id} />}
      {act?.kind === 'edit' && <LoanForm title="Edit loan" loan={act.loan} onClose={() => setAct(null)} loanableAssets={loanableAssets} approver={approver}
        onSubmit={(v) => editLoan(act.loan.id, v)} users={[]} meId={me?.id} />}
      {act && act.kind !== 'edit' && <ActionModal act={act as { kind: 'decline' | 'handover' | 'return' | 'lost'; loan: AssetLoan }} onClose={() => setAct(null)} decide={decideLoan} hand={handOverLoan} ret={returnLoan} lost={markLoanLost} />}
    </div>
  );
}

function LoanForm({ title, loan, onClose, onSubmit, loanableAssets, approver, users, meId }: {
  title: string; loan?: AssetLoan; onClose: () => void; onSubmit: (v: any) => Promise<{ ok: boolean; error?: string }>;
  loanableAssets: () => Promise<LoanableAsset[]>; approver: boolean; users: { id: string; name: string }[]; meId?: string;
}) {
  const [items, setItems] = useState<LoanableAsset[]>([]);
  const [assetId, setAssetId] = useState(loan?.assetId ?? '');
  const [item, setItem] = useState(loan?.itemName ?? '');
  const [serial, setSerial] = useState(loan?.serial ?? '');
  const [qty, setQty] = useState(String(loan?.quantity ?? 1));
  const [purpose, setPurpose] = useState(loan?.purpose ?? '');
  const [dest, setDest] = useState(loan?.destination ?? '');
  const [out, setOut] = useState(loan?.handOffDate ?? '');
  const [back, setBack] = useState(loan?.expectedReturn ?? '');
  const [cond, setCond] = useState(loan?.conditionOut ?? 'Good');
  const [who, setWho] = useState(meId ?? '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!loan) void loanableAssets().then(setItems); }, [loan, loanableAssets]);
  const pick = (id: string) => { setAssetId(id); const a = items.find((x) => x.id === id); if (a) { setItem(a.name); setSerial(a.serial ?? ''); setQty('1'); if (a.condition) setCond(a.condition); } };
  const linked = !!assetId || !!loan?.assetId;
  const go = async () => {
    setErr('');
    if (!item.trim()) { setErr('Say what is being taken out.'); return; }
    if (!(Number(qty) >= 1)) { setErr('Check the quantity.'); return; }
    if (out && back && back < out) { setErr('The return date cannot be before the hand-off date.'); return; }
    setBusy(true);
    const r = await onSubmit({ itemName: item.trim(), assetId: assetId || undefined, serial: serial.trim() || undefined, quantity: Number(qty), purpose: purpose.trim(), destination: dest.trim() || undefined,
      handOffDate: out || undefined, expectedReturn: back || undefined, conditionOut: cond, borrowerId: !loan && approver && who && who !== meId ? who : undefined });
    setBusy(false);
    if (r.ok) onClose(); else setErr(r.error ?? 'That could not be done.');
  };
  return (
    <Modal open onClose={onClose} title={title} w="max-w-xl"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void go()}>{loan ? 'Save changes' : 'Send request'}</button></>}>
      <div className="space-y-3">
        {!loan && items.length > 0 && (
          <Field label="From the asset register" hint="Pick a registered item, or leave blank and describe tools or materials below.">
            <select className="input" value={assetId} onChange={(e) => pick(e.target.value)}>
              <option value="">Not on the register</option>
              {items.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.assetCode})</option>)}
            </select>
          </Field>
        )}
        <Field label="Item" req><input className="input" value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. Laptop, projector, drill, 10 chairs" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Serial number"><input className="input" value={serial} onChange={(e) => setSerial(e.target.value)} /></Field>
          <Field label="Quantity" req><input className="input" type="number" min="1" disabled={linked} value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        </div>
        <Field label="Purpose"><textarea className="input" rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Working from home, field assignment, workshop" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Going to"><input className="input" value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Home, site, venue" /></Field>
          <Field label="Condition now"><select className="input" value={cond} onChange={(e) => setCond(e.target.value)}>{[...new Set([...CONDITIONS, cond])].map((c) => <option key={c}>{c}</option>)}</select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hand-off date"><input className="input" type="date" value={out} onChange={(e) => setOut(e.target.value)} /></Field>
          <Field label="Return date"><input className="input" type="date" value={back} onChange={(e) => setBack(e.target.value)} /></Field>
        </div>
        {!loan && approver && users.length > 0 && (
          <Field label="Taken by" hint="Log it for a colleague if they are collecting it.">
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === meId ? ' (me)' : ''}</option>)}</select>
          </Field>
        )}
        {err && <p role="alert" className="text-[12px] font-medium text-clay-600">{err}</p>}
      </div>
    </Modal>
  );
}

function ActionModal({ act, onClose, decide, hand, ret, lost }: {
  act: { kind: 'decline' | 'handover' | 'return' | 'lost'; loan: AssetLoan }; onClose: () => void;
  decide: (id: string, approve: boolean, note?: string) => Promise<{ ok: boolean; error?: string }>;
  hand: (id: string, c?: string, d?: string) => Promise<{ ok: boolean; error?: string }>;
  ret: (id: string, r: { conditionIn: string; quantity?: number; notes?: string; returnedOn?: string; needsRepair?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  lost: (id: string, note: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const l = act.loan;
  const left = l.quantity - l.returnedQuantity;
  const [note, setNote] = useState(''); const [cond, setCond] = useState(act.kind === 'return' ? '' : l.conditionOut ?? 'Good');
  const [date, setDate] = useState(dateOnly(0)); const [qty, setQty] = useState(String(left)); const [repair, setRepair] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const titles = { decline: 'Decline request', handover: 'Hand over', return: 'Record return', lost: 'Mark as lost' };
  const go = async () => {
    setErr('');
    if ((act.kind === 'decline' || act.kind === 'lost') && !note.trim()) { setErr(act.kind === 'decline' ? 'Give a reason when declining a request.' : 'Say what happened to the item.'); return; }
    if (act.kind === 'return' && !cond) { setErr('Record the condition of the item as it comes back.'); return; }
    setBusy(true);
    const r = act.kind === 'decline' ? await decide(l.id, false, note)
      : act.kind === 'handover' ? await hand(l.id, cond, date)
      : act.kind === 'return' ? await ret(l.id, { conditionIn: cond, quantity: Number(qty), notes: note, returnedOn: date, needsRepair: repair })
      : await lost(l.id, note);
    setBusy(false);
    if (r.ok) onClose(); else setErr(r.error ?? 'That could not be done.');
  };
  return (
    <Modal open onClose={onClose} title={titles[act.kind]} subtitle={`${l.loanRef} · ${l.itemName}`} w="max-w-md"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void go()}>{act.kind === 'decline' ? 'Decline' : act.kind === 'lost' ? 'Mark lost' : 'Confirm'}</button></>}>
      <div className="space-y-3">
        {(act.kind === 'handover' || act.kind === 'return') && (
          <Field label={act.kind === 'handover' ? 'Condition handed over' : 'Condition on return'} req>
            <select className="input" value={cond} onChange={(e) => setCond(e.target.value)}>
              {act.kind === 'return' && <option value="">Choose condition</option>}
              {[...new Set([...CONDITIONS, ...(cond ? [cond] : [])])].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        )}
        {(act.kind === 'handover' || act.kind === 'return') && <Field label={act.kind === 'handover' ? 'Hand-off date' : 'Return date'}><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        {act.kind === 'return' && l.quantity > 1 && <Field label="Quantity coming back" hint={`${left} still out`}><input className="input" type="number" min="1" max={left} value={qty} onChange={(e) => setQty(e.target.value)} /></Field>}
        {act.kind === 'return' && l.assetId && <label className="flex items-center gap-2 text-[12.5px] text-ink-soft"><input type="checkbox" checked={repair} onChange={(e) => setRepair(e.target.checked)} /> Send the asset for repair</label>}
        {act.kind !== 'handover' && <Field label={act.kind === 'decline' ? 'Reason' : act.kind === 'lost' ? 'What happened' : 'Notes'} req={act.kind !== 'return'}><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {err && <p role="alert" className="text-[12px] font-medium text-clay-600">{err}</p>}
      </div>
    </Modal>
  );
}
