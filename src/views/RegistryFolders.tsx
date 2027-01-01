import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import {
  JACKET_COLORS,
  REGISTRY_EVENT,
  acknowledgeTransit,
  addFolioToFolder,
  addFolderCrossRef,
  coSignDisposalCert,
  createDispatch,
  createFolder,
  deliverDispatch,
  executeHandoverPack,
  issueVerificationCode,
  loadRegistry,
  revokeVerificationCode,
  sendFolderInTransit,
  setFolderLegalHold,
  toggleFolioRedaction,
  type DispatchEntry,
  type FolioEntry,
  type JacketColorKey,
  type RegistryFolder,
} from '../lib/registry-suite';
import { BrandLogoBadge } from './NotFound';
import { QrMatrix } from '../components/QrMatrix';
import { SignaturePad } from '../components/SignaturePad';
import {
  Avatar,
  CompletionBanner,
  CopyActionButton,
  EmptyState,
  Field,
  Modal,
  PageHead,
  Tabs,
  Toggle,
} from '../components/ui';
import {
  IcArchive,
  IcArrowRight,
  IcCheck,
  IcEye,
  IcFile,
  IcLink,
  IcLock,
  IcPlus,
  IcPrinter,
  IcSearch,
  IcSend,
  IcShield,
  IcUsers,
  IcVerified,
  IcX,
} from '../components/icons';
import { cx, fmtDate, fmtDateTime, relTime } from '../lib/utils';

type SubTab = 'folders' | 'transit' | 'dispatch' | 'verify' | 'handover';

export function RegistryFolders() {
  const { db, me, org, users, departments, nav, toast } = useStore();
  const [reg, setReg] = useState(() => loadRegistry());
  const [tab, setTab] = useState<SubTab>('folders');
  const [q, setQ] = useState('');
  const [colorFilter, setColorFilter] = useState<JacketColorKey | 'all'>('all');
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [qrFolder, setQrFolder] = useState<RegistryFolder | null>(null);

  useEffect(() => {
    const sync = () => setReg(loadRegistry());
    window.addEventListener(REGISTRY_EVENT, sync);
    return () => window.removeEventListener(REGISTRY_EVENT, sync);
  }, []);

  const folders = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return reg.folders
      .filter((f) => colorFilter === 'all' || f.color === colorFilter)
      .filter((f) => !qq || [f.fileCode, f.title, f.departmentName, f.holderName, f.location.room, f.location.box].some((s) => s.toLowerCase().includes(qq)));
  }, [reg.folders, q, colorFilter]);

  const inTransitCount = reg.transit.filter((t) => t.status === 'in_transit').length;
  const openFolder = reg.folders.find((f) => f.id === openFolderId) ?? null;

  const TABS = [
    { id: 'folders', label: 'Folders & jackets', count: reg.folders.length },
    { id: 'transit', label: 'Transit book', count: inTransitCount || undefined },
    { id: 'dispatch', label: 'Dispatch book', count: reg.dispatches.length },
    { id: 'verify', label: 'Verify & QR seals', count: reg.verifications.length },
    { id: 'handover', label: 'Handover & relief' },
  ];

  return (
    <div>
      <PageHead
        kicker="Traditional registry · modernised"
        title="Folders, Jackets & Custody"
        sub="Colour-coded file jackets, volumes, sequential folio indexes, desk-to-desk transit books, dispatch signatures, printable QR shelf labels, and officer handover packs."
      >
        <button type="button" className="btn-primary" onClick={() => setNewOpen(true)}>
          <IcPlus size={14} /> New folder / volume
        </button>
      </PageHead>

      <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as SubTab)} />

      <div className="mt-4">
        {tab === 'folders' && (
          <div className="space-y-4">
            {/* Search & colour-coding filter */}
            <div className="card p-3 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
                <input className="input !pl-8" placeholder="Search file code, jacket title, holder, room or box…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setColorFilter('all')}
                  className={cx(
                    'px-2.5 h-8 rounded-md text-[11.5px] font-medium border cursor-pointer transition-colors',
                    colorFilter === 'all' ? 'bg-pine-900 text-white border-pine-900' : 'bg-card text-ink-soft border-line hover:text-ink',
                  )}
                >
                  All colours
                </button>
                {(Object.keys(JACKET_COLORS) as JacketColorKey[]).map((k) => {
                  const meta = JACKET_COLORS[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setColorFilter(k)}
                      title={`${meta.label} — ${meta.usage}`}
                      className={cx(
                        'px-2.5 h-8 rounded-md text-[11.5px] font-medium border cursor-pointer flex items-center gap-1.5 transition-colors',
                        colorFilter === k ? 'bg-card text-ink border-pine-600' : 'bg-card text-ink-soft border-line hover:text-ink',
                      )}
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.swatch }} />
                      <span className="hidden sm:inline">{meta.label.split(' / ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {folders.length === 0 ? (
              <div className="card">
                <EmptyState icon={<IcArchive size={20} />} title="No matching file jackets" body="Create a colour-coded folder or volume to start numbering folios and tracking custody." />
              </div>
            ) : (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {folders.map((f) => {
                  const cm = JACKET_COLORS[f.color];
                  const pendingTransit = reg.transit.some((t) => t.folderId === f.id && t.status === 'in_transit');
                  return (
                    <div
                      key={f.id}
                      className={cx('card overflow-hidden flex flex-col border transition-colors hover:border-pine-600 cursor-pointer', cm.border)}
                      onClick={() => setOpenFolderId(f.id)}
                    >
                      {/* Top coloured physical jacket tab bar */}
                      <div className="h-2 w-full" style={{ backgroundColor: cm.swatch }} />
                      <div className="p-4 flex-1 flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] font-semibold tracking-wide text-ink-soft">
                              {f.fileCode} · {f.volume}
                            </p>
                            <h3 className="font-display font-bold text-[15px] text-ink leading-snug mt-0.5">{f.title}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setQrFolder(f); }}
                            className="btn-ghost btn-sm !px-2 shrink-0"
                            title="Print QR shelf label"
                            aria-label={`QR label for ${f.fileCode}`}
                          >
                            <IcPrinter size={13} />
                          </button>
                        </div>

                        <div className="text-[11.5px] text-ink-soft flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span>{f.departmentName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{f.folios.length} folio{f.folios.length === 1 ? '' : 's'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{f.security}</span>
                        </div>

                        <div className="pt-2.5 border-t border-line-soft mt-auto flex items-center justify-between gap-2 text-[11px] text-ink-faint">
                          <span className="truncate">
                            Held by <span className="text-ink font-medium">{f.holderName}</span>
                          </span>
                          <span className="font-mono shrink-0">{f.location.box}</span>
                        </div>

                        {(f.legalHold || pendingTransit) && (
                          <div className="flex flex-wrap gap-2 text-[10.5px] font-mono uppercase tracking-wider">
                            {f.legalHold && <span className="text-clay-700 font-semibold inline-flex items-center gap-1"><IcLock size={11} /> Legal hold</span>}
                            {pendingTransit && <span className="text-brass-700 font-semibold inline-flex items-center gap-1"><IcSend size={11} /> In transit</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'transit' && <TransitBookTab reg={reg} users={users} me={me} toast={toast} onOpenFolder={(id) => { setOpenFolderId(id); }} />}
        {tab === 'dispatch' && <DispatchBookTab reg={reg} orgId={me?.orgId ?? 'org_demo'} meName={me?.name ?? 'Officer'} toast={toast} />}
        {tab === 'verify' && <VerifySealsTab reg={reg} orgId={me?.orgId ?? 'org_demo'} orgName={org?.name ?? 'CORTEXA Office'} me={me} toast={toast} />}
        {tab === 'handover' && <HandoverTab reg={reg} users={users} orgId={me?.orgId ?? 'org_demo'} toast={toast} />}
      </div>

      {openFolder && (
        <FolderJacketModal
          folder={openFolder}
          allFolders={reg.folders}
          docs={db.documents.filter((d) => (!me?.orgId || d.orgId === me.orgId) && !d.archived)}
          users={users}
          me={me}
          toast={toast}
          onClose={() => setOpenFolderId(null)}
          onOpenFolder={(id) => setOpenFolderId(id)}
          onOpenDoc={(id) => { setOpenFolderId(null); nav({ name: 'documents', id }); }}
          onOpenCorr={(id) => { setOpenFolderId(null); nav({ name: 'correspondence', id }); }}
          onPrintQr={() => setQrFolder(openFolder)}
        />
      )}

      {qrFolder && <QrLabelModal folder={qrFolder} orgName={org?.name} onClose={() => setQrFolder(null)} />}

      {newOpen && (
        <NewFolderModal
          orgId={me?.orgId ?? 'org_demo'}
          holderUserId={me?.id ?? 'u_1'}
          holderName={me?.name ?? 'Registry Officer'}
          departments={departments}
          onClose={() => setNewOpen(false)}
          onCreated={(f) => {
            setNewOpen(false);
            setOpenFolderId(f.id);
            toast(`Jacket ${f.fileCode} (${f.volume}) created.`);
          }}
        />
      )}
    </div>
  );
}

/* ── Inside the Physical-Style Jacket (Folio Index, Transit, Cross-Ref, Legal Hold) ── */
function FolderJacketModal({
  folder,
  allFolders,
  docs,
  users,
  me,
  toast,
  onClose,
  onOpenFolder,
  onOpenDoc,
  onOpenCorr,
  onPrintQr,
}: {
  folder: RegistryFolder;
  allFolders: RegistryFolder[];
  docs: { id: string; title: string; fileNumber: string; category: string }[];
  users: { id: string; name: string; title: string; color: string; active: boolean }[];
  me: { id: string; name: string } | null;
  toast: (m: string, k?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
  onOpenFolder: (id: string) => void;
  onOpenDoc: (id: string) => void;
  onOpenCorr: (id: string) => void;
  onPrintQr: () => void;
}) {
  const cm = JACKET_COLORS[folder.color];
  const [section, setSection] = useState<'folios' | 'transit' | 'links'>('folios');
  const [folTitle, setFolTitle] = useState('');
  const [folRef, setFolRef] = useState('');
  const [folDir, setFolDir] = useState<FolioEntry['direction']>('IN');
  const [linkDocId, setLinkDocId] = useState('');
  const [toUserId, setToUserId] = useState(users.find((u) => u.active && u.id !== folder.holderUserId)?.id ?? '');
  const [purpose, setPurpose] = useState('');
  const [refTarget, setRefTarget] = useState('');
  const [refNote, setRefNote] = useState('');
  const [holdReason, setHoldReason] = useState(folder.legalHoldReason ?? '');

  const linkedDocIds = useMemo(
    () => new Set(folder.folios.filter((x) => x.linkedType === 'document' && x.linkedId).map((x) => x.linkedId!)),
    [folder.folios],
  );

  const linkExistingDoc = () => {
    const doc = docs.find((d) => d.id === linkDocId);
    if (!doc) return;
    const f = addFolioToFolder(folder.id, {
      direction: 'ATTACHMENT',
      title: `${doc.title} (${doc.category})`,
      ref: doc.fileNumber,
      filedByName: me?.name ?? 'Officer',
      linkedType: 'document',
      linkedId: doc.id,
    });
    if (f) {
      toast(`Linked ${doc.fileNumber} as Folio ${String(f.folioNo).padStart(2, '0')} in ${folder.fileCode}.`, 'success');
      setLinkDocId('');
    }
  };

  const addFolio = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folTitle.trim()) return;
    const f = addFolioToFolder(folder.id, {
      direction: folDir,
      title: folTitle.trim(),
      ref: folRef.trim() || undefined,
      filedByName: me?.name ?? 'Officer',
    });
    if (f) {
      toast(`Stamped as Folio ${String(f.folioNo).padStart(2, '0')} in ${folder.fileCode}.`);
      setFolTitle(''); setFolRef('');
    }
  };

  const sendTransit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = users.find((u) => u.id === toUserId);
    if (!target || !me) return;
    sendFolderInTransit({
      folderId: folder.id,
      fromUserId: me.id,
      fromUserName: me.name,
      toUserId: target.id,
      toUserName: target.name,
      purpose,
    });
    setPurpose('');
    toast(`Jacket ${folder.fileCode} dispatched to ${target.name}'s desk.`);
  };

  const linkCrossRef = () => {
    if (!refTarget) return;
    addFolderCrossRef(folder.id, refTarget, refNote);
    setRefTarget(''); setRefNote('');
    toast('Cross-reference ("See File") link saved.');
  };

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-4xl"
      title={
        <span className="flex items-center gap-2.5">
          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: cm.swatch }} />
          <span className="font-mono text-[13px] text-ink-soft">{folder.fileCode} · {folder.volume}</span>
          <span className="truncate">{folder.title}</span>
        </span>
      }
      subtitle={`${cm.label} jacket · ${folder.location.room} → ${folder.location.cabinet} → ${folder.location.drawer} → ${folder.location.box} · Held by ${folder.holderName}`}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn-ghost" onClick={onPrintQr}><IcPrinter size={14} /> Print QR label</button>
          <button type="button" className="btn-primary" onClick={onClose}>Close jacket</button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Legal Hold Strip */}
        <div className={cx('rounded-xl border px-4 py-3 flex flex-wrap items-center gap-3', folder.legalHold ? 'border-clay-500/40 bg-clay-50/70' : 'border-line bg-surface-elevated/40')}>
          <IcLock size={15} className={folder.legalHold ? 'text-clay-600' : 'text-ink-faint'} />
          <div className="flex-1 min-w-[200px]">
            <p className="text-[12.5px] font-semibold text-ink">Legal hold protection</p>
            <p className="text-[11.5px] text-ink-soft">{folder.legalHold ? folder.legalHoldReason || 'Destruction & archival purge frozen.' : 'Blocks scheduled disposal until lifted.'}</p>
          </div>
          {!folder.legalHold && (
            <input className="input !h-8 !text-[12px] !w-48" placeholder="Hold reason (optional)" value={holdReason} onChange={(e) => setHoldReason(e.target.value)} />
          )}
          <Toggle
            checked={folder.legalHold}
            label="Toggle legal hold"
            onChange={(on) => {
              setFolderLegalHold(folder.id, on, holdReason);
              toast(on ? 'Legal hold activated — jacket frozen.' : 'Legal hold lifted.', on ? 'info' : 'success');
            }}
          />
        </div>

        <Tabs
          active={section}
          onChange={(id) => setSection(id as 'folios' | 'transit' | 'links')}
          tabs={[
            { id: 'folios', label: 'Inner-cover folio index', count: folder.folios.length },
            { id: 'transit', label: 'Send to desk (Transit)' },
            { id: 'links', label: 'Cross-references ("See File")', count: folder.crossRefs.length },
          ]}
        />

        {section === 'folios' && (
          <div className="space-y-4">
            <div className="border border-line rounded-xl overflow-hidden divide-y divide-line-soft">
              {folder.folios.length === 0 && <p className="p-5 text-[12.5px] text-ink-faint text-center">No folios stamped yet. Add the first enclosure below.</p>}
              {folder.folios.map((fol) => (
                <div key={fol.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                  <span className="w-16 shrink-0 font-mono text-[11px] font-bold px-2 py-1 rounded bg-pine-900/10 text-pine-700 text-center tabular-nums">
                    Folio {String(fol.folioNo).padStart(2, '0')}
                  </span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[13px] font-medium text-ink">
                      {fol.redacted ? <span className="line-through opacity-55 mr-2">{fol.title}</span> : fol.title}
                      {fol.redacted && <span className="font-mono text-[10px] uppercase tracking-wider text-clay-600">Redacted copy</span>}
                    </p>
                    <p className="text-[11px] text-ink-faint">
                      {fol.direction} · {fol.ref ? `${fol.ref} · ` : ''}{fmtDate(fol.date)} · filed by {fol.filedByName}
                      {fol.redacted && fol.redactionNote ? ` · ${fol.redactionNote}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {fol.linkedType === 'document' && fol.linkedId && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => onOpenDoc(fol.linkedId!)}>
                        <IcFile size={12} /> Open doc
                      </button>
                    )}
                    {fol.linkedType === 'correspondence' && fol.linkedId && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => onOpenCorr(fol.linkedId!)}>
                        <IcLink size={12} /> Open letter
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => {
                        toggleFolioRedaction(folder.id, fol.id, fol.redacted ? '' : 'Sensitive identifiers masked for external release.');
                        toast(fol.redacted ? 'Restored internal folio view.' : 'Marked as redacted public copy.');
                      }}
                    >
                      <IcEye size={12} /> {fol.redacted ? 'Unredact' : 'Mark redacted'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Link an existing repository document directly into this jacket */}
            <div className="rounded-xl border border-line bg-surface-elevated/50 p-3 flex flex-wrap items-center gap-2">
              <IcFile size={14} className="text-pine-600 shrink-0" />
              <select
                aria-label="Link existing document into jacket"
                className="input !h-9 !text-[12px] flex-1 min-w-[210px]"
                value={linkDocId}
                onChange={(e) => setLinkDocId(e.target.value)}
              >
                <option value="">Link existing document from repository…</option>
                {docs.filter((d) => !linkedDocIds.has(d.id)).map((d) => (
                  <option key={d.id} value={d.id}>{d.fileNumber} — {d.title} ({d.category})</option>
                ))}
              </select>
              <button type="button" className="btn-primary btn-sm !h-9" disabled={!linkDocId} onClick={linkExistingDoc}>
                <IcLink size={13} /> Link document
              </button>
            </div>

            <form onSubmit={addFolio} className="grid sm:grid-cols-12 gap-2.5 items-end pt-2 border-t border-line-soft">
              <div className="sm:col-span-2">
                <Field label="Type">
                  <select className="input !h-9 !text-[12px]" value={folDir} onChange={(e) => setFolDir(e.target.value as FolioEntry['direction'])}>
                    {(['IN', 'OUT', 'MINUTE', 'ATTACHMENT', 'VOUCHER'] as FolioEntry['direction'][]).map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-5">
                <Field label="Enclosure / minute title" req>
                  <input className="input !h-9 !text-[12px]" value={folTitle} onChange={(e) => setFolTitle(e.target.value)} placeholder="e.g. Signed approval memo from Director" />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Ref no.">
                  <input className="input !h-9 !text-[12px]" value={folRef} onChange={(e) => setFolRef(e.target.value)} placeholder="Optional" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary w-full !h-9 justify-center" disabled={!folTitle.trim()}>
                  <IcPlus size={13} /> Stamp
                </button>
              </div>
            </form>
          </div>
        )}

        {section === 'transit' && (
          <form onSubmit={sendTransit} className="space-y-3 pt-1">
            <p className="text-[12.5px] text-ink-soft">
              Currently on <strong className="text-ink">{folder.holderName}</strong>&apos;s desk since {fmtDate(folder.heldSince)}. Dispatching records a Movement Book entry awaiting their explicit acknowledgement.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Send jacket to">
                <select className="input" value={toUserId} onChange={(e) => setToUserId(e.target.value)}>
                  {users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name} — {u.title}</option>)}
                </select>
              </Field>
              <Field label="Purpose / instruction">
                <input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. For vetting and minute" />
              </Field>
            </div>
            <button type="submit" className="btn-primary"><IcSend size={14} /> Log transit dispatch</button>
          </form>
        )}

        {section === 'links' && (
          <div className="space-y-4">
            <div className="divide-y divide-line-soft border border-line rounded-xl overflow-hidden">
              {folder.crossRefs.length === 0 && <p className="p-4 text-[12.5px] text-ink-faint text-center">No cross-referenced files linked yet.</p>}
              {folder.crossRefs.map((cr) => {
                const target = allFolders.find((x) => x.id === cr.targetFolderId);
                if (!target) return null;
                return (
                  <button
                    key={cr.targetFolderId}
                    type="button"
                    onClick={() => onOpenFolder(target.id)}
                    className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-surface-elevated/60 transition-colors cursor-pointer"
                  >
                    <IcLink size={14} className="text-pine-600 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-ink">See File: <span className="font-mono text-pine-700">{target.fileCode}</span> · {target.title}</p>
                      <p className="text-[11px] text-ink-faint">{cr.note}</p>
                    </div>
                    <IcArrowRight size={14} className="text-ink-faint" />
                  </button>
                );
              })}
            </div>
            <div className="grid sm:grid-cols-12 gap-2 items-end pt-2 border-t border-line-soft">
              <div className="sm:col-span-5">
                <Field label="Related jacket">
                  <select className="input !h-9 !text-[12px]" value={refTarget} onChange={(e) => setRefTarget(e.target.value)}>
                    <option value="">Select folder…</option>
                    {allFolders.filter((x) => x.id !== folder.id).map((x) => (
                      <option key={x.id} value={x.id}>{x.fileCode} — {x.title}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-5">
                <Field label="Cross-reference note">
                  <input className="input !h-9 !text-[12px]" value={refNote} onChange={(e) => setRefNote(e.target.value)} placeholder="Why these files relate" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <button type="button" className="btn-primary w-full !h-9 justify-center" disabled={!refTarget} onClick={linkCrossRef}>Link</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ── Transit Book Tab ── */
function TransitBookTab({ reg, me, toast, onOpenFolder }: {
  reg: ReturnType<typeof loadRegistry>;
  users: { id: string; name: string }[];
  me: { id: string; name: string } | null;
  toast: (m: string) => void;
  onOpenFolder: (id: string) => void;
}) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px]">
        <thead><tr>
          <th className="th">Jacket</th>
          <th className="th">Movement</th>
          <th className="th">Purpose</th>
          <th className="th">Sent</th>
          <th className="th">Status</th>
          <th className="th">Action</th>
        </tr></thead>
        <tbody>
          {reg.transit.length === 0 && <tr><td colSpan={6} className="td text-center text-ink-faint py-8">No file movements recorded yet.</td></tr>}
          {reg.transit.map((t) => (
            <tr key={t.id} className="tr-hover">
              <td className="td">
                <button type="button" className="text-left hover:underline cursor-pointer" onClick={() => onOpenFolder(t.folderId)}>
                  <span className="font-mono text-[11.5px] font-semibold text-pine-700 block">{t.folderCode}</span>
                  <span className="text-[12.5px] text-ink">{t.folderTitle}</span>
                </button>
              </td>
              <td className="td text-[12.5px] text-ink-soft">{t.fromUserName} → <span className="text-ink font-medium">{t.toUserName}</span></td>
              <td className="td text-[12.5px] text-ink-soft">{t.purpose}</td>
              <td className="td text-[11.5px] text-ink-faint whitespace-nowrap">{relTime(t.sentAt)}</td>
              <td className="td">
                <span className={cx('font-mono text-[10.5px] uppercase tracking-wider', t.status === 'received' ? 'text-moss-700' : 'text-brass-700')}>
                  {t.status === 'received' ? 'Received' : 'In transit'}
                </span>
              </td>
              <td className="td">
                {t.status === 'in_transit' && (
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => {
                      acknowledgeTransit(t.id);
                      toast(`Receipt confirmed for ${t.folderCode} (${me?.name ?? t.toUserName}).`);
                    }}
                  >
                    <IcCheck size={12} /> Acknowledge
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── Outgoing Mail Dispatch Book with Recipient Signature Capture ── */
function DispatchBookTab({ reg, orgId, meName, toast }: {
  reg: ReturnType<typeof loadRegistry>;
  orgId: string;
  meName: string;
  toast: (m: string) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [signTarget, setSignTarget] = useState<DispatchEntry | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const [recvName, setRecvName] = useState('');
  const [f, setF] = useState({ ref: '', subject: '', recipientOrg: '', recipientName: '', channel: 'Official Bearer' as DispatchEntry['channel'] });

  const saveDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.subject.trim() || !f.recipientOrg.trim()) return;
    const d = createDispatch({ ...f, orgId, dispatchedByName: meName });
    toast(`Dispatch ${d.serial} logged.`);
    setAddOpen(false);
    setF({ ref: '', subject: '', recipientOrg: '', recipientName: '', channel: 'Official Bearer' });
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button type="button" className="btn-primary" onClick={() => setAddOpen(true)}><IcPlus size={14} /> Log outgoing dispatch</button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px]">
          <thead><tr>
            <th className="th">Serial</th><th className="th">Subject & ref</th><th className="th">Recipient</th>
            <th className="th">Channel</th><th className="th">Status</th><th className="th">Proof</th>
          </tr></thead>
          <tbody>
            {reg.dispatches.map((d) => (
              <tr key={d.id} className="tr-hover">
                <td className="td font-mono text-[11.5px] font-semibold text-pine-700 whitespace-nowrap">{d.serial}</td>
                <td className="td"><p className="font-medium text-ink">{d.subject}</p><p className="text-[11px] font-mono text-ink-faint">{d.ref}</p></td>
                <td className="td text-[12.5px] text-ink-soft"><span className="text-ink font-medium">{d.recipientOrg}</span><span className="block text-[11px]">{d.recipientName}</span></td>
                <td className="td text-[12px] text-ink-soft whitespace-nowrap">{d.channel}</td>
                <td className="td"><span className={cx('font-mono text-[10.5px] uppercase tracking-wider', d.status === 'Delivered' ? 'text-moss-700' : 'text-brass-700')}>{d.status}</span></td>
                <td className="td whitespace-nowrap">
                  {d.status === 'Delivered' ? (
                    <span className="text-[11.5px] text-moss-700 inline-flex items-center gap-1.5">
                      {d.signatureDataUrl && <img src={d.signatureDataUrl} alt="Recipient signature" className="h-6 border border-line rounded bg-white px-1" />}
                      <span>Signed by {d.receivedByName}</span>
                    </span>
                  ) : (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => { setSignTarget(d); setRecvName(d.recipientName); setSig(null); }}>
                      Capture signature
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <Modal open onClose={() => setAddOpen(false)} title="Log outgoing mail dispatch" w="max-w-lg"
          footer={<><button className="btn-ghost" onClick={() => setAddOpen(false)}>Cancel</button><button className="btn-primary" onClick={saveDispatch}>Save dispatch</button></>}>
          <form onSubmit={saveDispatch} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Reference no."><input className="input" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} placeholder="ADM/OUT/2026/112" /></Field>
              <Field label="Channel">
                <select className="input" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as DispatchEntry['channel'] })}>
                  {(['Official Bearer', 'Courier', 'Registered Post', 'Email / Electronic'] as DispatchEntry['channel'][]).map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Subject" req><input className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Recipient organisation" req><input className="input" value={f.recipientOrg} onChange={(e) => setF({ ...f, recipientOrg: e.target.value })} /></Field>
              <Field label="Attention / desk"><input className="input" value={f.recipientName} onChange={(e) => setF({ ...f, recipientName: e.target.value })} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {signTarget && (
        <Modal open onClose={() => setSignTarget(null)} title="Capture proof of delivery" subtitle={`${signTarget.serial} · ${signTarget.recipientOrg}`} w="max-w-lg"
          footer={<>
            <button className="btn-ghost" onClick={() => setSignTarget(null)}>Cancel</button>
            <button className="btn-primary" onClick={() => {
              deliverDispatch(signTarget.id, recvName, sig ?? undefined);
              toast(`Delivery receipt signed for ${signTarget.serial}.`);
              setSignTarget(null);
            }}>Confirm delivery</button>
          </>}>
          <div className="space-y-3">
            <Field label="Received by (full name)"><input className="input" value={recvName} onChange={(e) => setRecvName(e.target.value)} /></Field>
            <div>
              <p className="label">Recipient signature</p>
              <SignaturePad value={sig} onChange={setSig} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ── Verification & QR Seals Tab ── */
function VerifySealsTab({ reg, orgId, orgName, me, toast }: {
  reg: ReturnType<typeof loadRegistry>;
  orgId: string;
  orgName: string;
  me: { name: string; title: string } | null;
  toast: (m: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [ref, setRef] = useState('');
  const [docType, setDocType] = useState('Official Letter');

  const issue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const rec = issueVerificationCode({
      orgId,
      orgName,
      title,
      ref,
      docType,
      signatoryName: me?.name ?? 'Authorised Signatory',
      signatoryTitle: me?.title ?? 'Officer',
    });
    setTitle(''); setRef('');
    toast(`Verification code ${rec.code} issued & sealed.`);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={issue} className="card p-4 grid sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-5"><Field label="Document title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Letter of Introduction / Clearance Certificate" /></Field></div>
        <div className="sm:col-span-3"><Field label="Reference no."><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="EX/2026/088" /></Field></div>
        <div className="sm:col-span-2"><Field label="Type"><input className="input" value={docType} onChange={(e) => setDocType(e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><button type="submit" className="btn-primary w-full justify-center" disabled={!title.trim()}><IcVerified size={14} /> Issue seal</button></div>
      </form>

      <div className="grid md:grid-cols-2 gap-3.5">
        {reg.verifications.map((v) => {
          const url = `${window.location.origin}/verify/${v.code}`;
          return (
            <div key={v.code} className="card p-4 flex items-start gap-4">
              <QrMatrix value={url} size={74} className="rounded border border-line shrink-0" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="font-mono text-[11px] font-semibold text-pine-700">{v.code} · <span className={v.status === 'valid' ? 'text-moss-700' : 'text-clay-600'}>{v.status.toUpperCase()}</span></p>
                <p className="text-[13.5px] font-semibold text-ink leading-snug">{v.title}</p>
                <p className="text-[11px] text-ink-faint">{v.ref} · {v.signatoryName} · {fmtDateTime(v.issuedAt)}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <CopyActionButton text={url} label="Copy verify link" copiedLabel="Copied" onCopied={() => toast('Public verification URL copied.')} />
                  <a href={`/verify/${v.code}`} className="btn-ghost btn-sm">Open verify page</a>
                  {v.status === 'valid' && (
                    <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => { revokeVerificationCode(v.code, 'Revoked by registry administrator'); toast(`Seal ${v.code} revoked.`); }}>
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── One-Click Handover / Relief Pack Tab ── */
function HandoverTab({ reg, users, orgId, toast }: {
  reg: ReturnType<typeof loadRegistry>;
  users: { id: string; name: string; title: string; color: string; active: boolean }[];
  orgId: string;
  toast: (m: string) => void;
}) {
  const [fromId, setFromId] = useState(users[0]?.id ?? '');
  const [toId, setToId] = useState(users[1]?.id ?? '');
  const [note, setNote] = useState('');
  const [lastPack, setLastPack] = useState<{ from: string; to: string; count: number } | null>(null);

  const countHeld = reg.folders.filter((f) => f.holderUserId === fromId).length;

  const runHandover = (e: React.FormEvent) => {
    e.preventDefault();
    const from = users.find((u) => u.id === fromId);
    const to = users.find((u) => u.id === toId);
    if (!from || !to || from.id === to.id) return;
    const pack = executeHandoverPack({
      orgId,
      fromUserId: from.id,
      fromUserName: from.name,
      toUserId: to.id,
      toUserName: to.name,
      note,
    });
    setLastPack({ from: from.name, to: to.name, count: pack.foldersTransferred });
    setNote('');
    toast(`Handover pack completed — ${pack.foldersTransferred} jacket(s) transferred to ${to.name}.`);
  };

  return (
    <div className="space-y-4 max-w-3xl">
      {lastPack && (
        <CompletionBanner
          title="Handover & relief pack completed"
          detail={`${lastPack.count} open file jacket(s) transferred cleanly from ${lastPack.from} to ${lastPack.to} with full custody audit trail.`}
          kind="seal"
        />
      )}

      <form onSubmit={runHandover} className="card p-5 space-y-4">
        <div>
          <p className="label flex items-center gap-1.5"><IcUsers size={12} /> One-click officer handover / relief pack</p>
          <p className="text-[12.5px] text-ink-soft mt-1">
            Transfer every open file jacket currently sitting on an officer&apos;s desk to an acting or relief officer during leave, redeployment, or offboarding.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Outgoing / on-leave officer">
            <select className="input" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({reg.folders.filter((f) => f.holderUserId === u.id).length} held)</option>)}
            </select>
          </Field>
          <Field label="Acting / relief officer">
            <select className="input" value={toId} onChange={(e) => setToId(e.target.value)}>
              {users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name} — {u.title}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Handover note / memo ref">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Annual leave handover · ADM/HR/2026/09" />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[12px] text-ink-faint">{countHeld} jacket(s) will move immediately</span>
          <button type="submit" className="btn-primary" disabled={fromId === toId || countHeld === 0}>
            <IcShield size={14} /> Execute handover
          </button>
        </div>
      </form>

      {reg.handovers.length > 0 && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-line-soft font-display font-bold text-[13.5px] text-ink">Completed handover history</div>
          <div className="divide-y divide-line-soft">
            {reg.handovers.map((h) => (
              <div key={h.id} className="px-4 py-3 text-[12.5px]">
                <p className="font-medium text-ink">{h.fromUserName} → {h.toUserName} · {h.foldersTransferred} jacket(s)</p>
                <p className="text-[11px] text-ink-faint">{h.note} · {fmtDateTime(h.at)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Printable QR / Shelf Label Modal ── */
function QrLabelModal({ folder, orgName, onClose }: { folder: RegistryFolder; orgName?: string; onClose: () => void }) {
  const cm = JACKET_COLORS[folder.color];
  return (
    <Modal open onClose={onClose} title="Printable QR jacket label" subtitle={`${folder.fileCode} · ${folder.volume}`} w="max-w-md"
      footer={<><button className="btn-ghost" onClick={onClose}>Close</button><button className="btn-primary" onClick={() => window.print()}><IcPrinter size={14} /> Print label</button></>}>
      <div className="border-2 border-pine-900 rounded-xl overflow-hidden bg-white text-[#170f42]">
        <div className="h-3 w-full" style={{ backgroundColor: cm.swatch }} />
        <div className="p-5 flex items-center gap-4">
          <QrMatrix value={`${window.location.origin}/?folder=${folder.fileCode}`} size={102} className="shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] opacity-70">{orgName || 'CORTEXA Office'}</p>
            <p className="font-mono text-[15px] font-bold tracking-tight">{folder.fileCode}</p>
            <p className="text-[12.5px] font-semibold leading-snug">{folder.title}</p>
            <p className="font-mono text-[10px] opacity-75">{folder.volume} · {cm.label} · {folder.security}</p>
            <p className="font-mono text-[10px] font-semibold pt-1 border-t border-[#170f42]/15">
              {folder.location.room} · {folder.location.cabinet} · {folder.location.drawer} · {folder.location.box}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ── Create New Colour-Coded Folder / Volume Modal ── */
function NewFolderModal({ orgId, holderUserId, holderName, departments, onClose, onCreated }: {
  orgId: string;
  holderUserId: string;
  holderName: string;
  departments: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (f: RegistryFolder) => void;
}) {
  const [fileCode, setFileCode] = useState('ADM/GEN/025');
  const [volume, setVolume] = useState('Vol. I');
  const [title, setTitle] = useState('');
  const [color, setColor] = useState<JacketColorKey>('buff');
  const [dept, setDept] = useState(departments[0]?.name ?? 'Administration');
  const [security, setSecurity] = useState<RegistryFolder['security']>('Internal');
  const [room, setRoom] = useState('Registry Rm 104');
  const [cabinet, setCabinet] = useState('Cab A');
  const [drawer, setDrawer] = useState('Drw 1');
  const [box, setBox] = useState('Box 09');
  const [retentionYears, setRetentionYears] = useState(10);

  const submit = () => {
    if (!title.trim() || !fileCode.trim()) return;
    const f = createFolder({
      orgId,
      fileCode: fileCode.trim().toUpperCase(),
      volume: volume.trim() || 'Vol. I',
      title: title.trim(),
      color,
      departmentName: dept,
      security,
      location: { room, cabinet, drawer, box },
      retentionYears,
      legalHold: false,
      holderUserId,
      holderName,
    });
    onCreated(f);
  };

  return (
    <Modal open onClose={onClose} title="Create file jacket / volume" subtitle="Choose a traditional colour code and physical shelf location" w="max-w-lg"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!title.trim()} onClick={submit}>Create jacket</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2.5">
          <div className="col-span-2"><Field label="File code" req><input className="input font-mono" value={fileCode} onChange={(e) => setFileCode(e.target.value)} /></Field></div>
          <Field label="Volume"><input className="input" value={volume} onChange={(e) => setVolume(e.target.value)} placeholder="Vol. I" /></Field>
        </div>
        <Field label="Jacket title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Procurement Bids FY 2026" /></Field>
        <div>
          <p className="label">Jacket colour code</p>
          <div className="grid grid-cols-3 gap-1.5">
            {(Object.keys(JACKET_COLORS) as JacketColorKey[]).map((k) => {
              const cm = JACKET_COLORS[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setColor(k)}
                  className={cx('px-2.5 py-2 rounded-lg border text-left text-[11.5px] cursor-pointer transition-colors', color === k ? 'border-pine-600 bg-surface-elevated' : 'border-line bg-card')}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-ink">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cm.swatch }} />
                    {cm.label.split(' / ')[0]}
                  </span>
                  <span className="block text-[10px] text-ink-faint truncate mt-0.5">{cm.usage}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-2.5">
          <Field label="Department"><select className="input" value={dept} onChange={(e) => setDept(e.target.value)}>{departments.map((d) => <option key={d.id}>{d.name}</option>)}<option>Administration</option></select></Field>
          <Field label="Security"><select className="input" value={security} onChange={(e) => setSecurity(e.target.value as RegistryFolder['security'])}>{(['Internal', 'Restricted', 'Confidential', 'Highly Confidential'] as RegistryFolder['security'][]).map((s) => <option key={s}>{s}</option>)}</select></Field>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Field label="Room"><input className="input !text-[12px]" value={room} onChange={(e) => setRoom(e.target.value)} /></Field>
          <Field label="Cabinet"><input className="input !text-[12px]" value={cabinet} onChange={(e) => setCabinet(e.target.value)} /></Field>
          <Field label="Drawer"><input className="input !text-[12px]" value={drawer} onChange={(e) => setDrawer(e.target.value)} /></Field>
          <Field label="Box"><input className="input !text-[12px]" value={box} onChange={(e) => setBox(e.target.value)} /></Field>
        </div>
        <Field label="Retention years"><input type="number" min={1} max={100} className="input !w-28" value={retentionYears} onChange={(e) => setRetentionYears(Number(e.target.value) || 10)} /></Field>
      </div>
    </Modal>
  );
}

void BrandLogoBadge; void coSignDisposalCert; void IcFile; void IcX;
