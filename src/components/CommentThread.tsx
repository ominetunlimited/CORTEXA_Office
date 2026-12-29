/* A document's comments with their replies. */
import { useState } from 'react';
import { useStore } from '../lib/store';
import type { CommentItem } from '../lib/types';

export function CommentThread({ docId, canReply }: { docId: string; canReply: boolean }) {
  const { db, replyComment } = useStore();
  const [to, setTo] = useState<string | null>(null);
  const [text, setText] = useState('');
  const all = db.comments.filter((c) => c.targetType === 'document' && c.targetId === docId).sort((a, b) => a.at.localeCompare(b.at));
  const roots = all.filter((c) => !c.parentId || !all.some((x) => x.id === c.parentId));
  const send = () => { if (to && text.trim()) { replyComment(docId, to, text.trim()); setText(''); setTo(null); } };
  const line = (c: CommentItem) => (
    <>
      <p className="text-xs text-ink-soft"><b className="text-ink">{db.users.find((u) => u.id === c.userId)?.name ?? 'Officer'}</b> · {new Date(c.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
      <p className="whitespace-pre-wrap text-sm">{c.text}</p>
    </>
  );
  if (!roots.length) return <p className="text-xs text-ink-soft">No comments yet.</p>;
  return (
    <ul className="space-y-2" aria-label="Comments">
      {roots.map((c) => (
        <li key={c.id} className="rounded border border-line p-2">
          {line(c)}
          <ul className="ml-3 border-l border-line pl-2">{all.filter((r) => r.parentId === c.id).map((r) => <li key={r.id} className="pt-1">{line(r)}</li>)}</ul>
          {canReply && (to === c.id
            ? <div className="flex gap-1 pt-1"><input autoFocus className="input min-w-0 flex-1" aria-label="Reply" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); if (e.key === 'Escape') { e.stopPropagation(); setTo(null); } }} /><button className="btn-primary btn-sm" onClick={send}>Send</button></div>
            : <button className="pt-1 text-xs font-semibold text-[#0B8CD0]" onClick={() => { setTo(c.id); setText(''); }}>Reply</button>)}
        </li>
      ))}
    </ul>
  );
}
