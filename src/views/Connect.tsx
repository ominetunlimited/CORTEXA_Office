/* CORTEXA Connect. Self-contained, with its own internal navigation, so the same screen serves a member inside the
   workspace shell and an invited individual who belongs to no organisation. */
import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Confirm, EmptyState, Field, Modal, PageHead, Tabs, ToastHost, TableSkeleton } from '../components/ui';
import { IcLink, IcChat, IcArrowRight } from '../components/icons';
import { cx } from '../lib/utils';
import * as cn from '../lib/connect-service';
import { loadChatState, getUnreadCount } from '../lib/chat-service';
import type { Action, ActionStatus, Decision, EntryKind, Home, Item, Marks, Visibility, Workspace } from '../lib/connect-service';
import type { Result } from '../lib/identity';
import { KINDS, KIND_LABEL, Thread, VisibilityFields, nameOf, when, type ViewProps } from './ConnectThread';
import { ConnectNetworkPanels, type ConnectNetworkTab } from '../components/ConnectNetworkPanels';
import { ConnectLocalWorkspaces } from '../components/ConnectLocalWorkspaces';

/* The viewer brings the PDF and Word renderers with it, so it is fetched only when a file is opened. */
const ConnectViewer = lazy(() => import('./ConnectViewer'));

function openDownload(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
}

const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const DECISION: Record<Decision, string> = { accepted: 'Accepted', changes_requested: 'Changes requested', rejected: 'Rejected' };
const TONE: Record<string, string> = {
  accepted: 'bg-pine-50 text-pine-700', resolved: 'bg-pine-50 text-pine-700', changes_requested: 'bg-brass-400/20 text-brass-600',
  awaiting_response: 'bg-brass-400/20 text-brass-600', reopened: 'bg-brass-400/20 text-brass-600', rejected: 'bg-clay-50 text-clay-700',
};
const Tag = ({ v, label }: { v: string; label?: string }) => <span className={cx('chip', TONE[v] ?? 'bg-line-soft text-ink-soft')}>{label ?? words(v)}</span>;
const EVENT: Record<string, string> = {
  'workspace.created': 'opened the workspace', 'participant.invited': 'invited', 'participant.joined': 'joined', 'participant.declined': 'declined the invitation',
  'participant.removed': 'removed', 'participant.left': 'left', 'workspace.open': 'reopened the workspace', 'workspace.completed': 'marked the workspace completed',
  'workspace.archived': 'archived the workspace', 'document.submitted': 'submitted', 'document.revised': 'revised', 'review.accepted': 'accepted',
  'review.changes_requested': 'requested changes to', 'review.rejected': 'rejected', 'action.raised': 'raised an action:',
  'action.acknowledged': 'acknowledged:', 'action.in_progress': 'started work on:', 'action.awaiting_response': 'sent a response on:',
  'action.resolved': 'resolved:', 'action.rejected': 'did not accept the response on:', 'action.reopened': 'reopened:',
  'entry.comment': 'added a comment', 'entry.observation': 'added an observation', 'entry.minute': 'added a minute',
  'entry.correction': 'asked for a correction', 'entry.clarification': 'asked for clarification',
  'thread.resolved': 'resolved a comment thread', 'thread.reopened': 'reopened a comment thread',
};

export function Connect({ standalone = false }: { standalone?: boolean }) {
  const { backend, org, toast, nav, me } = useStore();
  const orgId = standalone ? null : org?.id ?? null;
  const [list, setList] = useState<Home | null>(null);
  const [ws, setWs] = useState<Workspace | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [netTab, setNetTab] = useState<'rooms' | ConnectNetworkTab>('rooms');

  const load = useCallback(async () => {
    if (!backend) return;
    setErr('');
    const r = await cn.home(orgId);
    if (r.ok && r.data) setList(r.data); else setErr(r.error ?? 'Connect could not be loaded.');
  }, [backend, orgId]);
  useEffect(() => { setWs(null); void load(); }, [load]);

  const openSeat = useCallback(async (seat: string) => {
    const r = await cn.open(seat);
    if (r.ok && r.data) { setWs(r.data); setErr(''); return true; }
    setWs(null); setErr(r.error ?? 'That workspace is not available to you.'); return false;
  }, []);

  /* Every change goes to the server and then the screen is read again, so what shows is what was recorded. */
  const act = useCallback(async (run: () => Promise<Result<unknown>>, done: string) => {
    setBusy(true);
    const r = await run();
    setBusy(false);
    if (!r.ok) { toast(r.error ?? 'That did not work.', 'error'); return false; }
    toast(done, 'success');
    if (ws) { const again = await cn.open(ws.me.seat); if (again.ok && again.data) setWs(again.data); else { setWs(null); void load(); } }
    else void load();
    return true;
  }, [ws, toast, load]);

  if (!backend) {
    const chatState = loadChatState();
    const connectRooms = chatState.channels.filter((ch) => ch.kind === 'connect');
    return (
      <div className="max-w-5xl space-y-5">
        <PageHead
          kicker="External collaboration"
          title="CORTEXA Connect"
          sub="Work directly with partner organisations and external liaisons. They see only what is shared into a Connect workspace, never your internal register."
        >
          <button type="button" className="btn-primary" onClick={() => nav({ name: 'chat', tab: 'connect' })}>
            <IcChat size={15} /> Open Connect Chat
          </button>
        </PageHead>

        <Tabs
          active={netTab}
          onChange={(t) => setNetTab(t as 'rooms' | ConnectNetworkTab)}
          tabs={[
            { id: 'rooms', label: 'Partner rooms' },
            { id: 'directory', label: 'Verified directory' },
            { id: 'intake', label: 'Intake receipts' },
            { id: 'bids', label: 'Sealed bids' },
          ]}
        />

        {netTab !== 'rooms' ? (
          <ConnectNetworkPanels active={netTab} />
        ) : (
          <>
        <div className="rounded-[12px] border border-line bg-surface-elevated/60 px-4 py-3 text-[12.5px] text-ink-soft leading-relaxed">
          Create scoped external collaboration workspaces below, share non-restricted vault records, record review minutes, and track partner actions. Cross-organisation live email invitations require your signed-in backend server workspace.
        </div>

        <ConnectLocalWorkspaces />

        {connectRooms.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<IcLink size={20} />}
              title="No Connect rooms yet"
              body="Open Office Chat to start a new partner channel linked to an external organisation."
            />
          </div>
        ) : (
          <div className="card divide-y divide-line-soft overflow-hidden">
            {connectRooms.map((ch) => {
              const unread = me ? getUnreadCount(chatState, me, ch.id) : 0;
              const partnerNames = ch.partnerOrgs?.length ? ch.partnerOrgs.join(', ') : 'External partner';
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => nav({ name: 'chat', id: ch.id, tab: 'connect' })}
                  className="w-full flex flex-wrap items-center gap-3 px-4 py-4 text-left hover:bg-surface-elevated/60 transition-colors cursor-pointer"
                >
                  <span className="w-10 h-10 rounded-[12px] border border-line bg-surface-elevated grid place-items-center text-pine-600 shrink-0">
                    <IcLink size={17} />
                  </span>
                  <span className="flex-1 min-w-[210px]">
                    <span className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink">{ch.name}</span>
                      {unread > 0 && (
                        <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-pine-600 text-white tabular-nums">
                          {unread} new
                        </span>
                      )}
                    </span>
                    <span className="block text-[12px] text-ink-soft mt-0.5">{ch.description}</span>
                    <span className="block text-[11px] font-mono text-ink-faint mt-1">
                      {ch.connectRef || 'CONNECT'} · {partnerNames} · {ch.memberIds.length} internal staff
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-pine-600 shrink-0">
                    Open thread <IcArrowRight size={14} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>
    );
  }

  const body = ws
    ? <WorkspaceView ws={ws} busy={busy} act={act} onBack={() => { setWs(null); void load(); }} onRefresh={() => void openSeat(ws.me.seat)} />
    : (
      <>
        <PageHead kicker="Collaboration" title="CORTEXA Connect" sub="Work with other organisations and people. They see only what is shared into a workspace, never your own records.">
          <button className="btn-ghost" onClick={() => void load()}>Refresh</button>
          {list?.can_create && <button className="btn-primary" onClick={() => setCreating(true)}>New workspace</button>}
        </PageHead>
        <div className="mb-4">
          <Tabs
            active={netTab}
            onChange={(t) => setNetTab(t as 'rooms' | ConnectNetworkTab)}
            tabs={[
              { id: 'rooms', label: 'Partner workspaces' },
              { id: 'directory', label: 'Verified directory' },
              { id: 'intake', label: 'Intake receipts' },
              { id: 'bids', label: 'Sealed bids' },
            ]}
          />
        </div>
        {netTab !== 'rooms' ? <ConnectNetworkPanels active={netTab} /> : (
          <>
        {err && <p role="alert" className="mb-3 rounded-lg border border-line bg-paper px-3 py-2 text-[13px] text-clay-700">{err}</p>}
        {!list && !err && <TableSkeleton rows={4} cols={4} />}
        {list?.needs_plan && <p role="note" className="mb-3 rounded-lg border border-line bg-paper px-3 py-2 text-[12.5px] text-ink-soft">Opening a new workspace needs a paid plan or the free trial (Workspace settings, then Plan). Joining a workspace you are invited to is free.</p>}
        {list?.invitations.map((i) => {
          const forOrg = i.kind === 'organisation';
          const canAccept = !forOrg || list.can_accept_for_org;
          return (
            <section key={i.id} className="card p-4 mb-3" aria-label={`Invitation: ${i.title}`}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brass-600">Invitation from {i.from}</p>
              <h2 className="font-display font-bold text-[16px] text-ink mt-0.5">{i.title} <span className="ref text-ink-faint">{i.ref}</span></h2>
              {i.purpose && <p className="text-[13px] text-ink-soft mt-1">{i.purpose}</p>}
              <p className="text-[12px] text-ink-faint mt-1">
                {forOrg ? `For your organisation${org && !standalone ? `, joining as ${org.name}` : ''}` : 'For you personally'} · {i.role === 'observer' ? 'read only' : 'participant'}
                {i.expires_at ? ` · access ends ${day(i.expires_at)}` : ''}
              </p>
              {!canAccept && <p className="text-[12px] text-clay-700 mt-1">{orgId ? 'Someone in your organisation who may share documents externally must accept this.' : 'This invitation is for an organisation. Create your organisation below, or ask your administrator to add you to it, then accept.'}</p>}
              <div className="flex gap-2 mt-3">
                <button className="btn-primary btn-sm" disabled={busy || !canAccept} onClick={() => void act(() => cn.respond(i.id, true, forOrg ? orgId : null), 'You have joined the workspace.')}>Accept</button>
                <button className="btn-ghost btn-sm" disabled={busy} onClick={() => void act(() => cn.respond(i.id, false, null), 'Invitation declined.')}>Decline</button>
              </div>
            </section>
          );
        })}
        {list && list.workspaces.length === 0 && list.invitations.length === 0 && (
          <div className="card"><EmptyState icon={<IcLink size={20} />} title="No shared workspaces yet" body={list.can_create ? 'Open one, then invite the organisations and people you work with.' : 'When another organisation invites you, the invitation appears here.'} /></div>
        )}
        {!!list?.workspaces.length && (
          <div className="card divide-y divide-line-soft overflow-hidden">
            {list.workspaces.map((w) => (
              <button key={w.seat} data-record={w.title} data-ref={w.ref} data-open onClick={() => void openSeat(w.seat)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-pine-50/70 cursor-pointer">
                <span className="flex-1 min-w-[200px]">
                  <span className="block text-[14px] font-semibold text-ink">{w.title}</span>
                  <span className="block text-[11.5px] text-ink-faint">{w.ref} · {w.participants} participant{w.participants === 1 ? '' : 's'} · you act as {w.as}{w.kind === 'individual' ? ' (personally)' : ''}</span>
                </span>
                <Tag v={w.role} />
                {w.status !== 'open' && <Tag v={w.status} />}
              </button>
            ))}
          </div>
        )}
          </>
        )}
        <CreateModal open={creating} onClose={() => setCreating(false)} onCreate={async (title, purpose) => {
          const r = await cn.create(orgId!, title, purpose);
          if (!r.ok || !r.data) { toast(r.error ?? 'The workspace could not be opened.', 'error'); return; }
          setCreating(false); toast('Workspace opened. Invite the people you work with.', 'success'); await openSeat(r.data);
        }} />
      </>
    );

  return <div className="max-w-5xl">{body}{standalone && <ToastHost />}</div>;
}

function CreateModal({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (title: string, purpose: string) => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setTitle(''); setPurpose(''); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="New shared workspace" subtitle="Your organisation leads it. You decide who joins and when access ends."
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || title.trim().length < 3} onClick={async () => { setBusy(true); await onCreate(title, purpose); setBusy(false); }}>Open workspace</button></>}>
      <div className="space-y-3">
        <Field label="Title" req><input className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Quarterly reporting, GBV project" /></Field>
        <Field label="Purpose"><textarea className="textarea" rows={3} maxLength={2000} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function WorkspaceView({ ws, busy, act, onBack, onRefresh }: ViewProps & { onBack: () => void; onRefresh: () => void }) {
  const [tab, setTab] = useState('documents');
  const [marks, setMarks] = useState<Marks>(cn.noMarks);
  const [viewing, setViewing] = useState<{ version: string; focus: string | null } | null>(null);
  const { toast } = useStore();
  /* Read again whenever the workspace is, so a mark just added or resolved shows at once. */
  useEffect(() => {
    let live = true;
    void cn.marks(ws.me.seat).then((r) => { if (!live) return; if (r.ok && r.data) setMarks(r.data); else toast(r.error ?? 'Page marks could not be loaded.', 'error'); });
    return () => { live = false; };
  }, [ws, toast]);
  const view = useCallback((version: string, focus?: string) => setViewing({ version, focus: focus ?? null }), []);
  const close = useCallback(() => setViewing(null), []);
  const w = ws.workspace;
  const active = ws.participants.filter((p) => p.status === 'active' && !p.expired).length;
  return (
    <>
      <button className="btn-ghost btn-sm mb-3" onClick={onBack}>← All workspaces</button>
      <PageHead kicker={w.ref} title={w.title} sub={w.purpose || undefined}>
        <button className="btn-ghost" onClick={onRefresh}>Refresh</button>
      </PageHead>
      <p className="text-[12px] text-ink-faint mb-3">
        You are acting as <strong className="text-ink-soft">{ws.me.name}</strong> ({ws.me.role}).
        {w.status !== 'open' && <> This workspace is <strong className="text-ink-soft">{w.status}</strong>: it can be read, not changed.</>}
      </p>
      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'documents', label: `Documents (${ws.items.length})` }, { id: 'discussion', label: `Discussion (${ws.entries.length})` },
        { id: 'actions', label: `Actions (${ws.actions.filter((a) => a.status !== 'resolved').length})` }, { id: 'participants', label: `Participants (${active})` },
        { id: 'history', label: 'History' },
      ]} />
      <div className="mt-4">
        {tab === 'documents' && <Documents ws={ws} busy={busy} act={act} marks={marks} view={view} />}
        {tab === 'discussion' && <Discussion ws={ws} busy={busy} act={act} marks={marks} view={view} />}
        {tab === 'actions' && <Actions ws={ws} busy={busy} act={act} />}
        {tab === 'participants' && <Participants ws={ws} busy={busy} act={act} />}
        {tab === 'history' && (
          <ul className="card divide-y divide-line-soft">
            {ws.events.map((e, i) => (
              <li key={i} className="px-4 py-2.5 text-[13px] text-ink-soft">
                <strong className="text-ink">{e.by}</strong> ({nameOf(ws, e.participant)}) {EVENT[e.action] ?? words(e.action)} {e.detail}
                <span className="block text-[11.5px] text-ink-faint">{when(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewing && (
        <Suspense fallback={<p role="status" className="text-[13px] text-ink-faint">Opening…</p>}>
          <ConnectViewer ws={ws} busy={busy} act={act} marks={marks} versionId={viewing.version} focus={viewing.focus} onClose={close} onVersion={view} />
        </Suspense>
      )}
    </>
  );
}

type Reading = ViewProps & { marks: Marks; view: (version: string, focus?: string) => void };

function Documents({ ws, busy, act, marks, view }: Reading) {
  const [upload, setUpload] = useState<{ item?: Item } | null>(null);
  const [deciding, setDeciding] = useState<{ version: string; decision: Decision; label: string } | null>(null);
  const [reason, setReason] = useState('');
  const { toast } = useStore();
  const download = async (v: { path: string; file_name: string }) => {
    const r = await cn.fileUrl(v);
    if (r.ok && r.data) openDownload(r.data, v.file_name); else toast(r.error ?? 'Could not download the file.', 'error');
  };
  return (
    <div className="space-y-3">
      {ws.me.can_submit && <button className="btn-primary" onClick={() => setUpload({})}>Submit a document</button>}
      {ws.items.length === 0 && <div className="card"><EmptyState icon={<IcLink size={20} />} title="Nothing shared yet" body="Documents submitted here are copies. Each revision is kept alongside the ones before it." /></div>}
      {ws.items.map((it) => (
        <section key={it.id} className="card p-4" aria-label={it.title}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-[15px] text-ink">{it.title}</h2>
              <p className="text-[11.5px] text-ink-faint">Submitted by {it.participant === ws.me.seat ? 'your side' : nameOf(ws, it.participant)}</p>
            </div>
            {it.participant === ws.me.seat && ws.me.can_submit && <button className="btn-ghost btn-sm" onClick={() => setUpload({ item: it })}>Upload revision</button>}
          </div>
          <ol className="mt-2 divide-y divide-line-soft">
            {it.versions.map((v, i) => (
              <li key={v.id} data-record={v.file_name} className="py-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-[13px] font-semibold text-ink">Version {v.no}{i === 0 && it.versions.length > 1 ? ' (latest)' : ''}</span>
                  <button className="text-[13px] text-pine-600 hover:underline cursor-pointer break-all text-left" aria-label={`Open ${v.file_name}`} onClick={() => view(v.id)}>{v.file_name}</button>
                  <span className="text-[11.5px] text-ink-faint">{Math.max(1, Math.round(v.size / 1024)).toLocaleString('en-GB')} KB · {v.by} · {when(v.at)}</span>
                  <button className="btn-ghost btn-sm" aria-label={`Download ${v.file_name}`} onClick={() => void download(v)}>Download</button>
                </div>
                {(() => {
                  const open = ws.entries.filter((e) => !e.parent && e.item === it.id && e.version_no === v.no && !marks.resolved[e.id]).length;
                  return open ? <button className="text-[12px] text-brass-600 hover:underline cursor-pointer mt-0.5" onClick={() => view(v.id)}>{open} open comment{open === 1 ? '' : 's'}</button> : null;
                })()}
                {v.note && <p className="text-[12.5px] text-ink-soft mt-0.5">{v.note}</p>}
                {v.reviews.map((r, n) => (
                  <p key={n} className="text-[12px] text-ink-soft mt-1"><Tag v={r.decision} label={DECISION[r.decision]} /> {nameOf(ws, r.participant)} ({r.by}, {when(r.at)}){r.reason ? `: ${r.reason}` : ''}</p>
                ))}
                {i === 0 && ws.me.can_review && it.participant !== ws.me.seat && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {(['accepted', 'changes_requested', 'rejected'] as Decision[]).map((d) => (
                      <button key={d} className="btn-ghost btn-sm" disabled={busy} onClick={() => { setReason(''); setDeciding({ version: v.id, decision: d, label: `${it.title}, version ${v.no}` }); }}>
                        {d === 'accepted' ? 'Accept' : d === 'rejected' ? 'Reject' : 'Request changes'}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <Modal open={!!deciding} onClose={() => setDeciding(null)} title={deciding ? DECISION[deciding.decision] : ''} subtitle={deciding?.label}
        footer={<><button className="btn-ghost" onClick={() => setDeciding(null)}>Cancel</button>
          <button className="btn-primary" disabled={busy || (deciding?.decision !== 'accepted' && !reason.trim())} onClick={async () => { if (deciding && await act(() => cn.review(ws.me.seat, deciding.version, deciding.decision, reason), 'Your decision has been recorded.')) setDeciding(null); }}>Record decision</button></>}>
        <p className="text-[12.5px] text-ink-soft mb-3">This records your side&rsquo;s position in the workspace. It does not approve anything inside any organisation.</p>
        <Field label={deciding?.decision === 'accepted' ? 'Remarks (optional)' : 'Reason'} req={deciding?.decision !== 'accepted'}>
          <textarea className="textarea" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
      <UploadModal ws={ws} target={upload} onClose={() => setUpload(null)} act={act} busy={busy} />
    </div>
  );
}

function UploadModal({ ws, target, onClose, act, busy }: ViewProps & { target: { item?: Item } | null; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (target) { setFile(null); setTitle(''); setNote(''); } }, [target]);
  const revision = target?.item;
  return (
    <Modal open={!!target} onClose={onClose} title={revision ? 'Upload a revision' : 'Submit a document'} subtitle={revision?.title}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || !file || (!revision && !title.trim())} onClick={async () => { if (file && await act(() => cn.submitFile(ws.me.seat, file, { item: revision?.id, title: title.trim(), note }), 'Submitted. The other participants can now see it.')) onClose(); }}>{busy ? 'Submitting…' : 'Share with participants'}</button></>}>
      <div className="space-y-3">
        <p className="text-[12.5px] text-ink-soft">Everyone in this workspace will be able to open this file. Export CORTEXA Word, Sheet or PDF drafts to Word or PDF first.</p>
        <Field label="File" req hint="Up to 50 MB"><input className="input pt-1.5" type="file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !revision && !title) setTitle(f.name.replace(/\.[^.]+$/, '')); }} /></Field>
        {!revision && <Field label="Title" req><input className="input" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>}
        <Field label="Covering note"><textarea className="textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function Discussion({ ws, busy, act, marks, view }: Reading) {
  const [kind, setKind] = useState<EntryKind>('comment');
  const [body, setBody] = useState('');
  const [item, setItem] = useState('');
  const [locator, setLocator] = useState('');
  const [vis, setVis] = useState<Visibility>('everyone');
  const [named, setNamed] = useState<string[]>([]);
  return (
    <div className="space-y-3">
      {ws.me.can_write && (
        <form className="card p-4 space-y-3" aria-label="Add to the discussion" onSubmit={async (ev) => {
          ev.preventDefault();
          if (await act(() => cn.post(ws.me.seat, { kind, body, item: item || null, locator, visibility: vis, visibleTo: named }), 'Added.')) { setBody(''); setLocator(''); }
        }}>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Kind"><select className="input" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
            <Field label="About"><select className="input" value={item} onChange={(e) => setItem(e.target.value)}><option value="">The workspace</option>{ws.items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></Field>
            <Field label="Page or section"><input className="input" maxLength={200} value={locator} onChange={(e) => setLocator(e.target.value)} placeholder="e.g. page 3, para 2" /></Field>
          </div>
          <Field label="Text" req><textarea className="textarea" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <VisibilityFields ws={ws} vis={vis} setVis={setVis} named={named} setNamed={setNamed} />
          <button className="btn-primary" disabled={busy || !body.trim() || (vis === 'named' && named.length === 0)}>Add</button>
        </form>
      )}
      {ws.entries.length === 0 && <p className="text-[13px] text-ink-faint">No comments or minutes yet.</p>}
      {ws.entries.filter((e) => !e.parent).map((e) => {
        const version = marks.anchors[e.id]?.version ?? marks.texts[e.id]?.version ?? ws.items.find((i) => i.id === e.item)?.versions.find((v) => v.no === e.version_no)?.id;
        return <Thread key={e.id} ws={ws} busy={busy} act={act} marks={marks} e={e} onShow={version ? () => view(version, e.id) : undefined} />;
      })}
    </div>
  );
}

/* Mirrors the rules the database enforces, so only changes that will be accepted are offered. */
function nextSteps(ws: Workspace, a: Action): { status: ActionStatus; label: string; needsNote?: boolean }[] {
  const s = a.status, out: { status: ActionStatus; label: string; needsNote?: boolean }[] = [];
  if (ws.me.seat === a.responsible) {
    if (s === 'open' || s === 'reopened') out.push({ status: 'acknowledged', label: 'Acknowledge' });
    if (['open', 'reopened', 'acknowledged', 'rejected'].includes(s)) out.push({ status: 'in_progress', label: 'Start work' });
    if (['open', 'reopened', 'acknowledged', 'in_progress', 'rejected'].includes(s)) out.push({ status: 'awaiting_response', label: 'Send response' });
  }
  if (ws.me.seat === a.raised_by) {
    if (s !== 'resolved') out.push({ status: 'resolved', label: 'Mark resolved' });
    if (s === 'awaiting_response') out.push({ status: 'rejected', label: 'Not accepted', needsNote: true });
    if (s === 'resolved') out.push({ status: 'reopened', label: 'Reopen', needsNote: true });
  }
  return out;
}

function Actions({ ws, busy, act }: ViewProps) {
  const [f, setF] = useState({ description: '', responsible: '', due: '', priority: 'Normal', item: '' });
  const [move, setMove] = useState<{ action: Action; status: ActionStatus; label: string; needsNote?: boolean } | null>(null);
  const [note, setNote] = useState('');
  const can = ws.participants.filter((p) => p.status === 'active' && !p.expired && p.role !== 'observer');
  return (
    <div className="space-y-3">
      {ws.me.can_write && (
        <form className="card p-4 space-y-3" aria-label="Raise an action" onSubmit={async (ev) => {
          ev.preventDefault();
          if (await act(() => cn.addAction(ws.me.seat, { ...f, due: f.due || null, item: f.item || null }), 'Action raised.')) setF({ description: '', responsible: '', due: '', priority: 'Normal', item: '' });
        }}>
          <Field label="What needs to be done" req><textarea className="textarea" rows={2} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <div className="grid sm:grid-cols-4 gap-3">
            <Field label="Responsible" req><select className="input" value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })}><option value="">Choose</option>{can.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === ws.me.seat ? ' (you)' : ''}</option>)}</select></Field>
            <Field label="Due"><input type="date" className="input" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
            <Field label="Priority"><select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{['Low', 'Normal', 'High', 'Urgent'].map((p) => <option key={p}>{p}</option>)}</select></Field>
            <Field label="Document"><select className="input" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}><option value="">None</option>{ws.items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></Field>
          </div>
          <button className="btn-primary" disabled={busy || f.description.trim().length < 3 || !f.responsible}>Raise action</button>
          <p className="text-[11.5px] text-ink-faint">Actions are visible to everyone in the workspace.</p>
        </form>
      )}
      {ws.actions.length === 0 && <p className="text-[13px] text-ink-faint">No shared actions yet.</p>}
      {ws.actions.map((a) => (
        <article key={a.id} className="card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-[14px] font-semibold text-ink break-words flex-1 min-w-[200px]">{a.description}</p>
            <span className="flex gap-1.5">{a.overdue && <span className="chip bg-clay-50 text-clay-700">Overdue</span>}<Tag v={a.status} /></span>
          </div>
          <p className="text-[12px] text-ink-faint mt-1">
            Raised by {nameOf(ws, a.raised_by)} · Responsible: {nameOf(ws, a.responsible)} · {a.priority}{a.due_date ? ` · due ${day(a.due_date)}` : ''}
          </p>
          {a.responsible === ws.me.seat && ws.me.can_write && (
            <label className="mt-2 flex items-center gap-2 text-[12px] text-ink-faint">Assigned to
              <select className="input !w-auto !h-7.5 text-[12px]" value={a.assignee ?? ''} disabled={busy} onChange={(e) => void act(() => cn.assignAction(ws.me.seat, a.id, e.target.value || null), 'Assignment saved.')}>
                <option value="">Nobody yet</option>{ws.representatives.map((r) => <option key={r.user} value={r.user}>{r.name}</option>)}
              </select>
            </label>
          )}
          {a.log.length > 1 && (
            <ul className="mt-2 space-y-0.5 border-l-2 border-line pl-3">
              {a.log.slice(1).map((l, i) => <li key={i} className="text-[12px] text-ink-soft">{words(l.status)} by {l.by} ({nameOf(ws, l.participant)}), {when(l.at)}{l.note ? `: ${l.note}` : ''}</li>)}
            </ul>
          )}
          {ws.me.can_write && (
            <div className="flex flex-wrap gap-2 mt-2">
              {nextSteps(ws, a).map((s) => <button key={s.status} className="btn-ghost btn-sm" disabled={busy} onClick={() => { setNote(''); setMove({ action: a, ...s }); }}>{s.label}</button>)}
            </div>
          )}
        </article>
      ))}
      <Modal open={!!move} onClose={() => setMove(null)} title={move?.label ?? ''} subtitle={move?.action.description}
        footer={<><button className="btn-ghost" onClick={() => setMove(null)}>Cancel</button>
          <button className="btn-primary" disabled={busy || (move?.needsNote && !note.trim())} onClick={async () => { if (move && await act(() => cn.updateAction(ws.me.seat, move.action.id, move.status, note), 'Action updated.')) setMove(null); }}>Confirm</button></>}>
        <Field label={move?.needsNote ? 'Reason' : 'Note (optional)'} req={move?.needsNote}><textarea className="textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}

const mailWords = (m: cn.MailState) => {
  if (m.expired) return 'Invitation expired';
  if (m.state === 'sent') return `Email sent ${m.sent_at ? when(m.sent_at) : ''}`;
  if (m.state === 'failed') return 'Email could not be delivered';
  if (m.state === 'suppressed') return `Email not sent: ${m.reason ?? 'no longer applies'}`;
  if (m.state === 'none') return 'No email sent';
  return 'Email waiting to be sent';
};

function Participants({ ws, busy, act }: ViewProps) {
  const { users, toast, backend } = useStore();
  const [f, setF] = useState({ kind: 'organisation' as 'organisation' | 'individual', name: '', email: '', role: 'participant', ends: '' });
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [rep, setRep] = useState('');
  const seat = ws.me.seat;
  const [mail, setMail] = useState<Record<string, cn.MailState>>({});
  const waiting = ws.participants.filter((p) => p.status === 'invited').map((p) => p.id).join();
  useEffect(() => {
    let live = true;
    if (ws.me.can_manage && waiting) void cn.invitationStatus(seat).then((r) => { if (live && r.ok) setMail(r.data ?? {}); });
    return () => { live = false; };
  }, [seat, waiting, ws]);
  const message = (name: string, email: string, personal: boolean) =>
    `Hello ${name},\n\nYou are invited to the CORTEXA Connect workspace "${ws.workspace.title}" (${ws.workspace.ref}).\n\n1. Go to ${window.location.origin}${personal ? '/?guest=1' : ''}\n2. ${personal ? 'Create a personal account, or sign in,' : 'Sign in to your organisation, or register it,'} using this email address: ${email}\n3. Open Connect and accept the invitation.\n`;
  const copy = async (name: string, email: string, personal: boolean) => {
    try { await navigator.clipboard.writeText(message(name, email, personal)); toast('Invitation message copied. Send it by email or chat.', 'success'); }
    catch { toast('Could not copy. Send them the address of this site and ask them to use the invited email.', 'error'); }
  };
  const spare = backend ? users.filter((u) => u.active && !ws.representatives.some((r) => r.user === u.id)) : [];
  return (
    <div className="space-y-3">
      <div className="card divide-y divide-line-soft">
        {ws.participants.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
            <span className="flex-1 min-w-[180px]">
              <span className="block text-[13.5px] font-semibold text-ink">{p.name}{p.id === seat ? ' (you)' : ''}</span>
              <span className="block text-[11.5px] text-ink-faint">{p.kind === 'organisation' ? 'Organisation' : 'Individual'} · {p.role}{p.email ? ` · ${p.email}` : ''}{p.expires_at ? ` · access ${p.expired ? 'ended' : 'ends'} ${day(p.expires_at)}` : ''}</span>
            </span>
            {p.status !== 'active' && <Tag v={p.status} />}
            {p.status === 'invited' && mail[p.id] && <span className="text-[11.5px] text-ink-faint">{mailWords(mail[p.id])}</span>}
            {p.status === 'invited' && ws.me.can_manage && ws.workspace.status === 'open' && <button className="btn-ghost btn-sm" disabled={busy} onClick={() => void act(() => cn.resendInvitation(seat, p.id), 'Invitation queued again.')}>Send again</button>}
            {p.status === 'invited' && ws.me.can_manage && p.email && <button className="btn-ghost btn-sm" onClick={() => void copy(p.name, p.email!, p.kind === 'individual')}>Copy invitation message</button>}
            {ws.me.can_manage && p.role !== 'lead' && ['active', 'invited'].includes(p.status) && <button className="btn-ghost btn-sm" onClick={() => setRemoving(p)}>{p.status === 'invited' ? 'Withdraw' : 'Remove'}</button>}
          </div>
        ))}
      </div>
      {ws.me.can_manage && ws.workspace.status === 'open' && (
        <form className="card p-4 space-y-3" aria-label="Invite a participant" onSubmit={async (ev) => {
          ev.preventDefault();
          const ends = f.ends ? new Date(`${f.ends}T23:59:59`).toISOString() : null;
          if (await act(() => cn.invite(seat, f.kind, f.email, f.name, f.role, ends), 'Invitation recorded. Its email is queued; the list above shows when it has gone.')) setF({ ...f, name: '', email: '' });
        }}>
          <p className="text-[13px] font-semibold text-ink">Invite an organisation or a person</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Inviting"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'organisation' | 'individual' })}><option value="organisation">An organisation (company, NGO, government body…)</option><option value="individual">An individual</option></select></Field>
            <Field label={f.kind === 'organisation' ? 'Organisation name' : 'Person’s name'} req><input className="input" maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label={f.kind === 'organisation' ? 'Email of the officer who will accept' : 'Their email'} req><input type="email" className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Access"><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="participant">Participant (submit, review, comment)</option><option value="observer">Observer (read only)</option></select></Field>
            <Field label="Access ends" hint="Leave empty for no end date"><input type="date" className="input" value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} /></Field>
          </div>
          <button className="btn-primary" disabled={busy || !f.name.trim() || !f.email.includes('@')}>Invite</button>
        </form>
      )}
      {ws.me.can_represent && (
        <section className="card p-4" aria-label="Your representatives">
          <p className="text-[13px] font-semibold text-ink">Who acts for your organisation here</p>
          <p className="text-[12px] text-ink-faint">Owners and administrators always can. Add others who need to work in this workspace.</p>
          <ul className="mt-2 divide-y divide-line-soft">
            {ws.representatives.map((r) => (
              <li key={r.user} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
                {r.name}
                {ws.representatives.length > 1 && <button className="btn-ghost btn-sm" disabled={busy} onClick={() => void act(() => cn.setRepresentative(seat, r.user, false), 'Representative removed.')}>Remove</button>}
              </li>
            ))}
          </ul>
          {spare.length > 0 && (
            <div className="flex gap-2 mt-2">
              <select aria-label="Member to add as representative" className="input" value={rep} onChange={(e) => setRep(e.target.value)}><option value="">Choose a member</option>{spare.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              <button className="btn-ghost" disabled={busy || !rep} onClick={async () => { if (await act(() => cn.setRepresentative(seat, rep, true), 'Representative added.')) setRep(''); }}>Add</button>
            </div>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {ws.me.can_manage && ws.workspace.status === 'open' && <button className="btn-ghost" disabled={busy} onClick={() => void act(() => cn.setStatus(seat, 'completed'), 'Workspace marked completed.')}>Mark completed</button>}
        {ws.me.can_manage && ws.workspace.status === 'completed' && <button className="btn-ghost" disabled={busy} onClick={() => void act(() => cn.setStatus(seat, 'archived'), 'Workspace archived.')}>Archive</button>}
        {ws.me.can_manage && ws.workspace.status !== 'open' && <button className="btn-ghost" disabled={busy} onClick={() => void act(() => cn.setStatus(seat, 'open'), 'Workspace reopened.')}>Reopen</button>}
        {ws.me.role !== 'lead' && (ws.me.kind === 'individual' || ws.me.can_represent) && <button className="btn-ghost" onClick={() => setRemoving({ id: seat, name: ws.me.name })}>Leave workspace</button>}
      </div>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} title={removing?.id === seat ? 'Leave this workspace?' : `Remove ${removing?.name}?`}
        body={removing?.id === seat ? 'You will lose access to its documents and discussion. What your side already submitted stays with the others.' : 'They lose access at once. What they already submitted or decided stays on the record.'}
        confirmLabel={removing?.id === seat ? 'Leave' : 'Remove'} onConfirm={() => { const id = removing!.id; void act(() => cn.remove(seat, id), 'Access removed.'); }} />
    </div>
  );
}
