import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Drawer, EmptyState, Field, Modal } from './ui';
import { IcLink, IcPlus, IcTrash } from './icons';
import { cx, fmtDate, relTime } from '../lib/utils';
import {
  ENTERPRISE_EVENT, eid, futureDate, loadEnterprise, updateEnterprise,
  type EnterpriseState, type LocalConnectWorkspace,
} from '../lib/enterprise-modules';

export function ConnectLocalWorkspaces() {
  const { db, me, nav, toast } = useStore();
  const orgId = me?.orgId ?? 'org_demo';
  const [state, setState] = useState<EnterpriseState>(() => loadEnterprise(orgId));
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '', partnerName: '', partnerEmail: '', role: 'Lead' as LocalConnectWorkspace['role'],
    purpose: '', expiresAt: futureDate(60),
  });
  const [commentText, setCommentText] = useState('');
  const [commentKind, setCommentKind] = useState<'comment' | 'minute' | 'decision'>('comment');
  const [actionTitle, setActionTitle] = useState('');
  const [shareDocId, setShareDocId] = useState('');

  useEffect(() => {
    setState(loadEnterprise(orgId));
    const sync = () => setState(loadEnterprise(orgId));
    window.addEventListener(ENTERPRISE_EVENT, sync);
    return () => window.removeEventListener(ENTERPRISE_EVENT, sync);
  }, [orgId]);

  const mutate = (fn: (d: EnterpriseState) => void) => setState(updateEnterprise(fn, orgId));
  const workspaces = state.connectWorkspaces.filter((w) => !w.orgId || w.orgId === orgId);
  const sel = workspaces.find((w) => w.id === selectedId);
  const vaultDocs = useMemo(
    () => db.documents.filter((d) => d.orgId === me?.orgId && !d.archived),
    [db.documents, me?.orgId],
  );

  const createWorkspace = () => {
    if (!form.title.trim() || !form.partnerName.trim()) {
      toast('Enter workspace title and partner organisation.', 'error');
      return;
    }
    const now = new Date().toISOString();
    const ws: LocalConnectWorkspace = {
      id: eid('cws'), orgId, title: form.title.trim(), partnerName: form.partnerName.trim(),
      partnerEmail: form.partnerEmail.trim(), role: form.role, purpose: form.purpose.trim(),
      status: 'Open', expiresAt: form.expiresAt || undefined, sharedDocIds: [],
      comments: [{ id: eid('cc'), author: me?.name ?? 'User', text: 'External collaboration workspace opened.', at: now, kind: 'minute' }],
      actions: [], createdAt: now, updatedAt: now,
    };
    mutate((d) => { d.connectWorkspaces.unshift(ws); });
    setCreating(false);
    setForm({ title: '', partnerName: '', partnerEmail: '', role: 'Lead', purpose: '', expiresAt: futureDate(60) });
    setSelectedId(ws.id);
    toast('External workspace created', 'success');
  };

  const shareVaultDoc = (ws: LocalConnectWorkspace) => {
    const doc = vaultDocs.find((d) => d.id === shareDocId);
    if (!doc) return;
    if (doc.security === 'Highly Confidential') {
      toast('Blocked by security policy: Highly Confidential records cannot be shared into external workspaces.', 'error');
      return;
    }
    mutate((d) => {
      const hit = d.connectWorkspaces.find((x) => x.id === ws.id);
      if (hit && !hit.sharedDocIds.includes(doc.id)) {
        hit.sharedDocIds.push(doc.id);
        hit.updatedAt = new Date().toISOString();
        hit.comments.push({ id: eid('cc'), author: me?.name ?? 'User', text: `Shared document ${doc.fileNumber} (${doc.title}).`, at: new Date().toISOString(), kind: 'minute' });
      }
    });
    setShareDocId('');
    toast(`Shared “${doc.title}” with ${ws.partnerName}`, 'success');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-[15px] text-ink">External collaboration workspaces</h3>
          <p className="text-[12.5px] text-ink-faint">Invite partner organisations, share non-restricted vault records, record review minutes, and track shared actions.</p>
        </div>
        <button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}>
          <IcPlus size={13} /> New workspace
        </button>
      </div>

      {workspaces.length === 0 ? (
        <div className="card">
          <EmptyState icon={<IcLink size={20} />} title="No external workspaces yet" body="Open a scoped workspace to collaborate safely with donors, auditors, regulators, or partner firms." />
        </div>
      ) : (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {workspaces.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setSelectedId(w.id)}
              className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-pine-50/60 transition-colors cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[14px] text-ink truncate">{w.title}</p>
                <p className="text-[12px] text-ink-faint mt-0.5">
                  {w.partnerName}{w.partnerEmail ? ` (${w.partnerEmail})` : ''} · {w.sharedDocIds.length} doc{w.sharedDocIds.length === 1 ? '' : 's'} · {w.actions.filter((a) => !a.done).length} open action{w.actions.filter((a) => !a.done).length === 1 ? '' : 's'}{w.expiresAt ? ` · Expires ${fmtDate(w.expiresAt)}` : ''}
                </p>
              </div>
              <span className="text-[12px] font-semibold text-pine-700 shrink-0">{w.status}</span>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New external collaboration workspace"
        subtitle="Partners see only records explicitly shared into this workspace."
        w="max-w-lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={createWorkspace}>Open workspace</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Workspace title" req><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Annual Audit Evidence Pack" /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Partner organisation" req><input className="input" value={form.partnerName} onChange={(e) => setForm({ ...form, partnerName: e.target.value })} /></Field>
            <Field label="Partner email"><input type="email" className="input" value={form.partnerEmail} onChange={(e) => setForm({ ...form, partnerEmail: e.target.value })} /></Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Your role">
              <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as LocalConnectWorkspace['role'] })}>
                {['Lead', 'Reviewer', 'Observer'].map((r) => <option key={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="Access expiry"><input type="date" className="input" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></Field>
          </div>
          <Field label="Purpose & scope"><textarea className="textarea" rows={2} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} /></Field>
        </div>
      </Modal>

      {sel && (
        <Drawer
          open
          onClose={() => setSelectedId(null)}
          w="max-w-2xl"
          title={<span className="font-display font-bold text-[15px] text-ink">{sel.title}</span>}
          subtitle={`${sel.partnerName} · ${sel.status}${sel.expiresAt ? ` · Expires ${fmtDate(sel.expiresAt)}` : ''}`}
          footer={
            <div className="flex flex-wrap justify-between gap-2 w-full">
              <button
                type="button"
                className="btn-ghost btn-sm !text-clay-600"
                onClick={() => {
                  mutate((d) => { d.connectWorkspaces = d.connectWorkspaces.filter((x) => x.id !== sel.id); });
                  setSelectedId(null);
                  toast('Workspace removed', 'info');
                }}
              >
                <IcTrash size={13} /> Delete
              </button>
              <select
                aria-label="Workspace status"
                className="input !h-8 !text-[12px] !w-auto"
                value={sel.status}
                onChange={(e) => mutate((d) => { const w = d.connectWorkspaces.find((x) => x.id === sel.id); if (w) w.status = e.target.value as LocalConnectWorkspace['status']; })}
              >
                {['Open', 'Completed', 'Archived'].map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          }
        >
          <div className="space-y-4">
            {sel.purpose && <p className="text-[13px] text-ink-soft leading-relaxed">{sel.purpose}</p>}

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Shared vault documents ({sel.sharedDocIds.length})</p>
              {sel.sharedDocIds.length === 0 ? (
                <p className="text-[12px] text-ink-faint">No vault documents shared yet. Highly Confidential records are automatically blocked.</p>
              ) : (
                <div className="divide-y divide-line-soft border border-line-soft rounded-md">
                  {sel.sharedDocIds.map((docId) => {
                    const doc = vaultDocs.find((x) => x.id === docId);
                    if (!doc) return null;
                    return (
                      <div key={docId} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
                        <button type="button" className="text-left min-w-0 flex-1 hover:text-pine-700 cursor-pointer" onClick={() => nav({ name: 'documents', id: doc.id })}>
                          <span className="font-mono text-[11px] text-pine-700 mr-2">{doc.fileNumber}</span>
                          <span className="font-medium text-ink">{doc.title}</span>
                        </button>
                        <button type="button" className="text-[11.5px] text-clay-600 cursor-pointer hover:underline" onClick={() => mutate((d) => { const w = d.connectWorkspaces.find((x) => x.id === sel.id); if (w) w.sharedDocIds = w.sharedDocIds.filter((y) => y !== docId); })}>
                          Unshare
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex gap-2">
                <select className="input !h-8 !text-[12px] flex-1 min-w-0" value={shareDocId} onChange={(e) => setShareDocId(e.target.value)}>
                  <option value="">Share document directly from vault…</option>
                  {vaultDocs.filter((d) => !sel.sharedDocIds.includes(d.id)).map((d) => (
                    <option key={d.id} value={d.id}>{d.fileNumber} — {d.title} ({d.security})</option>
                  ))}
                </select>
                <button type="button" className="btn-ghost btn-sm !h-8 shrink-0" disabled={!shareDocId} onClick={() => shareVaultDoc(sel)}>Share</button>
              </div>
            </div>

            <div className="card p-3.5 space-y-2">
              <p className="label">Shared actions ({sel.actions.length})</p>
              {sel.actions.map((ac) => (
                <label key={ac.id} className="flex items-center gap-2.5 py-1.5 text-[13px] cursor-pointer">
                  <input type="checkbox" checked={ac.done} onChange={() => mutate((d) => { const w = d.connectWorkspaces.find((x) => x.id === sel.id); const a = w?.actions.find((y) => y.id === ac.id); if (a) a.done = !a.done; })} />
                  <span className={cx('flex-1', ac.done && 'line-through text-ink-faint')}>{ac.title}</span>
                  <span className="text-[11.5px] text-ink-faint">{ac.owner}</span>
                </label>
              ))}
              <div className="flex gap-2 pt-1">
                <input className="input !h-8 !text-[12px] flex-1" placeholder="Raise a shared action…" value={actionTitle} onChange={(e) => setActionTitle(e.target.value)} />
                <button type="button" className="btn-ghost btn-sm !h-8" disabled={!actionTitle.trim()} onClick={() => { mutate((d) => { const w = d.connectWorkspaces.find((x) => x.id === sel.id); if (w) w.actions.push({ id: eid('ca'), title: actionTitle.trim(), owner: sel.partnerName, done: false }); }); setActionTitle(''); }}>
                  Add
                </button>
              </div>
            </div>

            <div className="card p-3.5 space-y-2.5">
              <p className="label">Scoped comments, minutes &amp; decisions ({sel.comments.length})</p>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {sel.comments.map((cm) => (
                  <div key={cm.id} className="border-b border-line-soft last:border-0 pb-2 text-[12.5px]">
                    <p className="text-ink-faint text-[11px]"><strong className="text-ink">{cm.author}</strong> · {cm.kind} · {relTime(cm.at)}</p>
                    <p className="text-ink-soft mt-0.5 leading-relaxed">{cm.text}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <select className="input !h-8 !text-[12px] !w-auto" value={commentKind} onChange={(e) => setCommentKind(e.target.value as typeof commentKind)}>
                  <option value="comment">Comment</option>
                  <option value="minute">Minute</option>
                  <option value="decision">Decision</option>
                </select>
                <input className="input !h-8 !text-[12px] flex-1 min-w-[160px]" placeholder="Add entry visible in this workspace…" value={commentText} onChange={(e) => setCommentText(e.target.value)} />
                <button type="button" className="btn-primary btn-sm !h-8" disabled={!commentText.trim()} onClick={() => { mutate((d) => { const w = d.connectWorkspaces.find((x) => x.id === sel.id); if (w) w.comments.push({ id: eid('cc'), author: me?.name ?? 'User', text: commentText.trim(), at: new Date().toISOString(), kind: commentKind }); }); setCommentText(''); }}>
                  Post
                </button>
              </div>
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
