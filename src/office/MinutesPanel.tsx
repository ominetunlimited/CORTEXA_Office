/* Executives minute and officers comment without touching the document itself. */
import { useState } from 'react';
import { useStore } from '../lib/store';
import type { MinuteKind } from '../lib/types';

const PHRASES = ['Approved.', 'Not approved.', 'Please treat.', 'Please advise.', 'For your action.', 'For information.', 'Noted.', 'See me.', 'Draft a reply for my signature.', 'Keep in view.'];

export default function MinutesPanel({ docId }: { docId: string }) {
  const { db, me, canUser, minuteDocument, addComment } = useStore();
  const [mode, setMode] = useState<'minute' | 'comment'>('minute');
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [due, setDue] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const doc = db.documents.find((d) => d.id === docId);
  const people = db.users.filter((u) => u.active && u.orgId === me?.orgId && u.id !== me?.id);
  const name = (id?: string) => db.users.find((u) => u.id === id)?.name ?? 'Officer';
  const trail = [
    ...(doc?.minutes ?? []).map((m) => ({ id: m.id, by: [m.authorName, m.authorTitle].filter(Boolean).join(', '), at: m.at, text: m.text, tag: `${m.urgent ? 'Urgent ' : ''}${m.kind}`, to: m.toUserName ?? '', due: m.dueDate })),
    ...db.comments.filter((c) => c.targetType === 'document' && c.targetId === docId).map((c) => ({ id: c.id, by: name(c.userId), at: c.at, text: c.text, tag: 'Comment', to: '', due: undefined as string | undefined })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const send = async () => {
    setError('');
    if (!text.trim()) return setError('Write something first.');
    setSending(true);
    if (mode === 'comment') { addComment('document', docId, text.trim()); setText(''); }
    else {
      const r = await minuteDocument(docId, { kind: (to ? 'Instruction' : 'Minute') as MinuteKind, text, toUserId: to || undefined, dueDate: due || undefined, urgent });
      if (r.ok) { setText(''); setTo(''); setDue(''); setUrgent(false); } else setError(r.error ?? 'Not saved.');
    }
    setSending(false);
  };

  return (
    <div className="space-y-3 text-sm">
      <ol className="space-y-2">
        {!trail.length && <li className="text-xs text-ink-soft">Nothing has been written on this document yet.</li>}
        {trail.map((t) => (
          <li key={t.id} className="rounded border border-line p-2">
            <p className="text-xs text-ink-soft"><b className="text-ink">{t.by}</b> · {t.tag}{t.to && ` to ${t.to}`} · {new Date(t.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{t.due && ` · due ${new Date(t.due).toLocaleDateString('en-GB')}`}</p>
            <p className="whitespace-pre-wrap">{t.text}</p>
          </li>
        ))}
      </ol>
      {canUser('create') && doc && <div className="space-y-2 border-t border-line pt-2">
        <div role="group" aria-label="Type" className="flex gap-1">{(['minute', 'comment'] as const).map((m) => <button key={m} aria-pressed={mode === m} className={`btn-sm ${mode === m ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode(m)}>{m === 'minute' ? 'Minute' : 'Comment'}</button>)}</div>
        {mode === 'minute' && <div className="flex flex-wrap gap-1">{PHRASES.map((p) => <button key={p} className="rounded border border-line px-1.5 py-0.5 text-xs" onClick={() => setText((t) => (t ? `${t} ${p}` : p))}>{p}</button>)}</div>}
        <textarea className="input w-full" rows={3} maxLength={4000} aria-label={mode === 'minute' ? 'Minute' : 'Comment'} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void send(); }} />
        {mode === 'minute' && <>
          <select className="input w-full" aria-label="Send to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Keep on file (no recipient)</option>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <div className="flex items-center gap-2 text-xs"><label>Due <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></label><label><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label></div>
        </>}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <button className="btn-primary btn-sm w-full" disabled={sending} onClick={() => void send()}>{mode === 'minute' ? 'Record minute' : 'Add comment'}</button>
      </div>}
    </div>
  );
}
