import React, { useEffect, useMemo, useState } from 'react';
import { SyncBadge } from '../components/SyncPanel';
import { useStore } from '../lib/store';
import { PageHead, EmptyState, Modal, Field, Seg, Confirm } from '../components/ui';
import type { NoteItem, NoteVisibility } from '../lib/types';
import { cx, fmtDateTime, relTime } from '../lib/utils';
import { IcPlus, IcPin, IcBell, IcEdit, IcX, IcCheck, IcBook } from '../components/icons';

type Filter = 'all' | 'mine' | 'shared' | 'reminders';
const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function NotesView() {
  const { db, me, users, departments, route, setNoteFlag, deleteNote } = useStore();
  const [f, setF] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<NoteItem | 'new' | null>(null);
  const [del, setDel] = useState<NoteItem | null>(null);

  useEffect(() => {
    if (route.id) { const n = (db.notes ?? []).find((x) => x.id === route.id); if (n && n.authorId === me?.id) setEdit(n); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.id]);

  /* a note is visible to its author, or to others only when shared with them */
  const visible = useMemo(() => (db.notes ?? []).filter((n) => {
    if (n.orgId !== me?.orgId) return false;
    if (n.authorId === me?.id) return true;
    if (n.visibility === 'Organisation') return true;
    return n.visibility === 'Department' && !!me?.departmentId && n.departmentId === me.departmentId;
  }), [db.notes, me]);

  const shown = visible
    .filter((n) => f === 'all' || (f === 'mine' && n.authorId === me?.id) || (f === 'shared' && n.authorId !== me?.id) || (f === 'reminders' && n.authorId === me?.id && !!n.remindAt && !n.done))
    .filter((n) => !q.trim() || (n.title + ' ' + n.body).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div>
      <PageHead kicker="Personal workspace" title="Notes and reminders"
        sub="Private by default. Share a note with your department or the whole organisation when others need it.">
        <button className="btn-primary" onClick={() => setEdit('new')}><IcPlus size={15} /> New note</button>
      </PageHead>
      <div className="card p-3 mb-4 flex flex-wrap items-center gap-3">
        <input className="input flex-1 min-w-[200px]" aria-label="Search notes" placeholder="Search notes…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Seg value={f} onChange={setF} options={[{ v: 'all', label: 'All' }, { v: 'mine', label: 'Mine' }, { v: 'shared', label: 'Shared with me' }, { v: 'reminders', label: 'Reminders' }]} />
      </div>

      {shown.length === 0 ? (
        <div className="card"><EmptyState icon={<IcBook size={20} />} title="No notes here yet"
          body="Jot down a thought, a follow-up or a call summary. Add a reminder and CORTEXA notifies you when it is due.">
          <button className="btn-primary" onClick={() => setEdit('new')}><IcPlus size={14} /> Write a note</button>
        </EmptyState></div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((n) => {
            const mineN = n.authorId === me?.id;
            const author = users.find((u) => u.id === n.authorId);
            const overdue = !!n.remindAt && !n.done && Date.parse(n.remindAt) <= Date.now();
            return (
              <li key={n.id} data-record={n.title || 'Untitled note'} data-text={n.body} className={cx('card p-4 flex flex-col min-w-0', n.pinned && 'ring-1 ring-brass-300')}>
                <div className="flex items-start gap-2">
                  <h3 className="font-display font-bold text-[14.5px] text-ink flex-1 min-w-0 break-words">{n.title || 'Untitled note'}</h3>
                  <SyncBadge mark={n.syncState} />
                  {mineN && <button className={cx('btn-ghost btn-sm !px-1.5', n.pinned && '!text-brass-700')} aria-pressed={n.pinned} aria-label={n.pinned ? 'Unpin note' : 'Pin note'} onClick={() => setNoteFlag(n.id, { pinned: !n.pinned })}><IcPin size={13} /></button>}
                </div>
                <p className="mt-1.5 text-[12.5px] text-ink-soft whitespace-pre-wrap break-words line-clamp-6 flex-1">{n.body}</p>
                {n.remindAt && (
                  <p className={cx('mt-2 flex items-center gap-1.5 text-[11.5px]', n.done ? 'text-ink-faint line-through' : overdue ? 'text-clay-700 font-semibold' : 'text-brass-700')}>
                    <IcBell size={12} /> {fmtDateTime(n.remindAt)}{n.done ? ' (done)' : overdue ? ' (due)' : ''}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-ink-faint">
                  <span className="chip bg-line-soft text-ink-soft !py-0.5">{n.visibility === 'Department' ? `Department: ${departments.find((d) => d.id === n.departmentId)?.name ?? ''}` : n.visibility}</span>
                  <span>{mineN ? 'You' : author?.name} · {relTime(n.updatedAt)}</span>
                  {mineN && (
                    <span className="ml-auto flex gap-1">
                      {n.remindAt && !n.done && <button className="btn-ghost btn-sm" onClick={() => setNoteFlag(n.id, { done: true })}><IcCheck size={12} /> Done</button>}
                      <button className="btn-ghost btn-sm !px-1.5" aria-label="Edit note" onClick={() => setEdit(n)}><IcEdit size={12} /></button>
                      <button className="btn-ghost btn-sm !px-1.5 !text-clay-600" aria-label="Delete note" onClick={() => setDel(n)}><IcX size={12} /></button>
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {edit && <NoteEditor key={edit === 'new' ? 'new' : edit.id} note={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!del} onClose={() => setDel(null)} title="Delete this note?" body="The note is removed for everyone it was shared with. This cannot be undone."
        confirmLabel="Delete note" onConfirm={() => { if (del) deleteNote(del.id); setDel(null); }} />
    </div>
  );
}

function NoteEditor({ note, onClose }: { note?: NoteItem; onClose: () => void }) {
  const { me, departments, saveNote } = useStore();
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [vis, setVis] = useState<NoteVisibility>(note?.visibility ?? 'Private');
  const [dept, setDept] = useState(note?.departmentId ?? me?.departmentId ?? '');
  const [remind, setRemind] = useState(toLocalInput(note?.remindAt));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const r = await saveNote({ id: note?.id, title, body, visibility: vis, departmentId: dept || undefined, remindAt: remind || undefined });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Could not save.'); else onClose();
  };
  return (
    <Modal open onClose={onClose} title={note ? 'Edit note' : 'New note'}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save note'}</button></>}>
      <div className="space-y-3">
        <Field label="Title"><input className="input" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} autoFocus /></Field>
        <Field label="Note"><textarea className="textarea" rows={6} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <Field label="Who can read this">
          <select className="input" value={vis} onChange={(e) => setVis(e.target.value as NoteVisibility)}>
            <option value="Private">Only me</option><option value="Department">My department</option><option value="Organisation">Everyone in the organisation</option>
          </select>
        </Field>
        {vis === 'Department' && (
          <Field label="Department" req>
            <select className="input" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">Choose…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Remind me (optional)" hint="Only you are reminded, whoever the note is shared with.">
          <input type="datetime-local" className="input" value={remind} onChange={(e) => setRemind(e.target.value)} />
        </Field>
        {err && <p role="alert" className="text-[12px] text-clay-700">{err}</p>}
      </div>
    </Modal>
  );
}
