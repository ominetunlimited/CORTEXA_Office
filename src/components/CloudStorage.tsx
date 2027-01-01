import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Modal, Field, Toggle, EmptyState } from './ui';
import { BACKEND_MODE } from '../lib/supabase';
import * as cs from '../lib/storage-service';
import * as docsvc from '../lib/docs-service';
import { fetchBlob } from '../lib/external-edit';
import { IcPlus, IcArchive } from './icons';
import { cx, relTime } from '../lib/utils';

/* Honest labelling: every provider is built to its published interface and tested against recorded mocks.
   Add a provider key here only after it has been run against the real service from this installation. */
const VERIFIED_LIVE: string[] = [];

const STATUS_CHIP: Record<cs.Connection['status'], string> = {
  Pending: 'chip bg-sand-100 text-ink-soft', Connected: 'chip bg-moss-100 text-moss-700', 'Needs attention': 'chip bg-clay-100 text-clay-700',
};

/** Add, test and remove cloud storage connections. "organisation" is for administrators, "personal" for any member. */
export function CloudConnections({ scope }: { scope: cs.Connection['scope'] }) {
  const { org, me, toast, nav } = useStore();
  const orgId = org?.id ?? '';
  const [rows, setRows] = useState<cs.Connection[] | null>(null);
  const [policy, setPolicyState] = useState<cs.StoragePolicy>({ allowOrganisation: true, allowPersonal: true });
  const [adding, setAdding] = useState(false);
  const [entering, setEntering] = useState<cs.Connection | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmId, setConfirmId] = useState('');

  const load = useCallback(async () => {
    if (!orgId || !BACKEND_MODE) return;
    const [r, p] = await Promise.all([cs.listConnections(orgId), cs.getPolicy(orgId)]);
    setRows((r.data ?? []).filter((c) => c.scope === scope && (scope === 'organisation' || c.createdBy === me?.id)));
    setPolicyState(p);
  }, [orgId, scope, me?.id]);
  useEffect(() => { void load(); }, [load]);

  // returning from a provider's sign-in page
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('cloud');
    if (!q || scope !== 'organisation' && scope !== 'personal') return;
    const text: Record<string, string> = { connected: 'Cloud storage connected.', cancelled: 'Sign-in was cancelled.', expired: 'The sign-in took too long. Please try again.', failed: 'The connection could not be completed. Check the details and try again.', notconfigured: 'This provider has not been set up on this CORTEXA installation yet.' };
    setMsg(text[q] ?? ''); window.history.replaceState({}, '', window.location.pathname); void load();
  }, [load, scope]);

  if (!BACKEND_MODE) return (
    <EmptyState
      icon={<IcArchive size={20} />}
      title="Open the Cloud Storage Hub"
      body="Real third-party credentials (Google Drive, OneDrive, Dropbox, Box, S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO, Nextcloud, ownCloud) are encrypted exclusively by the live server. Use the Cloud Storage Hub to preview connecting all 12 providers and storing, opening, and saving documents locally."
    >
      <button type="button" className="btn-primary" onClick={() => nav({ name: 'cloud' })}>Open Cloud Storage Hub</button>
    </EmptyState>
  );

  const allowed = scope === 'organisation' ? policy.allowOrganisation : policy.allowPersonal;
  const act = async (id: string, what: 'test' | 'signin' | 'disconnect' | 'remove') => {
    setBusy(id + what); setMsg('');
    if (what === 'remove') { const r = await cs.removeConnection(id); setMsg(r.ok ? 'Connection removed.' : r.error ?? ''); setConfirmId(''); }
    else if (what === 'test') { const r = await cs.testConnection(id); setMsg(r.ok ? 'The connection works.' : r.error ?? ''); }
    else if (what === 'disconnect') { const r = await cs.disconnect(id); setMsg(r.ok ? 'Credentials removed. The connection can be set up again later.' : r.error ?? ''); }
    else { const r = await cs.beginSignIn(id); if (r.ok && r.data) { window.location.href = r.data.url; return; } setMsg(r.error ?? ''); }
    setBusy(''); void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-ink-soft max-w-2xl">
          {scope === 'organisation'
            ? 'Connect storage the whole organisation can save copies to and bring files back from. Staff still need permission to download or add versions to each document.'
            : 'Connect your own cloud account. Only you can see and use it. Copies you save there leave an entry in the organisation audit trail.'}
        </p>
        <button className="btn-primary btn-sm ml-auto" disabled={!allowed} onClick={() => setAdding(true)}><IcPlus size={13} /> Add storage</button>
      </div>
      {!allowed && <p role="status" className="text-[12.5px] text-clay-700">Your organisation has switched {scope} cloud storage off.</p>}
      {msg && <p role="status" className="text-[12.5px] text-ink">{msg}</p>}
      {rows === null ? <p className="text-[13px] text-ink-soft">Loading…</p> : rows.length === 0 ? (
        <EmptyState icon={<IcArchive size={20} />} title="No cloud storage connected" body="Choose from Google Drive, OneDrive, Dropbox, Box, Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO, Nextcloud or ownCloud." />
      ) : (
        <ul className="divide-y divide-line border border-line rounded-xl bg-paper">
          {rows.map((c) => {
            const def = cs.providerDef(c.provider);
            const mine = c.createdBy === me?.id;
            return (
              <li key={c.id} className="p-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[13.5px] text-ink">{c.label} <span className="font-normal text-ink-soft">· {def?.name}</span></p>
                  <p className="text-[12px] text-ink-soft">{c.lastCheckedAt ? `Checked ${relTime(c.lastCheckedAt)}` : 'Not yet checked'}{c.lastError ? ` · ${c.lastError}` : ''}</p>
                  {!VERIFIED_LIVE.includes(c.provider) && <p className="text-[11.5px] text-ink-soft">Built to the provider's published interface. Not yet verified against the live service.</p>}
                </div>
                <span className={cx('ml-auto', STATUS_CHIP[c.status])}>{c.status}</span>
                <div className="flex flex-wrap gap-2">
                  {mine && def?.adapter === 'oauth' && <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void act(c.id, 'signin')}>{c.status === 'Connected' ? 'Sign in again' : 'Sign in'}</button>}
                  {mine && def?.adapter !== 'oauth' && c.status !== 'Connected' && <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => setEntering(c)}>Enter keys</button>}
                  {c.status !== 'Pending' && <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void act(c.id, 'test')}>{busy === c.id + 'test' ? 'Testing…' : 'Test'}</button>}
                  {c.status !== 'Pending' && mine && <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void act(c.id, 'disconnect')}>Remove credentials</button>}
                  {confirmId === c.id
                    ? <button className="btn-brass btn-sm" disabled={!!busy} onClick={() => void act(c.id, 'remove')}>Really remove</button>
                    : <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => setConfirmId(c.id)}>Remove</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {scope === 'organisation' && <PolicyToggles orgId={orgId} policy={policy} onChange={() => void load()} />}
      <AddConnection open={adding} onClose={() => setAdding(false)} scope={scope} orgId={orgId} onDone={(note) => { setAdding(false); toast(note); void load(); }} />
      <EnterKeys conn={entering} onClose={() => setEntering(null)} onDone={() => { setEntering(null); toast('Connected'); void load(); }} />
    </div>
  );
}

function PolicyToggles({ orgId, policy, onChange }: { orgId: string; policy: cs.StoragePolicy; onChange: () => void }) {
  const [err, setErr] = useState('');
  const set = async (p: cs.StoragePolicy) => { setErr(''); const r = await cs.setPolicy(orgId, p); if (!r.ok) setErr(r.error ?? ''); onChange(); };
  return (
    <div className="border border-line rounded-xl p-3 space-y-2 bg-paper">
      <p className="font-semibold text-[13px] text-ink">What staff may connect</p>
      <label className="flex items-center gap-3 text-[13px] text-ink-soft"><Toggle checked={policy.allowOrganisation} onChange={(v) => void set({ ...policy, allowOrganisation: v })} /> Organisation cloud storage (set up by administrators)</label>
      <label className="flex items-center gap-3 text-[13px] text-ink-soft"><Toggle checked={policy.allowPersonal} onChange={(v) => void set({ ...policy, allowPersonal: v })} /> Personal cloud accounts (each person's own)</label>
      <p className="text-[12px] text-ink-soft">Switching a kind off stops new connections. It does not delete existing ones, and CORTEXA storage is unaffected.</p>
      {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
    </div>
  );
}

function FieldsFor({ def, vals, set, secrets }: { def: cs.ProviderDef; vals: Record<string, string>; set: (k: string, v: string) => void; secrets: boolean }) {
  return (
    <>
      {!secrets && def.config.map((f) => (
        <Field key={f.key} label={f.label + (f.optional ? ' (optional)' : '')}><input className="input" value={vals[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} /></Field>
      ))}
      {secrets && def.secrets.map((f) => (
        <Field key={f.key} label={f.label}><input className="input" type="password" autoComplete="off" value={vals[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} /></Field>
      ))}
    </>
  );
}

function AddConnection({ open, onClose, scope, orgId, onDone }: { open: boolean; onClose: () => void; scope: cs.Connection['scope']; orgId: string; onDone: (note: string) => void }) {
  const [provider, setProvider] = useState('google_drive');
  const [label, setLabel] = useState('');
  const [config, setConfig] = useState<Record<string, string>>({});
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const def = cs.providerDef(provider)!;
  useEffect(() => { setConfig({}); setSecret({}); setErr(''); }, [provider, open]);

  const submit = async () => {
    setBusy(true); setErr('');
    const made = await cs.createConnection(orgId, scope, provider, label || def.name, config);
    if (!made.ok || !made.data) { setBusy(false); setErr(made.error ?? ''); return; }
    if (def.adapter === 'oauth') {
      const r = await cs.beginSignIn(made.data);
      if (r.ok && r.data) { window.location.href = r.data.url; return; }
      setBusy(false); onDone(`Added. Sign-in is not available yet: ${r.error ?? 'try again later.'}`); return;
    }
    const r = await cs.saveCredentials(made.data, secret);
    setBusy(false);
    if (!r.ok) { onDone(`Added, but the connection failed: ${r.error}`); return; }
    onDone('Connected');
  };

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Add cloud storage" subtitle={scope === 'organisation' ? 'For the whole organisation' : 'Your own account'}
      footer={<><button className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Working…' : def.adapter === 'oauth' ? 'Continue to sign in' : 'Connect'}</button></>}>
      <div className="space-y-3">
        <Field label="Provider">
          <select className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
            {cs.PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
        </Field>
        <p className="text-[12.5px] text-ink-soft">{def.note}</p>
        <Field label="Name for this connection"><input className="input" maxLength={80} value={label} placeholder={def.name} onChange={(e) => setLabel(e.target.value)} /></Field>
        <FieldsFor def={def} vals={config} set={(k, v) => setConfig((c) => ({ ...c, [k]: v }))} secrets={false} />
        {def.adapter !== 'oauth' && <FieldsFor def={def} vals={secret} set={(k, v) => setSecret((c) => ({ ...c, [k]: v }))} secrets />}
        {def.adapter !== 'oauth' && <p className="text-[12px] text-ink-soft">Keys are encrypted on the server and are never shown again. Use a key limited to the one bucket or folder CORTEXA needs.</p>}
        {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
      </div>
    </Modal>
  );
}

function EnterKeys({ conn, onClose, onDone }: { conn: cs.Connection | null; onClose: () => void; onDone: () => void }) {
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setSecret({}); setErr(''); }, [conn?.id]);
  const def = conn ? cs.providerDef(conn.provider) : undefined;
  if (!conn || !def) return null;
  const submit = async () => {
    setBusy(true); setErr('');
    const r = await cs.saveCredentials(conn.id, secret);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? ''); return; }
    onDone();
  };
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={`Keys for ${conn.label}`} subtitle={def.name}
      footer={<><button className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Checking…' : 'Save and test'}</button></>}>
      <div className="space-y-3">
        <FieldsFor def={def} vals={secret} set={(k, v) => setSecret((c) => ({ ...c, [k]: v }))} secrets />
        {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
      </div>
    </Modal>
  );
}

/** Copy a document to the person's chosen cloud storage, or bring a file back as a new version. */
export function DocumentCloud({ open, onClose, docId, title, versionId }: { open: boolean; onClose: () => void; docId: string; title: string; versionId?: string }) {
  const { org, addServerVersion } = useStore();
  const orgId = org?.id ?? '';
  const [conns, setConns] = useState<cs.Connection[]>([]);
  const [cid, setCid] = useState('');
  const [mode, setMode] = useState<'save' | 'back'>('save');
  const [asDoc, setAsDoc] = useState(false);
  const [files, setFiles] = useState<cs.RemoteFile[] | null>(null);
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ text: string; url?: string } | null>(null);

  useEffect(() => {
    if (!open || !orgId) return;
    setErr(''); setDone(null); setFiles(null); setPick('');
    void cs.listConnections(orgId).then((r) => { const ok = (r.data ?? []).filter((c) => c.status === 'Connected'); setConns(ok); setCid((p) => p || ok[0]?.id || ''); });
  }, [open, orgId]);
  const sel = conns.find((c) => c.id === cid);

  const save = async () => {
    if (!versionId || !sel) return;
    setBusy(true); setErr(''); setDone(null);
    const d = await docsvc.downloadUrl(versionId);
    if (!d.ok || !d.data) { setBusy(false); setErr(d.error ?? 'The file could not be read.'); return; }
    let blob: Blob;
    try { blob = await fetchBlob(d.data.url); } catch { setBusy(false); setErr('The file could not be read.'); return; }
    const r = await cs.copyToCloud(sel.id, docId, blob, d.data.fileName, asDoc && sel.provider === 'google_drive');
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? ''); return; }
    setDone({ text: `Saved to ${sel.label} as ${r.data?.file.name}.`, url: r.data?.file.url });
  };
  const browse = async () => {
    if (!sel) return;
    setBusy(true); setErr(''); setFiles(null);
    const r = await cs.listRemote(sel.id);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? ''); return; }
    setFiles((r.data?.files ?? []).filter((f) => !f.folder));
  };
  const bring = async () => {
    const f = files?.find((x) => x.id === pick);
    if (!f || !sel) return;
    setBusy(true); setErr('');
    const got = await cs.fetchFromCloud(sel.id, docId, f.id, f.name);
    if (!got.ok || !got.data) { setBusy(false); setErr(got.error ?? ''); return; }
    const r = await addServerVersion(docId, got.data, note.trim() || `Brought back from ${sel.label}`);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? ''); return; }
    setDone({ text: `${f.name} is now the newest version.` });
  };

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Cloud storage" subtitle={title}
      footer={<button className="btn-ghost" disabled={busy} onClick={onClose}>Close</button>}>
      {conns.length === 0 ? (
        <p className="text-[13px] text-ink-soft">No connected cloud storage yet. Administrators connect organisation storage under Admin, Cloud storage. Anyone can connect a personal account under My account, Cloud storage.</p>
      ) : (
        <div className="space-y-3 text-[13px] text-ink-soft">
          <div className="flex gap-2">
            <button className={cx('btn-sm', mode === 'save' ? 'btn-primary' : 'btn-ghost')} onClick={() => { setMode('save'); setDone(null); setErr(''); }}>Save a copy</button>
            <button className={cx('btn-sm', mode === 'back' ? 'btn-primary' : 'btn-ghost')} onClick={() => { setMode('back'); setDone(null); setErr(''); }}>Bring a file back</button>
          </div>
          <Field label="Cloud storage"><select className="input" value={cid} onChange={(e) => { setCid(e.target.value); setFiles(null); setDone(null); }}>{conns.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.scope === 'personal' ? 'mine' : 'organisation'})</option>)}</select></Field>
          {mode === 'save' ? (
            <>
              <p>Sends the current version as a copy. The document in CORTEXA is not changed and the copy is recorded in the audit trail.</p>
              {sel?.provider === 'google_drive' && <label className="flex items-center gap-2"><input type="checkbox" checked={asDoc} onChange={(e) => setAsDoc(e.target.checked)} /> Open as a Google Doc so it can be edited online (Word files only)</label>}
              <button className="btn-primary" disabled={busy || !versionId} onClick={() => void save()}>{busy ? 'Saving…' : 'Save a copy to the cloud'}</button>
            </>
          ) : (
            <>
              <p>Pick the edited file in your cloud storage. It becomes a new version here and the earlier versions are kept. A Google Doc is brought back as a Word file.</p>
              <button className="btn-ghost" disabled={busy} onClick={() => void browse()}>{busy && !files ? 'Looking…' : 'Show files'}</button>
              {files && (files.length === 0 ? <p>No files found in that folder.</p> : (
                <>
                  <ul className="max-h-48 overflow-auto border border-line rounded-lg divide-y divide-line">
                    {files.map((f) => <li key={f.id}><label className="flex items-center gap-2 p-2 cursor-pointer"><input type="radio" name="cloudfile" checked={pick === f.id} onChange={() => setPick(f.id)} /> <span className="text-ink">{f.name}</span>{f.modified && <span className="ml-auto text-[11.5px]">{relTime(f.modified)}</span>}</label></li>)}
                  </ul>
                  <Field label="What changed?"><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                  <button className="btn-primary" disabled={busy || !pick} onClick={() => void bring()}>{busy ? 'Bringing it back…' : 'Add as a new version'}</button>
                </>
              ))}
            </>
          )}
          {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
          {done && <p role="status" className="text-[12.5px] text-ink">{done.text} {done.url && <a className="underline" href={done.url} target="_blank" rel="noopener noreferrer">Open it</a>}</p>}
        </div>
      )}
    </Modal>
  );
}
