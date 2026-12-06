import React, { useMemo, useState } from 'react';
import { useStore, canSee } from '../lib/store';
import { Avatar, Field } from '../components/ui';
import type { DocumentRecord, MinuteEntry, MinuteKind } from '../lib/types';
import { cx, fileSizeLabel, fmtDate, fmtDateTime, relTime } from '../lib/utils';
import { IcPaperclip, IcCheck, IcHistory, IcLock } from '../components/icons';

type Mode = 'Minute' | 'Instruction' | 'Response' | 'Returned' | 'Closed';

const MODE_LABEL: Record<Mode, string> = {
  Minute: 'Minute on file',
  Instruction: 'Minute and forward',
  Response: 'Respond',
  Returned: 'Return',
  Closed: 'Close minuting',
};
const MODE_HELP: Record<Mode, string> = {
  Minute: 'Records your minute on the document. It stays with its current holder.',
  Instruction: 'Records your minute and sends the document to an officer, who is notified at once.',
  Response: 'Reports back on an instruction. You may attach files and send it on to the next officer.',
  Returned: 'Sends the document back to the officer it came from, for amendment or clarification.',
  Closed: 'Records that no further action is needed. The document is released from every desk.',
};
const KIND_TONE: Record<MinuteKind, string> = {
  Minute: 'bg-steel-100 text-steel-700',
  Instruction: 'bg-brass-100 text-brass-700',
  Response: 'bg-moss-100 text-moss-700',
  Returned: 'bg-clay-100 text-clay-700',
  Closed: 'bg-line-soft text-ink-soft',
};

/** The defining workflow: minute a document, forward it with an instruction,
 *  receive the response, and keep the whole trail in one place. */
export function MinutingPanel({ d }: { d: DocumentRecord }) {
  const { me, users, canUser, minuteDocument, db, backend } = useStore();
  const entries = d.minutes ?? [];
  const holder = users.find((u) => u.id === d.routeToUserId);
  const mine = !!me && d.routeToUserId === me.id;
  const last = entries[entries.length - 1];
  const canAct = canUser('create') && !!me && canSee(me, d.security);

  const modes: Mode[] = useMemo(() => {
    const m: Mode[] = ['Minute', 'Instruction'];
    if (entries.length) m.push('Response', 'Returned');
    if (entries.length && (mine || !d.routeToUserId)) m.push('Closed');
    return m;
  }, [entries.length, mine, d.routeToUserId]);

  const [mode, setMode] = useState<Mode>(mine && entries.length ? 'Response' : 'Minute');
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [due, setDue] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [files, setFiles] = useState<{ name: string; sizeKb: number }[]>([]);
  const [err, setErr] = useState('');

  /* people who may receive this document: active, same organisation, cleared for its level */
  const recipients = useMemo(
    () => users.filter((u) => u.orgId === me?.orgId && u.active && u.id !== me?.id && canSee(u, d.security)),
    [users, me, d.security],
  );
  const needsTo = mode === 'Instruction' || mode === 'Returned';
  const allowsTo = needsTo || mode === 'Response';
  const lastFrom = [...entries].reverse().find((e) => e.authorId !== me?.id);

  const pick = (m: Mode) => {
    setMode(m); setErr('');
    if (m === 'Returned' && lastFrom) setTo(lastFrom.authorId);
    else if (m === 'Response') setTo(lastFrom?.authorId ?? '');
    else if (m === 'Minute' || m === 'Closed') setTo('');
  };

  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    setErr(''); setSaving(true);
    const r = await minuteDocument(d.id, {
      kind: mode, text, toUserId: allowsTo && to ? to : undefined,
      dueDate: mode === 'Instruction' ? due : undefined, urgent: urgent && needsTo, attachments: mode === 'Response' || mode === 'Instruction' ? files : undefined,
    });
    setSaving(false);
    if (!r.ok) { setErr(r.error ?? 'Could not save the minute.'); return; }
    setText(''); setTo(''); setDue(''); setUrgent(false); setFiles([]);
    setMode('Minute');
  };

  const trail = useMemo(() => {
    type Row = { id: string; at: string; who: string; what: string };
    const rows: Row[] = [];
    d.versions.forEach((v) => rows.push({ id: 'v' + v.version, at: v.at, who: users.find((u) => u.id === v.authorId)?.name ?? 'Unknown', what: `Version ${v.version}: ${v.note}` }));
    db.comments.filter((c) => c.targetType === 'document' && c.targetId === d.id).forEach((c) => rows.push({ id: c.id, at: c.at, who: users.find((u) => u.id === c.userId)?.name ?? 'Unknown', what: `Comment: ${c.text.slice(0, 90)}` }));
    db.audit.filter((a) => a.recordType === 'document' && a.recordId === d.id).forEach((a) => rows.push({ id: a.id, at: a.at, who: a.userName, what: a.action }));
    entries.forEach((e) => rows.push({ id: e.id, at: e.at, who: e.authorName, what: `${e.kind}${e.toUserName ? ' to ' + e.toUserName : ''}` }));
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
  }, [d, db.comments, db.audit, entries, users]);
  const [showTrail, setShowTrail] = useState(false);

  return (
    <section aria-labelledby="minuting-h" className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 border-b border-line-soft bg-paper/60">
        <h5 id="minuting-h" className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-faint">Minutes and instructions</h5>
        <span className="ref text-ink-faint">{entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</span>
        <span className="ml-auto flex items-center gap-1.5 text-[12px]">
          {holder ? (<><span className="text-ink-faint">With</span><Avatar name={holder.name} color={holder.color} size={20} /><span className="font-semibold text-ink">{mine ? 'You' : holder.name}</span></>)
            : <span className="text-ink-faint">Not with any officer</span>}
        </span>
      </div>

      {mine && (
        <div role="status" className="flex items-start gap-2.5 px-3.5 py-2.5 bg-brass-50 border-b border-brass-200 text-[12.5px] text-brass-700">
          <span className="mt-0.5"><IcCheck size={14} /></span>
          <p className="leading-snug"><span className="font-semibold">Action needed from you.</span>{' '}
            {last?.kind === 'Instruction' && last.toUserId === me?.id ? `${last.authorName} asked you to act${last.dueDate ? ` by ${fmtDate(last.dueDate)}` : ''}.` : 'This document is on your desk.'}
          </p>
        </div>
      )}

      {entries.length === 0 ? (
        <p className="px-3.5 py-5 text-[12.5px] text-ink-soft">Nothing has been minuted on this document yet. Write the first minute below, or forward it to an officer with your instruction.</p>
      ) : (
        <ol className="px-3.5 py-3 space-y-3" aria-label="Minute trail">
          {entries.map((e: MinuteEntry) => (
            <li key={e.id} className="flex gap-2.5">
              <Avatar name={e.authorName} color={users.find((u) => u.id === e.authorId)?.color ?? '#170F42'} size={28} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                  <span className="font-semibold text-ink">{e.authorName}</span>
                  <span className="text-ink-faint">{e.authorTitle}</span>
                  <span className={cx('chip !py-0.5', KIND_TONE[e.kind])}>{e.kind === 'Instruction' ? 'Minute and forward' : e.kind}</span>
                  {e.urgent && <span className="chip !py-0.5 bg-clay-100 text-clay-700">Urgent</span>}
                  <time className="ml-auto font-mono text-[10.5px] text-ink-faint" dateTime={e.at} title={fmtDateTime(e.at)}>{relTime(e.at)}</time>
                </p>
                <p className="mt-1 text-[13px] text-ink whitespace-pre-wrap leading-relaxed rounded-md border border-line-soft bg-card px-3 py-2">{e.text}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-ink-faint">
                  {e.toUserName && <span>Forwarded to <span className="font-semibold text-ink-soft">{e.toUserId === me?.id ? 'you' : e.toUserName}</span></span>}
                  {e.dueDate && <span>Due {fmtDate(e.dueDate)}</span>}
                  {e.attachments?.map((a) => <span key={a.name} className="inline-flex items-center gap-1"><IcPaperclip size={11} />{a.name} ({fileSizeLabel(a.sizeKb)})</span>)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}

      {canAct ? (
        <form className="border-t border-line-soft px-3.5 py-3 space-y-2.5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div role="tablist" aria-label="Type of entry" className="flex flex-wrap gap-1.5">
            {modes.map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => pick(m)}
                className={cx('px-2.5 h-8 rounded-md text-[12px] font-semibold border cursor-pointer transition-colors',
                  mode === m ? 'bg-pine-700 text-white border-pine-700' : 'bg-card text-ink-soft border-line hover:border-pine-300')}>
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
          <p className="text-[11.5px] text-ink-faint">{MODE_HELP[mode]}</p>

          {allowsTo && (
            <div className="grid sm:grid-cols-2 gap-2.5">
              <Field label={needsTo ? 'Forward to' : 'Send on to (optional)'} req={needsTo}>
                <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="">{needsTo ? 'Choose an officer…' : 'Keep with me'}</option>
                  {recipients.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.title}</option>)}
                </select>
              </Field>
              {mode === 'Instruction' && (
                <Field label="Action by (optional)">
                  <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
                </Field>
              )}
            </div>
          )}

          <Field label={mode === 'Response' ? 'Your response' : mode === 'Closed' ? 'Closing note' : 'Your minute'} req>
            <textarea className="textarea" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={mode === 'Instruction' ? 'e.g. Please review the budget annex and advise by Friday.' : mode === 'Response' ? 'e.g. Reviewed. Figures reconcile; revised annex attached.' : 'Write the official minute…'} />
          </Field>

          {!backend && (mode === 'Response' || mode === 'Instruction') && (
            <div>
              <label className="label" htmlFor="mn-files">Attach files (optional)</label>
              <input id="mn-files" type="file" multiple className="input !py-1.5"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 8).map((f) => ({ name: f.name.slice(0, 120), sizeKb: Math.max(1, Math.round(f.size / 1024)) })))} />
              <p className="text-[10.5px] text-ink-faint mt-1">Demo build: the file name and size are recorded on the minute. File contents are stored once object storage is connected.</p>
            </div>
          )}

          {needsTo && (
            <label className="flex items-center gap-2 text-[12px] text-ink-soft cursor-pointer">
              <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Mark as urgent
            </label>
          )}

          {err && <p role="alert" className="text-[12px] text-clay-700">{err}</p>}
          <div className="flex items-center gap-2">
            <button className="btn-primary btn-sm" type="submit" disabled={!text.trim() || (needsTo && !to)}>
              {mode === 'Instruction' ? 'Minute and forward' : mode === 'Response' ? 'Send response' : mode === 'Returned' ? 'Return document' : mode === 'Closed' ? 'Close minuting' : 'Record minute'}
            </button>
            <span className="text-[10.5px] text-ink-faint">Entries cannot be edited or deleted. A correction is a new entry.</span>
          </div>
        </form>
      ) : (
        <p className="border-t border-line-soft px-3.5 py-3 text-[12px] text-ink-faint flex items-center gap-1.5"><IcLock size={12} /> Your role can read this trail but cannot add to it.</p>
      )}

      <div className="border-t border-line-soft px-3.5 py-2">
        <button type="button" className="btn-ghost btn-sm" aria-expanded={showTrail} onClick={() => setShowTrail((s) => !s)}>
          <IcHistory size={12} /> {showTrail ? 'Hide' : 'Show'} full document history
        </button>
        {showTrail && (
          <ul className="mt-2 divide-y divide-line-soft">
            {trail.map((r) => (
              <li key={r.id} className="py-1.5 flex gap-2 text-[12px]">
                <time className="font-mono text-[10.5px] text-ink-faint w-28 shrink-0" dateTime={r.at}>{fmtDateTime(r.at)}</time>
                <span className="text-ink-soft min-w-0"><span className="font-semibold text-ink">{r.who}</span> · {r.what}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
