import { OpenInEditor } from '../components/OpenInEditor';
import React, { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { PageHead, Chip, EmptyState, Modal, Field, Seg } from '../components/ui';
import { APPROVAL_META, type ApprovalRecord, type ApprovalState } from '../lib/types';
import { cx, fmtDateTime, relTime } from '../lib/utils';
import { ApprovalDelegation } from '../components/ApprovalDelegation';
import { IcStamp, IcCheck, IcX, IcEdit } from '../components/icons';

type Tab = 'mine' | 'requested' | 'all';
type Decision = Exclude<ApprovalState, 'Pending'>;

export function ApprovalsView() {
  const { db, me, users, nav, decideApproval, canDecideApproval, cancelApproval, backend, canUser } = useStore();
  const [delegOpen, setDelegOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('mine');
  const [deciding, setDeciding] = useState<{ a: ApprovalRecord; d: Decision } | null>(null);
  const [note, setNote] = useState('');

  const all = useMemo(() => db.approvals.filter((a) => a.orgId === me?.orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db.approvals, me]);
  const isMine = canDecideApproval;
  const mine = all.filter(isMine);
  const requested = all.filter((a) => a.requestedById === me?.id);
  const list = tab === 'mine' ? mine : tab === 'requested' ? requested : all;

  const close = () => { setDeciding(null); setNote(''); };
  const confirm = () => {
    if (!deciding) return;
    if (deciding.d !== 'Approved' && !note.trim()) return;
    decideApproval(deciding.a.id, deciding.d, note.trim() || undefined);
    close();
  };

  return (
    <div>
      <PageHead kicker="Decisions" title="Approvals"
        sub={mine.length ? `${mine.length} waiting for your decision.` : 'Nothing is waiting for your decision.'} />
      {backend && (canUser('approve') || canUser('manageUsers')) && (
        <p className="mb-3 text-[12.5px] text-ink-soft">Going away? <button className="underline cursor-pointer text-ink" onClick={() => setDelegOpen(true)}>Delegate your approvals for a limited time</button>.</p>
      )}
      <div className="mb-4">
        <Seg value={tab} onChange={setTab} options={[
          { v: 'mine', label: `Waiting for me (${mine.length})` },
          { v: 'requested', label: `I requested (${requested.length})` },
          { v: 'all', label: `All (${all.length})` },
        ]} />
      </div>

      {list.length === 0 ? (
        <div className="card"><EmptyState icon={<IcStamp size={20} />}
          title={tab === 'mine' ? 'You are all caught up' : 'No approvals to show'}
          body={tab === 'mine' ? 'When a document reaches your step in an approval chain it appears here, and you are notified.' : 'Memos and documents sent for approval are listed here with their full chain.'} /></div>
      ) : (
        <ul className="space-y-3">
          {list.map((a) => {
            const requester = users.find((u) => u.id === a.requestedById);
            const step = a.chain[a.currentStep];
            return (
              <li key={a.id} data-record={a.title} className="card p-4">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <button data-open className="text-left font-display font-bold text-[15px] text-ink hover:underline cursor-pointer" onClick={() => nav({ name: 'documents', id: a.recordId })}>{a.title}</button>
                    <OpenInEditor docId={a.recordId} className="btn-ghost btn-sm ml-2" />
                    <p className="text-[11.5px] text-ink-faint mt-0.5">Requested by {requester?.name ?? 'Unknown'} · {relTime(a.createdAt)}</p>
                  </div>
                  {a.cancelled ? <span className="chip bg-line-soft text-ink-soft">Withdrawn</span> : <Chip meta={APPROVAL_META[a.overall]} />}
                </div>
                {(a.ref || a.dueAt) && (
                  <p className="text-[11.5px] text-ink-faint mt-1">
                    {a.ref ? <span className="ref">{a.ref}</span> : null}
                    {a.documentVersion ? <span> · version {a.documentVersion}</span> : null}
                    {a.dueAt ? <span className={a.overall === 'Pending' && Date.parse(a.dueAt) < Date.now() ? 'text-clay-600 font-medium' : ''}> · {a.overall === 'Pending' && Date.parse(a.dueAt) < Date.now() ? 'overdue, due ' : 'due '}{new Date(a.dueAt).toLocaleDateString('en-GB')}</span> : null}
                  </p>
                )}

                <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Approval chain">
                  {a.chain.map((s, i) => (
                    <li key={i} className={cx('flex items-center gap-1.5 text-[12px]', i === a.currentStep && a.overall === 'Pending' ? 'font-semibold text-ink' : 'text-ink-soft')}>
                      <span className="ref text-ink-faint">{i + 1}</span>{s.roleLabel ?? s.role}
                      <Chip meta={APPROVAL_META[s.state]} />
                    </li>
                  ))}
                </ol>
                {a.chain.filter((s) => s.comment).map((s, i) => (
                  <p key={i} className="mt-2 text-[12px] text-ink-soft border-l-2 border-line pl-2.5">
                    <span className="font-semibold">{users.find((u) => u.id === s.userId)?.name ?? s.roleLabel ?? s.role}</span>{s.onBehalfOf ? <span className="text-ink-faint"> (for {users.find((u) => u.id === s.onBehalfOf)?.name ?? 'the role holder'})</span> : null}
                    {s.decidedAt ? <span className="text-ink-faint"> · {fmtDateTime(s.decidedAt)}</span> : null}: {s.comment}
                  </p>
                ))}

                {isMine(a) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button className="btn-brass btn-sm" onClick={() => setDeciding({ a, d: 'Approved' })}><IcCheck size={13} /> Approve</button>
                    <button className="btn-ghost btn-sm" onClick={() => setDeciding({ a, d: 'Changes Requested' })}><IcEdit size={13} /> Request changes</button>
                    <button className="btn-danger btn-sm" onClick={() => setDeciding({ a, d: 'Rejected' })}><IcX size={13} /> Reject</button>
                    <button className="btn-ghost btn-sm ml-auto" onClick={() => nav({ name: 'documents', id: a.recordId })}>Open document</button>
                  </div>
                ) : a.overall === 'Pending' && step ? (
                  <p className="mt-3 text-[12px] text-ink-faint">Waiting for {step.roleLabel ?? step.role}.{a.requestedById === me?.id ? <button className="ml-3 underline cursor-pointer" onClick={() => cancelApproval(a.id)}>Withdraw request</button> : null}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={delegOpen} onClose={() => setDelegOpen(false)} title="Delegate approval authority" w="max-w-3xl">
        <ApprovalDelegation />
      </Modal>

      <Modal open={!!deciding} onClose={close} title={deciding ? `${deciding.d === 'Approved' ? 'Approve' : deciding.d === 'Rejected' ? 'Reject' : 'Request changes to'}: ${deciding.a.title}` : ''}
        subtitle="Your name, role and the time are written to the audit trail."
        footer={<>
          <button className="btn-ghost" onClick={close}>Cancel</button>
          <button className={deciding?.d === 'Rejected' ? 'btn-danger' : 'btn-primary'} disabled={!!deciding && deciding.d !== 'Approved' && !note.trim()} onClick={confirm}>Record decision</button>
        </>}>
        <Field label={deciding?.d === 'Approved' ? 'Comment (optional)' : 'Reason (required)'} req={deciding?.d !== 'Approved'}>
          <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
      </Modal>
    </div>
  );
}
