/* One comment and its replies, and the form for a new one. Shared by the Discussion tab and the document viewer. */
import { useState } from 'react';
import { Field } from '../components/ui';
import { cx } from '../lib/utils';
import * as cn from '../lib/connect-service';
import type { Entry, EntryKind, Marks, Visibility, Workspace } from '../lib/connect-service';
import type { Result } from '../lib/identity';

export type Act = (run: () => Promise<Result<unknown>>, done: string) => Promise<boolean>;
export interface ViewProps { ws: Workspace; busy: boolean; act: Act }

export const when = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export const nameOf = (ws: Workspace, id: string | null) => (id === ws.me.seat ? 'Your side' : ws.participants.find((p) => p.id === id)?.name ?? 'A participant');
export const KINDS: EntryKind[] = ['comment', 'observation', 'minute', 'correction', 'clarification'];
export const KIND_LABEL: Record<EntryKind, string> = { comment: 'Comment', observation: 'Observation', minute: 'Minute', correction: 'Correction request', clarification: 'Clarification request' };

export function VisibilityFields({ ws, vis, setVis, named, setNamed }: { ws: Workspace; vis: Visibility; setVis: (v: Visibility) => void; named: string[]; setNamed: (n: string[]) => void }) {
  const others = ws.participants.filter((p) => p.status === 'active' && p.id !== ws.me.seat);
  return (
    <>
      <Field label="Who can see this">
        <select className="input" value={vis} onChange={(e) => setVis(e.target.value as Visibility)}>
          <option value="everyone">Everyone in the workspace</option>
          <option value="own">Only my side (private)</option>
          <option value="named">My side and the participants I choose</option>
        </select>
      </Field>
      {vis === 'named' && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="sr-only">Participants who can see this</legend>
          {others.map((p) => (
            <label key={p.id} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={named.includes(p.id)} onChange={(e) => setNamed(e.target.checked ? [...named, p.id] : named.filter((x) => x !== p.id))} />{p.name}</label>
          ))}
          {others.length === 0 && <span className="text-[12px] text-ink-faint">Nobody else has joined yet.</span>}
        </fieldset>
      )}
    </>
  );
}

/** A new comment about a version, with or without a marked place. */
export function CommentForm({ ws, busy, label, onSubmit, onCancel }: {
  ws: Workspace; busy: boolean; label: string; onCancel?: () => void;
  onSubmit: (e: { kind: EntryKind; body: string; visibility: Visibility; visibleTo: string[] }) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<EntryKind>('comment');
  const [body, setBody] = useState('');
  const [vis, setVis] = useState<Visibility>('everyone');
  const [named, setNamed] = useState<string[]>([]);
  return (
    <form className="space-y-2" aria-label={label} onSubmit={async (ev) => { ev.preventDefault(); if (await onSubmit({ kind, body, visibility: vis, visibleTo: named })) setBody(''); }}>
      <Field label="Kind"><select className="input" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
      <Field label="Text" req><textarea className="textarea" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <VisibilityFields ws={ws} vis={vis} setVis={setVis} named={named} setNamed={setNamed} />
      <div className="flex gap-2">
        <button className="btn-primary btn-sm" disabled={busy || !body.trim() || (vis === 'named' && named.length === 0)}>Add</button>
        {onCancel && <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

export function Thread({ ws, busy, act, marks, e, onShow, active }: ViewProps & { marks: Marks; e: Entry; onShow?: () => void; active?: boolean }) {
  const [reply, setReply] = useState<string | null>(null);
  const item = ws.items.find((i) => i.id === e.item);
  const anchor = marks.anchors[e.id];
  const passage = marks.texts[e.id];
  const quote = anchor?.quote || passage?.quote;
  const done = marks.resolved[e.id];
  const seenBy = (x: Entry) =>
    x.visibility === 'everyone' ? '' : x.visibility === 'own' ? `Private to ${x.participant === ws.me.seat ? 'your side' : nameOf(ws, x.participant)}`
      : `Restricted${x.visible_to.length ? `: ${x.visible_to.map((v) => nameOf(ws, v)).join(', ')}` : ' to selected participants'}`;
  const card = (x: Entry) => (
    <div key={x.id}>
      <p className="text-[12px] text-ink-faint">
        <strong className="text-ink">{x.by}</strong> ({nameOf(ws, x.participant)}) · {KIND_LABEL[x.kind]}
        {x.item && <> · {item?.title}{x.version_no ? ` v${x.version_no}` : ''}</>}{x.locator && <> · {x.locator}</>} · {when(x.at)}
      </p>
      {seenBy(x) && <p className="text-[11.5px] font-semibold text-brass-600">{seenBy(x)}</p>}
      {x.id === e.id && quote && <blockquote className="text-[12px] text-ink-faint border-l-2 border-brass-400 pl-2 my-1 break-words">&ldquo;{quote}&rdquo;</blockquote>}
      <p className="text-[13.5px] text-ink-soft whitespace-pre-wrap break-words mt-0.5">{x.body}</p>
    </div>
  );
  return (
    <article className={cx('card p-4', active && 'ring-2 ring-pine-600')} aria-label={`Comment by ${e.by}`}>
      {done && <p className="text-[11.5px] mb-1"><span className="chip bg-pine-50 text-pine-700">Resolved</span> <span className="text-ink-faint">{done.by}, {when(done.at)}</span></p>}
      {card(e)}
      <div className="mt-2 space-y-2 border-l-2 border-line pl-3">{ws.entries.filter((r) => r.parent === e.id).map(card)}</div>
      {reply !== null && (
        <form className="mt-2 flex gap-2" onSubmit={async (ev) => { ev.preventDefault(); if (await act(() => cn.post(ws.me.seat, { kind: 'comment', body: reply, parent: e.id }), 'Reply added.')) setReply(null); }}>
          <input autoFocus aria-label="Your reply" className="input flex-1 min-w-0" maxLength={5000} value={reply} onChange={(ev) => setReply(ev.target.value)} />
          <button className="btn-primary" disabled={busy || !reply.trim()}>Send</button>
        </form>
      )}
      <div className="flex flex-wrap gap-2 mt-2">
        {onShow && <button className="btn-ghost btn-sm" onClick={onShow}>{anchor ? `Show on page ${anchor.page}` : passage ? 'Show the words' : 'Open the document'}</button>}
        {ws.me.can_write && reply === null && <button className="btn-ghost btn-sm" onClick={() => setReply('')}>Reply</button>}
        {ws.me.can_write && e.participant === ws.me.seat && (
          <button className="btn-ghost btn-sm" disabled={busy} onClick={() => void act(() => cn.resolve(ws.me.seat, e.id, !done), done ? 'Thread reopened.' : 'Thread resolved.')}>{done ? 'Reopen' : 'Resolve'}</button>
        )}
      </div>
    </article>
  );
}
