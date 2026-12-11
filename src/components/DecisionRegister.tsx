import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal } from './ui';
import { IcSeal, IcPlus, IcCheck, IcX } from './icons';
import { cx, daysUntil, fmtDate } from '../lib/utils';
import type { ExecutiveDecision } from '../lib/types';

/* Executive decisions register: what was decided, who is accountable, by when, and what came of it. */
export function DecisionRegister() {
  const { db, me, users, canUser, recordDecision, setDecisionStatus, nav } = useStore();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<{ d: ExecutiveDecision; status: 'Completed' | 'Cancelled' } | null>(null);
  const [show, setShow] = useState<'open' | 'all'>('open');

  const rows = useMemo(() => db.decisions.filter((d) => d.orgId === me?.orgId)
    .filter((d) => show === 'all' || !['Completed', 'Cancelled'].includes(d.status))
    .sort((a, b) => b.date.localeCompare(a.date)), [db.decisions, me, show]);
  const name = (id?: string) => users.find((u) => u.id === id)?.name ?? 'Unassigned';
  const overdue = (d: ExecutiveDecision) => !['Completed', 'Cancelled'].includes(d.status) && !!d.deadline && daysUntil(d.deadline) < 0;
  const canRecord = canUser('approve');
  const isOwner = (d: ExecutiveDecision) => d.decidedById === me?.id || canUser('manageUsers');

  return (
    <section className="card" id="exec-decisions">
      <header className="px-4 pt-3.5 pb-2.5 border-b border-line-soft flex items-center gap-2">
        <span className="text-brass-600"><IcSeal size={16} /></span>
        <h3 className="font-display font-bold text-[15px] text-ink">Decisions register</h3>
        <div className="ml-auto flex items-center gap-2">
          <button className="btn-ghost btn-sm" onClick={() => setShow(show === 'open' ? 'all' : 'open')}>{show === 'open' ? 'Show closed' : 'Open only'}</button>
          {canRecord && <button className="btn-primary btn-sm" onClick={() => setAdding(true)}><IcPlus size={13} /> Record decision</button>}
        </div>
      </header>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-ink-faint">{canRecord ? 'No open decisions. Record one to give an officer a clear instruction and a deadline.' : 'No decisions are assigned to you.'}</p>
      ) : (
        <div className="divide-y divide-line-soft">
          {rows.map((d) => (
            <div key={d.id} className="px-4 py-3" data-decision={d.ref}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="ref text-ink-faint">{d.ref}</span>
                <span className={cx('chip', d.status === 'Completed' ? 'bg-moss-100 text-moss-700' : d.status === 'Cancelled' ? 'bg-line-soft text-ink-soft' : overdue(d) ? 'bg-clay-100 text-clay-700' : d.status === 'In Progress' ? 'bg-steel-100 text-steel-700' : 'bg-brass-100 text-brass-700')}>
                  {overdue(d) ? 'Overdue' : d.status}
                </span>
                <span className="text-[11px] text-ink-faint ml-auto">{fmtDate(d.date)}</span>
              </div>
              <p className="text-[13.5px] text-ink mt-1">{d.decision}</p>
              <p className="text-[11.5px] text-ink-faint mt-0.5">Responsible: {name(d.responsibleId)}{d.deadline ? ` · due ${fmtDate(d.deadline)}` : ''}</p>
              {(d.matterId || d.taskId) && (
                <p className="text-[11.5px] text-ink-faint mt-0.5 flex flex-wrap gap-x-3">
                  {d.matterId && (() => { const m = db.matters.find((x) => x.id === d.matterId); return m ? <button className="text-pine-700 hover:underline cursor-pointer" onClick={() => nav({ name: 'matter', id: m.id })}>Matter {m.fileNumber}</button> : null; })()}
                  {d.taskId && (() => { const t = db.tasks.find((x) => x.id === d.taskId); return t ? <button className="text-pine-700 hover:underline cursor-pointer" onClick={() => nav({ name: 'tasks', id: t.id })}>Task: {t.title}</button> : null; })()}
                </p>
              )}
              {d.outcomeNote && <p className="text-[12px] text-ink-soft mt-1">Outcome: {d.outcomeNote}</p>}
              {!['Completed', 'Cancelled'].includes(d.status) && (
                <div className="flex gap-2 mt-2">
                  {d.status === 'Pending' && (d.responsibleId === me?.id || isOwner(d)) && <button className="btn-ghost btn-sm" onClick={() => setDecisionStatus(d.id, 'In Progress')}>Start work</button>}
                  {(d.responsibleId === me?.id || isOwner(d)) && <button className="btn-primary btn-sm" onClick={() => setClosing({ d, status: 'Completed' })}><IcCheck size={13} /> Complete</button>}
                  {isOwner(d) && <button className="btn-ghost btn-sm !text-clay-600" onClick={() => setClosing({ d, status: 'Cancelled' })}><IcX size={13} /> Cancel</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {adding && <RecordModal onClose={() => setAdding(false)} onSave={(v) => { recordDecision(v); setAdding(false); }} />}
      {closing && <CloseModal kind={closing.status} onClose={() => setClosing(null)} onSave={(note) => { setDecisionStatus(closing.d.id, closing.status, note); setClosing(null); }} />}
    </section>
  );
}

function RecordModal({ onClose, onSave }: { onClose: () => void; onSave: (v: { decision: string; responsibleId?: string; deadline?: string; matterId?: string; taskId?: string }) => void }) {
  const { users, me, db } = useStore();
  const [text, setText] = useState(''); const [who, setWho] = useState(''); const [due, setDue] = useState(''); const [matter, setMatter] = useState(''); const [task, setTask] = useState('');
  const matters = db.matters.filter((m) => m.orgId === me?.orgId && !m.archived && m.status === 'Active');
  const tasks = db.tasks.filter((t) => t.orgId === me?.orgId && !t.archived && !['Completed', 'Cancelled'].includes(t.status));
  return (
    <Modal open onClose={onClose} title="Record a decision" subtitle="The responsible officer is told straight away and reports back when it is done."
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!text.trim()} onClick={() => onSave({ decision: text.trim(), responsibleId: who || undefined, deadline: due || undefined, matterId: matter || undefined, taskId: task || undefined })}>Record decision</button></>}>
      <div className="space-y-3">
        <Field label="Decision" req><textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What has been decided?" /></Field>
        <Field label="Responsible officer"><select className="input" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Not assigned</option>
          {users.filter((u) => u.active && u.orgId === me?.orgId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Deadline" hint="The officer is reminded two days before, on the day, and once it is overdue."><input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Related matter"><select className="input" value={matter} onChange={(e) => setMatter(e.target.value)}><option value="">None</option>
          {matters.map((m) => <option key={m.id} value={m.id}>{m.fileNumber} · {m.title}</option>)}</select></Field>
        <Field label="Related task"><select className="input" value={task} onChange={(e) => setTask(e.target.value)}><option value="">None</option>
          {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></Field>
      </div>
    </Modal>
  );
}

function CloseModal({ kind, onClose, onSave }: { kind: 'Completed' | 'Cancelled'; onClose: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <Modal open onClose={onClose} title={kind === 'Completed' ? 'Complete decision' : 'Cancel decision'}
      footer={<><button className="btn-ghost" onClick={onClose}>Back</button>
        <button className={kind === 'Completed' ? 'btn-primary' : 'btn-danger'} disabled={!note.trim()} onClick={() => onSave(note.trim())}>{kind === 'Completed' ? 'Mark complete' : 'Cancel decision'}</button></>}>
      <Field label={kind === 'Completed' ? 'What was done' : 'Reason'} req><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}
