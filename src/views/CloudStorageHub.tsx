import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { BACKEND_MODE } from '../lib/supabase';
import * as cs from '../lib/storage-service';
import * as docsvc from '../lib/docs-service';
import { fetchBlob } from '../lib/external-edit';
import { CloudConnections } from '../components/CloudStorage';
import { EmptyState, Field, Modal, PageHead, Stat, Tabs } from '../components/ui';
import { cx, fileSizeLabel, relTime } from '../lib/utils';
import { IcArchive, IcDownload, IcEdit, IcFile, IcPlus, IcSearch, IcShield, IcTrash } from '../components/icons';
import { WORD_EXT, SHEET_EXT, WORD_MIME, SHEET_MIME } from '../office/format';

/* IndexedDB local sandbox vault used ONLY when BACKEND_MODE is false, so users can
   genuinely store, browse, open, edit, save back, and download files without storing
   any third-party credentials in the browser. */
const IDB_NAME = 'cortexa-cloud-sandbox-v1';
const IDB_STORE = 'files';
const META_KEY = 'cortexa.cloud.sandbox.conns.v1';

interface LocalCloudConn {
  id: string;
  provider: string;
  label: string;
  scope: 'organisation' | 'personal';
  folder: string;
  connectedAt: string;
}

interface LocalCloudFile {
  id: string;
  connId: string;
  name: string;
  mime: string;
  size: number;
  updatedAt: string;
  sourceDocId?: string;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutFile(rec: LocalCloudFile & { blob: Blob }) {
  const db = await openIdb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbListFiles(connId: string): Promise<LocalCloudFile[]> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result ?? []) as (LocalCloudFile & { blob?: Blob })[];
      resolve(
        all
          .filter((x) => x.connId === connId)
          .map(({ blob: _b, ...rest }) => { void _b; return rest; })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      );
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbGetFile(id: string): Promise<(LocalCloudFile & { blob: Blob }) | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(id);
    req.onsuccess = () => resolve((req.result as (LocalCloudFile & { blob: Blob })) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbDeleteFile(id: string) {
  const db = await openIdb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function loadLocalCloudConns(): LocalCloudConn[] {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) return JSON.parse(raw) as LocalCloudConn[];
  } catch { /* ignore */ }
  return [];
}

function saveLocalCloudConns(conns: LocalCloudConn[]) {
  try { localStorage.setItem(META_KEY, JSON.stringify(conns)); } catch { /* quota */ }
}

const ADAPTER_LABEL: Record<string, string> = {
  oauth: 'OAuth 2.0 Sign-In',
  s3: 'S3-Compatible API',
  webdav: 'WebDAV + App Password',
};

export function CloudStorageHub() {
  const { db, me, org, nav, toast, addDocument, addServerVersion } = useStore();
  const orgId = org?.id ?? '';
  const [tab, setTab] = useState<'files' | 'providers' | 'settings'>('files');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  // Live backend connections
  const [liveConns, setLiveConns] = useState<cs.Connection[]>([]);
  const [liveFiles, setLiveFiles] = useState<cs.RemoteFile[]>([]);

  // Local preview sandbox connections
  const [localConns, setLocalConns] = useState<LocalCloudConn[]>(() => loadLocalCloudConns());
  const [localFiles, setLocalFiles] = useState<LocalCloudFile[]>([]);

  const [activeConnId, setActiveConnId] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [newProvider, setNewProvider] = useState('google_drive');
  const [newLabel, setNewLabel] = useState('');
  const [newFolder, setNewFolder] = useState('CORTEXA');
  const [pushDocId, setPushDocId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const vaultDocs = useMemo(
    () => db.documents.filter((d) => d.orgId === me?.orgId && !d.archived),
    [db.documents, me?.orgId],
  );

  const refreshConns = useCallback(async () => {
    if (BACKEND_MODE && orgId) {
      const r = await cs.listConnections(orgId);
      const connected = (r.data ?? []).filter((c) => c.status === 'Connected');
      setLiveConns(connected);
      setActiveConnId((cur) => (cur && connected.some((x) => x.id === cur) ? cur : connected[0]?.id ?? ''));
    } else {
      const list = loadLocalCloudConns();
      setLocalConns(list);
      setActiveConnId((cur) => (cur && list.some((x) => x.id === cur) ? cur : list[0]?.id ?? ''));
    }
  }, [orgId]);

  useEffect(() => { void refreshConns(); }, [refreshConns]);

  const refreshFiles = useCallback(async (cid: string) => {
    if (!cid) { setLiveFiles([]); setLocalFiles([]); return; }
    setBusy(true);
    try {
      if (BACKEND_MODE) {
        const r = await cs.listRemote(cid);
        if (r.ok && r.data) setLiveFiles((r.data.files ?? []).filter((f) => !f.folder));
        else { setLiveFiles([]); toast(r.error ?? 'Could not list remote files.', 'error'); }
      } else {
        setLocalFiles(await idbListFiles(cid));
      }
    } finally {
      setBusy(false);
    }
  }, [toast]);

  useEffect(() => { if (activeConnId) void refreshFiles(activeConnId); }, [activeConnId, refreshFiles]);

  const handleUploadFromDevice = async (file?: File) => {
    if (!file || !activeConnId) return;
    setBusy(true);
    try {
      if (BACKEND_MODE) {
        const made = await addDocument({
          title: file.name.replace(/\.[^.]+$/, ''), category: 'Other', security: 'Internal',
          fileName: file.name, file, mime: file.type || 'application/octet-stream', sizeKb: Math.max(1, Math.ceil(file.size / 1024)),
        });
        if (!made) { toast('Could not register document before cloud upload.', 'error'); return; }
        const r = await cs.copyToCloud(activeConnId, made.id, file, file.name, false);
        if (!r.ok) { toast(r.error ?? 'Cloud upload failed.', 'error'); return; }
        toast(`Stored ${file.name} in cloud storage`, 'success');
      } else {
        await idbPutFile({
          id: `cf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          connId: activeConnId,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          size: file.size,
          updatedAt: new Date().toISOString(),
          blob: file,
        });
        toast(`Stored ${file.name} in local cloud folder`, 'success');
      }
      await refreshFiles(activeConnId);
    } finally {
      setBusy(false);
    }
  };

  const handlePushVaultDoc = async () => {
    const doc = vaultDocs.find((d) => d.id === pushDocId);
    if (!doc || !activeConnId) return;
    setBusy(true);
    try {
      let blob: Blob;
      if (BACKEND_MODE) {
        const vid = (doc as { currentVersionId?: string }).currentVersionId;
        if (!vid) { toast('This document has no stored file version yet.', 'error'); return; }
        const dl = await docsvc.downloadUrl(vid);
        if (!dl.ok || !dl.data) { toast(dl.error ?? 'Could not read document file.', 'error'); return; }
        blob = await fetchBlob(dl.data.url);
        const r = await cs.copyToCloud(activeConnId, doc.id, blob, dl.data.fileName, false);
        if (!r.ok) { toast(r.error ?? 'Save to cloud failed.', 'error'); return; }
      } else {
        const payload = doc.editorContent ?? doc.body ?? `${doc.title}\nRef: ${doc.fileNumber}`;
        blob = new Blob([payload], { type: doc.mime || 'text/plain' });
        await idbPutFile({
          id: `cf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          connId: activeConnId,
          name: doc.fileName || `${doc.title}.txt`,
          mime: doc.mime || 'text/plain',
          size: blob.size,
          updatedAt: new Date().toISOString(),
          sourceDocId: doc.id,
          blob,
        });
      }
      setPushDocId('');
      toast(`Saved “${doc.title}” to cloud storage`, 'success');
      await refreshFiles(activeConnId);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenInVault = async (fileId: string, fileName: string, mime?: string) => {
    if (!activeConnId) return;
    setBusy(true);
    try {
      if (BACKEND_MODE) {
        // Bring remote file into vault as a fresh document record or new version
        const seedDoc = await addDocument({
          title: fileName.replace(/\.[^.]+$/, ''), category: 'Other', security: 'Internal',
          fileName, mime: mime || 'application/octet-stream', sizeKb: 1,
        });
        if (!seedDoc) return;
        const got = await cs.fetchFromCloud(activeConnId, seedDoc.id, fileId, fileName);
        if (!got.ok || !got.data) { toast(got.error ?? 'Could not download from cloud.', 'error'); return; }
        await addServerVersion(seedDoc.id, got.data, 'Opened from cloud storage');
        nav({ name: 'documents', id: seedDoc.id });
      } else {
        const rec = await idbGetFile(fileId);
        if (!rec) { toast('File not found in local cloud folder.', 'error'); return; }
        let editorContent: string | undefined;
        const isText = rec.mime.startsWith('text/') || rec.name.endsWith(WORD_EXT) || rec.name.endsWith(SHEET_EXT) || rec.mime === WORD_MIME || rec.mime === SHEET_MIME;
        if (rec.mime === 'application/pdf' || /\.pdf$/i.test(rec.name)) {
          const { toBase64 } = await import('../office/loadBody');
          const bytes = new Uint8Array(await rec.blob.arrayBuffer());
          editorContent = JSON.stringify({ sourceName: rec.name, pageCount: 1, annotations: [], inlinePdfBase64: toBase64(bytes) });
        } else if (isText) {
          editorContent = await rec.blob.text();
        }
        const made = await addDocument({
          title: rec.name.replace(/\.[^.]+$/, ''), category: 'Other', security: 'Internal',
          fileName: rec.name, mime: rec.mime, sizeKb: Math.max(1, Math.ceil(rec.size / 1024)),
          editorContent,
        });
        if (made) {
          toast(`Opened “${rec.name}” into Documents Vault`, 'success');
          nav({ name: 'documents', id: made.id });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadLocal = async (fileId: string, name: string) => {
    const rec = await idbGetFile(fileId);
    if (!rec) return;
    const url = URL.createObjectURL(rec.blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleConnectLocal = () => {
    const def = cs.providerDef(newProvider)!;
    const next: LocalCloudConn = {
      id: `lc_${Date.now().toString(36)}`,
      provider: newProvider,
      label: newLabel.trim() || `${def.name} (Preview)`,
      scope: 'organisation',
      folder: newFolder.trim() || 'CORTEXA',
      connectedAt: new Date().toISOString(),
    };
    const all = [next, ...localConns];
    saveLocalCloudConns(all);
    setLocalConns(all);
    setActiveConnId(next.id);
    setAddOpen(false);
    setNewLabel('');
    toast(`Connected ${next.label} (local preview vault)`, 'success');
  };

  const allConnsCount = BACKEND_MODE ? liveConns.length : localConns.length;
  const visibleFiles = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (BACKEND_MODE) return liveFiles.filter((f) => !qq || f.name.toLowerCase().includes(qq));
    return localFiles.filter((f) => !qq || f.name.toLowerCase().includes(qq));
  }, [liveFiles, localFiles, q]);

  return (
    <div className="space-y-4">
      <PageHead
        kicker="Connected storage & document sync"
        title="Cloud storage hub"
        sub="Connect all 12 supported cloud providers, store vault documents, browse folders, open files directly into Word, Sheet, or PDF, and save versions back."
      >
        {!BACKEND_MODE && (
          <button type="button" className="btn-primary" onClick={() => setAddOpen(true)}>
            <IcPlus size={14} /> Connect storage
          </button>
        )}
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Supported providers" value={cs.PROVIDERS.length} tone="pine" sub="OAuth, S3 & WebDAV" />
        <Stat label="Connected stores" value={allConnsCount} tone="steel" sub={BACKEND_MODE ? 'Live server encrypted' : 'Local preview vault'} />
        <Stat label="Files in folder" value={visibleFiles.length} tone="pine" sub="Ready to open or sync" />
        <Stat label="Vault docs ready" value={vaultDocs.length} tone="brass" sub="Available to save" />
      </div>

      {!BACKEND_MODE && (
        <div className="rounded-[12px] border border-brass-300/60 bg-brass-50/70 px-4 py-3 text-[12.5px] text-ink-soft leading-relaxed flex items-start gap-2.5">
          <span className="text-brass-700 mt-0.5 shrink-0"><IcShield size={16} /></span>
          <span>
            <strong className="text-ink">Preview mode:</strong> real third-party cloud credentials (Google Drive, OneDrive, Dropbox, Box, S3, R2, B2, Wasabi, Spaces, MinIO, Nextcloud, ownCloud) are encrypted exclusively by the live server. Connections added here use your browser&apos;s private local storage vault so you can test storing, opening, saving, and downloading documents immediately with zero keys exposed.
          </span>
        </div>
      )}

      <Tabs
        active={tab}
        onChange={(t) => setTab(t as typeof tab)}
        tabs={[
          { id: 'files', label: 'Cloud file manager' },
          { id: 'providers', label: `All ${cs.PROVIDERS.length} providers` },
          { id: 'settings', label: 'Connections & policy' },
        ]}
      />

      {tab === 'files' && (
        allConnsCount === 0 ? (
          <div className="card">
            <EmptyState
              icon={<IcArchive size={20} />}
              title="No cloud storage connected yet"
              body="Connect Google Drive, OneDrive, Dropbox, Box, S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO, Nextcloud, or ownCloud to start saving and opening documents."
            >
              {BACKEND_MODE ? (
                <button type="button" className="btn-primary" onClick={() => setTab('settings')}>Manage connections</button>
              ) : (
                <button type="button" className="btn-primary" onClick={() => setAddOpen(true)}><IcPlus size={14} /> Connect a storage provider</button>
              )}
            </EmptyState>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="card p-3.5 flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Active cloud storage"
                className="input !w-auto min-w-[210px]"
                value={activeConnId}
                onChange={(e) => setActiveConnId(e.target.value)}
              >
                {(BACKEND_MODE ? liveConns : localConns).map((c) => (
                  <option key={c.id} value={c.id}>{c.label} · {cs.providerDef(c.provider)?.name ?? c.provider}</option>
                ))}
              </select>
              <div className="relative flex-1 min-w-[180px]">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
                <input className="input !pl-8" placeholder="Search files in folder…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <input ref={fileRef} type="file" className="hidden" onChange={(e) => { void handleUploadFromDevice(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                <IcPlus size={13} /> Upload file
              </button>
              <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => void refreshFiles(activeConnId)}>
                Refresh
              </button>
            </div>

            {vaultDocs.length > 0 && (
              <div className="card p-3 flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-semibold text-ink-soft mr-1">Save from Documents Vault:</span>
                <select className="input !h-8 !text-[12px] flex-1 min-w-[220px]" value={pushDocId} onChange={(e) => setPushDocId(e.target.value)}>
                  <option value="">Pick a vault document…</option>
                  {vaultDocs.map((d) => <option key={d.id} value={d.id}>{d.fileNumber} — {d.title}</option>)}
                </select>
                <button type="button" className="btn-primary btn-sm !h-8" disabled={busy || !pushDocId} onClick={() => void handlePushVaultDoc()}>
                  Save copy to cloud
                </button>
              </div>
            )}

            <div className="card overflow-hidden">
              {visibleFiles.length === 0 ? (
                <EmptyState icon={<IcFile size={20} />} title="Folder is empty" body="Upload a file from your device or save a copy from the Documents Vault." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px]">
                    <thead>
                      <tr>
                        <th className="th">File name</th>
                        <th className="th">Size</th>
                        <th className="th">Updated</th>
                        <th className="th">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {BACKEND_MODE
                        ? liveFiles.filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase())).map((f) => (
                          <tr key={f.id} className="hover:bg-pine-50/40">
                            <td className="td font-medium text-ink">{f.name}</td>
                            <td className="td ref text-ink-faint">{f.size ? fileSizeLabel(Math.ceil(f.size / 1024)) : '—'}</td>
                            <td className="td text-[12px] text-ink-faint">{f.modified ? relTime(f.modified) : '—'}</td>
                            <td className="td whitespace-nowrap">
                              <button type="button" className="btn-primary btn-sm !h-7" disabled={busy} onClick={() => void handleOpenInVault(f.id, f.name, f.mime)}>
                                <IcEdit size={12} /> Open in Vault
                              </button>
                            </td>
                          </tr>
                        ))
                        : localFiles.filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase())).map((f) => (
                          <tr key={f.id} className="hover:bg-pine-50/40">
                            <td className="td font-medium text-ink">{f.name}</td>
                            <td className="td ref text-ink-faint">{fileSizeLabel(Math.max(1, Math.ceil(f.size / 1024)))}</td>
                            <td className="td text-[12px] text-ink-faint">{relTime(f.updatedAt)}</td>
                            <td className="td whitespace-nowrap">
                              <div className="flex flex-wrap gap-1.5">
                                <button type="button" className="btn-primary btn-sm !h-7" disabled={busy} onClick={() => void handleOpenInVault(f.id, f.name, f.mime)}>
                                  <IcEdit size={12} /> Open in Vault
                                </button>
                                <button type="button" className="btn-ghost btn-sm !h-7" onClick={() => void handleDownloadLocal(f.id, f.name)}>
                                  <IcDownload size={12} /> Download
                                </button>
                                <button
                                  type="button"
                                  className="btn-ghost btn-sm !h-7 !text-clay-600"
                                  onClick={async () => {
                                    await idbDeleteFile(f.id);
                                    await refreshFiles(activeConnId);
                                    toast('Removed from cloud folder', 'info');
                                  }}
                                >
                                  <IcTrash size={12} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {tab === 'providers' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {cs.PROVIDERS.map((p) => {
            const isConn = (BACKEND_MODE ? liveConns : localConns).some((c) => c.provider === p.key);
            return (
              <div key={p.key} className="card p-4 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-[15px] text-ink">{p.name}</h3>
                    <p className="text-[11.5px] text-ink-faint">{ADAPTER_LABEL[p.adapter] ?? p.adapter}</p>
                  </div>
                  <span className={cx('text-[11.5px] font-semibold', isConn ? 'text-moss-700' : 'text-ink-faint')}>
                    {isConn ? 'Connected' : 'Ready'}
                  </span>
                </div>
                <p className="text-[12.5px] text-ink-soft leading-relaxed flex-1">{p.note}</p>
                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    className={isConn ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'}
                    onClick={() => {
                      if (BACKEND_MODE) { setTab('settings'); }
                      else { setNewProvider(p.key); setNewLabel(p.name); setAddOpen(true); }
                    }}
                  >
                    {isConn ? 'Manage' : 'Connect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'settings' && (
        BACKEND_MODE ? (
          <div className="space-y-6">
            <div>
              <h3 className="font-display font-bold text-[15px] text-ink mb-2">Organisation storage</h3>
              <CloudConnections scope="organisation" />
            </div>
            <div>
              <h3 className="font-display font-bold text-[15px] text-ink mb-2">Personal cloud accounts</h3>
              <CloudConnections scope="personal" />
            </div>
          </div>
        ) : (
          <div className="card divide-y divide-line-soft">
            {localConns.length === 0 ? (
              <EmptyState icon={<IcArchive size={20} />} title="No local preview connections" body="Use Connect storage to add any of the 12 providers in local preview mode." />
            ) : localConns.map((c) => (
              <div key={c.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[13.5px] text-ink">{c.label}</p>
                  <p className="text-[12px] text-ink-faint">{cs.providerDef(c.provider)?.name} · Folder: {c.folder} · Connected {relTime(c.connectedAt)}</p>
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-sm !text-clay-600"
                  onClick={() => {
                    const next = localConns.filter((x) => x.id !== c.id);
                    saveLocalCloudConns(next);
                    setLocalConns(next);
                    if (activeConnId === c.id) setActiveConnId(next[0]?.id ?? '');
                    toast('Connection removed', 'info');
                  }}
                >
                  Disconnect
                </button>
              </div>
            ))}
          </div>
        )
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Connect cloud storage (preview vault)"
        subtitle="Creates a private browser-local folder bound to this provider so you can test save, open, and sync workflows safely without exposing secrets."
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setAddOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={handleConnectLocal}>Connect folder</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Provider">
            <select className="input" value={newProvider} onChange={(e) => setNewProvider(e.target.value)}>
              {cs.PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.name} — {ADAPTER_LABEL[p.adapter]}</option>)}
            </select>
          </Field>
          <Field label="Connection label"><input className="input" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="e.g. Executive Google Drive" /></Field>
          <Field label="Target folder / bucket prefix"><input className="input" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="CORTEXA" /></Field>
          <p className="text-[12px] text-ink-faint">{cs.providerDef(newProvider)?.note}</p>
        </div>
      </Modal>
    </div>
  );
}
