import { CommentThread } from '../components/CommentThread';
import { EDITOR_NAME, editorFor, isNative, SHEET_EXT, SHEET_MIME, WORD_EXT, WORD_MIME } from '../office/format';
import { ExternalEdit } from '../components/ExternalEdit';
import { DocumentCloud } from '../components/CloudStorage';
import React, { useEffect, useMemo, useState, lazy, Suspense, useRef } from 'react';
import { useStore, canSee } from '../lib/store';
import { IssueDocuments } from '../components/IssueDocuments';
import { Tabs, PageHead, Chip, EmptyState, Drawer, KV, Avatar, Field, Modal, Confirm, Hi, Seg } from '../components/ui';
import { MinutingPanel } from './MinutingPanel';
import { QAHost } from '../components/quick';
import {
  DOC_CATEGORIES, DOC_STATUS_META, SECURITY_META, SECURITY_LEVELS, APPROVAL_META,
  type DocCategory, type DocumentRecord, type SecurityLevel, type ApprovalState,
} from '../lib/types';
import { cx, download, fileSizeLabel, fmtDate, fmtDateTime, relTime } from '../lib/utils';
import { isDocOffline, saveDocOffline, removeDocOffline } from '../lib/offline';
import { securityRank } from '../lib/offline-docs';
import { addFolioToFolder, loadRegistry, REGISTRY_EVENT, type RegistryState } from '../lib/registry-suite';
import { IcFile, IcSearch, IcPlus, IcDownload, IcPaperclip, IcHistory, IcStamp, IcArchive, IcRestore, IcScan, IcCheck, IcX, IcEdit, IcLock, IcSeal, IcPrinter, IcUsers, IcShield, IcLink } from '../components/icons';
import { RegistryFolders } from './RegistryFolders';

const resolvePaneFromTab = (tab?: string): 'list' | 'folders' | 'issue' =>
  tab === 'folders' ? 'folders' : tab === 'issue' ? 'issue' : 'list';

export function Documents() {
  const { route, nav } = useStore();
  const [pane, setPane] = useState<'list' | 'folders' | 'issue'>(() => resolvePaneFromTab(route.tab));
  useEffect(() => {
    setPane(resolvePaneFromTab(route.tab));
  }, [route.tab]);
  return (
    <div>
      <Tabs
        tabs={[
          { id: 'list', label: 'Documents' },
          { id: 'folders', label: 'Folders & jackets' },
          { id: 'issue', label: 'Issue documents' },
        ]}
        active={pane}
        onChange={(id) => {
          const next = id as 'list' | 'folders' | 'issue';
          setPane(next);
          nav({ name: 'documents', tab: next === 'list' ? undefined : next });
        }}
      />
      <div className="mt-4">
        {pane === 'folders' ? <RegistryFolders /> : pane === 'issue' ? <IssueDocuments classes={['people', 'academic', 'clinical', 'finance']} /> : <DocumentsList />}
      </div>
    </div>
  );
}

function DocumentsList() {
  const { db, me, users, departments, route, nav, canUser, backend, addDocument, toast } = useStore();
  const [editorId, setEditorId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [readFirst, setReadFirst] = useState(false); // an uploaded PDF opens for reading; new work opens for editing
  const [newDocCat, setNewDocCat] = useState<DocCategory>('Memo');
  const [suiteFilter, setSuiteFilter] = useState<'all' | 'word' | 'sheet' | 'pdf'>(() =>
    route.tab === 'word' || route.tab === 'sheet' || route.tab === 'pdf' ? route.tab : 'all',
  );
  useEffect(() => {
    if (route.tab === 'word' || route.tab === 'sheet' || route.tab === 'pdf') setSuiteFilter(route.tab);
    else if (!route.tab || route.tab === 'list') setSuiteFilter('all');
  }, [route.tab]);
  const pdfInput = useRef<HTMLInputElement>(null);
  const openPdf = async (file?: File) => {
    if (!file) return;
    if (!backend && file.size > 4 * 1024 * 1024) {
      toast('This PDF is larger than 4 MB. Connect your live workspace to open very large PDFs.', 'error');
      return;
    }
    let editorContent: string | undefined;
    if (!backend) {
      try {
        const [{ toBase64 }] = await Promise.all([import('../office/loadBody')]);
        const bytes = new Uint8Array(await file.arrayBuffer());
        editorContent = JSON.stringify({ sourceName: file.name, pageCount: 1, annotations: [], inlinePdfBase64: toBase64(bytes) });
      } catch {
        toast('Could not read this PDF locally.', 'error');
        return;
      }
    }
    const made = await addDocument({ title: file.name.replace(/\.pdf$/i, ''), category: newDocCat, security: 'Internal', fileName: file.name, file, mime: 'application/pdf', sizeKb: Math.max(1, Math.ceil(file.size / 1024)), editorContent });
    if (made) { setReadFirst(true); setEditorId(made.id); }
  };
  const newBlankPdf = async () => {
    setStarting(true);
    try {
      const [{ createStarterPdfBytes }, { toBase64 }] = await Promise.all([
        import('../office/lib/pdfEngine'),
        import('../office/loadBody'),
      ]);
      const orgName = db.orgs.find((o) => o.id === me?.orgId)?.name ?? 'CORTEXA Office';
      const bytes = await createStarterPdfBytes(`${newDocCat} — Untitled PDF`, [orgName, `Prepared by ${me?.name ?? 'User'}`, '', 'Use Edit, Annotate, Fill Forms, Sign, Watermark or Redact to complete this PDF.']);
      const file = new File([bytes.slice()], `Untitled-${newDocCat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, { type: 'application/pdf' });
      const editorContent = backend ? undefined : JSON.stringify({ sourceName: file.name, pageCount: 1, annotations: [], inlinePdfBase64: toBase64(bytes) });
      const made = await addDocument({ title: `Untitled ${newDocCat}`, category: newDocCat, security: 'Internal', fileName: file.name, file, mime: 'application/pdf', sizeKb: Math.max(1, Math.ceil(bytes.byteLength / 1024)), editorContent });
      if (made) { setReadFirst(false); setEditorId(made.id); }
    } catch {
      toast('Could not create a blank PDF.', 'error');
    } finally { setStarting(false); }
  };
  const fromTemplate = async (t: { kind: 'word' | 'sheet'; title: string; body: string }) => {
    setTemplates(false);
    const mime = t.kind === 'sheet' ? SHEET_MIME : WORD_MIME;
    const file = new File([t.body], `${t.title}${t.kind === 'sheet' ? SHEET_EXT : WORD_EXT}`, { type: mime });
    const category: DocCategory = t.kind === 'sheet' && newDocCat === 'Memo' ? 'Spreadsheet' : newDocCat;
    const made = await addDocument({ title: t.title, category, security: 'Internal', fileName: file.name, file, mime, sizeKb: Math.max(1, Math.ceil(file.size / 1024)), editorContent: backend ? undefined : t.body });
    if (made) { setReadFirst(false); setEditorId(made.id); }
  };
  const newSpreadsheet = async () => {
    setStarting(true);
    try {
      const body = JSON.stringify({ activeSheetId: 'sheet-1', namedRanges: {}, sheets: [{ id: 'sheet-1', name: 'Sheet1', cells: {}, styles: {}, colWidths: {}, freezeRow: 0, freezeCol: 0, comments: {}, conditionalRules: [], validations: [], charts: [] }] });
      const file = new File([body], `Untitled${SHEET_EXT}`, { type: SHEET_MIME });
      const category: DocCategory = newDocCat === 'Memo' ? 'Spreadsheet' : newDocCat;
      const made = await addDocument({ title: 'Untitled spreadsheet', category, security: 'Internal', fileName: file.name, file, mime: SHEET_MIME, sizeKb: 1, editorContent: backend ? undefined : body });
      if (made) { setReadFirst(false); setEditorId(made.id); }
    } finally { setStarting(false); }
  };
  const newWordDocument = async () => {
    setStarting(true);
    try {
      const body = JSON.stringify({ html: '<p></p>', trackedChanges: [] });
      const file = new File([body], `Untitled${WORD_EXT}`, { type: WORD_MIME });
      const made = await addDocument({ title: 'Untitled document', category: newDocCat, security: 'Internal', fileName: file.name, file, mime: WORD_MIME, sizeKb: 1, editorContent: backend ? undefined : body });
      if (made) { setReadFirst(false); setEditorId(made.id); }
    } finally { setStarting(false); }
  };
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [deptId, setDeptId] = useState('');
  const [sec, setSec] = useState('');
  const [status, setStatus] = useState('');
  const [qa, setQa] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);

  const docs = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return db.documents
      .filter((d) => d.orgId === me?.orgId && !d.archived && canSee(me, d.security))
      .filter((d) => suiteFilter === 'all' || editorFor(d.mime, d.fileName) === suiteFilter)
      .filter((d) => !cat || d.category === cat)
      .filter((d) => !deptId || d.departmentId === deptId)
      .filter((d) => !sec || d.security === sec)
      .filter((d) => !status || d.status === status)
      .filter((d) => !mineOnly || d.routeToUserId === me?.id)
      .filter((d) => !qq || [d.title, d.fileNumber, d.fileName, d.body, d.category].some((s) => s?.toLowerCase().includes(qq)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [db.documents, me, suiteFilter, q, cat, deptId, sec, status, mineOnly]);

  const sel = route.id ? db.documents.find((d) => d.id === route.id) : undefined;

  return (
    <div>
      {templates && <Suspense fallback={null}><TemplatePicker orgName={db.orgs.find((o) => o.id === me?.orgId)?.name ?? ''} userName={me?.name ?? ''} onClose={() => setTemplates(false)} onPick={(x) => void fromTemplate(x)} /></Suspense>}
      {editorId && <Suspense fallback={null}><OfficeEditor startEditing={!readFirst} docId={editorId} onClose={() => setEditorId(null)} onOpen={setEditorId} /></Suspense>}
      {canUser('create') && (
        <div className="flex flex-wrap items-center justify-end gap-2 mb-2">
          <input ref={pdfInput} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="PDF file" onChange={(e) => { void openPdf(e.target.files?.[0]); e.target.value = ''; }} />
          <label className="flex items-center gap-1.5 text-[11.5px] text-ink-faint mr-auto">
            <span className="hidden sm:inline font-medium">New document type:</span>
            <select
              aria-label="New document type"
              className="input !h-8 !py-0 !text-[12px] !w-auto max-w-[200px]"
              value={newDocCat}
              onChange={(e) => setNewDocCat(e.target.value as DocCategory)}
            >
              {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button className="btn-ghost btn-sm" onClick={() => pdfInput.current?.click()}><IcEdit size={13} /> Open PDF</button>
          <button className="btn-ghost btn-sm" disabled={starting} onClick={() => void newBlankPdf()}><IcEdit size={13} /> New PDF</button>
          <button className="btn-ghost btn-sm" onClick={() => setTemplates(true)}><IcEdit size={13} /> From template</button>
          <button className="btn-ghost btn-sm" disabled={starting} onClick={() => void newSpreadsheet()}><IcEdit size={13} /> New spreadsheet</button>
          <button className="btn-primary btn-sm" disabled={starting} onClick={() => void newWordDocument()}><IcEdit size={13} /> New Word document</button>
        </div>
      )}
      <PageHead kicker="Records vault" title="Institutional documents"
        sub="Policies, minutes, contracts, scans, letters, invitations and memos — versioned, security-classified and searchable, including OCR text.">
        <button className="btn-ghost" onClick={() => nav({ name: 'scan' })}><IcScan size={15} /> Scan</button>
        {canUser('create') && <button className="btn-primary" onClick={() => setQa(true)}><IcPlus size={15} /> Upload document</button>}
      </PageHead>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Seg
          value={suiteFilter}
          onChange={(v) => {
            setSuiteFilter(v);
            nav({ name: 'documents', tab: v === 'all' ? undefined : v });
          }}
          options={[
            { v: 'all', label: 'All files' },
            { v: 'word', label: 'Word docs' },
            { v: 'sheet', label: 'Spreadsheets' },
            { v: 'pdf', label: 'PDFs' },
          ]}
        />
      </div>

      <div className="card p-3 mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"><IcSearch size={14} /></span>
          <input className="input !pl-8" placeholder="Search title, file number, extracted text…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Category</option>{DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Status</option>{Object.keys(DOC_STATUS_META).map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input !w-auto hidden sm:block" value={sec} onChange={(e) => setSec(e.target.value)}><option value="">Security</option>{SECURITY_LEVELS.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input !w-auto hidden md:block" value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">Department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}
          className={cx('btn-sm h-9 px-3 rounded-md border text-[12px] font-semibold cursor-pointer', mineOnly ? 'bg-pine-700 text-white border-pine-700' : 'bg-card text-ink-soft border-line')}>
          On my desk ({db.documents.filter((d) => d.orgId === me?.orgId && !d.archived && d.routeToUserId === me?.id).length})
        </button>
        <span className="ref text-ink-faint ml-auto">{docs.length} record{docs.length === 1 ? '' : 's'}</span>
      </div>

      {docs.length === 0 ? (
        <div className="card"><EmptyState icon={<IcFile size={20} />} title="No institutional documents have been uploaded yet"
          body="Upload policies, minutes, contracts or scanned correspondence. Every file is versioned and indexed for the register search.">
          {canUser('create') && <button className="btn-primary" onClick={() => setQa(true)}><IcPlus size={14} /> Upload the first document</button>}
        </EmptyState></div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead><tr><th className="th">File №</th><th className="th">Title</th><th className="th">Category</th><th className="th">Security</th><th className="th">Status</th><th className="th">Version</th><th className="th">With</th><th className="th">Owner</th><th className="th">Updated</th></tr></thead>
              <tbody>
                {docs.map((d) => {
                  const owner = users.find((u) => u.id === d.ownerId);
                  return (
                    <tr key={d.id} data-record={d.title} data-ref={d.fileNumber} data-open tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) e.currentTarget.click(); }} onClick={() => nav({ name: 'documents', id: d.id, tab: suiteFilter === 'all' ? undefined : suiteFilter })} className="cursor-pointer hover:bg-pine-50/70 transition-colors">
                      <td className="td ref whitespace-nowrap text-pine-700 font-medium">{d.fileNumber}</td>
                      <td className="td min-w-[240px]">
                        <p className="font-medium text-ink flex items-center gap-1.5">{d.ocr && <span className="text-brass-600" title="OCR indexed"><IcScan size={13} /></span>}<Hi text={d.title} q={q} /></p>
                        <p className="text-[11px] text-ink-faint font-mono mt-0.5">{d.fileName} · {fileSizeLabel(d.sizeKb)}</p>
                      </td>
                      <td className="td whitespace-nowrap text-ink-soft">{d.category}</td>
                      <td className="td"><Chip meta={SECURITY_META[d.security]} /></td>
                      <td className="td"><Chip meta={DOC_STATUS_META[d.status]} /></td>
                      <td className="td ref">v{d.versions[d.versions.length - 1].version} <span className="text-ink-faint">({d.versions.length})</span></td>
                      <td className="td whitespace-nowrap text-[12px] text-ink-soft">{d.routeToUserId === me?.id ? <span className="font-semibold text-brass-700">You</span> : users.find((u) => u.id === d.routeToUserId)?.name.split(' ')[0] ?? '·'}</td>
                      <td className="td whitespace-nowrap">{owner ? <span className="flex items-center gap-1.5"><Avatar name={owner.name} color={owner.color} size={20} /><span className="text-[12px]">{owner.name.split(' ')[0]}</span></span> : '—'}</td>
                      <td className="td whitespace-nowrap text-ink-faint text-[12px]">{relTime(d.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sel && <DocDetail key={sel.id} d={sel} onClose={() => nav({ name: 'documents', tab: suiteFilter === 'all' ? undefined : suiteFilter })} />}
      <QAHost open={qa ? 'doc' : null} onClose={() => setQa(false)} />
    </div>
  );
}

const OfficeEditor = lazy(() => import('../office/OfficeEditor'));
const DocPreview = lazy(() => import('../office/DocPreview'));
const TemplatePicker = lazy(() => import('../office/TemplatePicker'));

/* ── detail ──────────────────────────────────────────────────────────── */
function DocDetail({ d, onClose }: { d: DocumentRecord; onClose: () => void }) {
  const {
    db, me, users, departments, nav, canUser, backend, docDownload,
    addDocumentVersion, updateDocument, updateCorrespondence, restoreVersion, addComment, linkToMatter,
    archiveRecord, restoreRecord, decideApproval, canDecideApproval, requestApproval, cancelApproval,
    addDocTag, removeDocTag, lockDocument, unlockDocument, shareDocument, unshareDocument,
    compressDocument, secureDeleteDocument, toast, offlineCopies, offlinePolicy, saveOffline, removeOffline,
  } = useStore();
  const [verOpen, setVerOpen] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [sendingApr, setSendingApr] = useState(false);
  const [xeOpen, setXeOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [decideOpen, setDecideOpen] = useState<Exclude<ApprovalState, 'Pending'> | null>(null);
  const [archiveAsk, setArchiveAsk] = useState(false);
  const [comment, setComment] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(d.title);
  const [offlineLocal, setOffline] = useState(() => isDocOffline(d.id));
  const offline = backend ? offlineCopies.some((c) => c.docId === d.id) : offlineLocal;
  const offlineBlocked = backend && !!offlinePolicy && (!offlinePolicy.enabled || securityRank(d.security) > securityRank(offlinePolicy.maxSecurity));
  const [offlineBusy, setOfflineBusy] = useState(false);
  const readOnly = !canUser('create');
  /* security & collaboration state */
  const [tagInput, setTagInput] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);

  const lockedByMe = d.lock?.userId === me?.id;
  const lockedByOther = !!d.lock && d.lock.userId !== me?.id;
  const isSensitive = d.security === 'Confidential' || d.security === 'Highly Confidential';
  const canModify = canUser('create') && !lockedByOther;

  const toggleOffline = async () => {
    if (backend) {
      setOfflineBusy(true);
      try { if (offline) await removeOffline(d.id); else await saveOffline(d.id); } finally { setOfflineBusy(false); }
      return;
    }
    if (offline) {
      removeDocOffline(d.id);
      setOffline(false);
      toast('Offline copy removed — the register record is untouched', 'info');
    } else {
      const r = saveDocOffline(d);
      if (r.ok) { setOffline(true); toast('Available offline ✓', 'success'); }
      else toast(r.error ?? 'Unable to save offline.', 'error');
    }
  };

  const approval = db.approvals.find((a) => a.recordId === d.id);
  const comments = db.comments.filter((x) => x.targetType === 'document' && x.targetId === d.id);
  const owner = users.find((u) => u.id === d.ownerId);
  const matter = db.matters.find((m) => m.id === d.matterId);
  const myStep = approval && canDecideApproval(approval) ? approval.chain[approval.currentStep] : undefined;

  const [reg, setReg] = useState<RegistryState>(() => loadRegistry());
  const [linkFolderId, setLinkFolderId] = useState('');
  const [linkCorrId, setLinkCorrId] = useState('');
  useEffect(() => {
    const sync = () => setReg(loadRegistry());
    window.addEventListener(REGISTRY_EVENT, sync);
    return () => window.removeEventListener(REGISTRY_EVENT, sync);
  }, []);
  const orgFolders = useMemo(() => reg.folders.filter((f) => !f.orgId || f.orgId === me?.orgId), [reg.folders, me?.orgId]);
  const linkedFolders = useMemo(() => orgFolders.filter((f) => f.folios.some((fo) => fo.linkedType === 'document' && fo.linkedId === d.id)), [orgFolders, d.id]);
  const orgCorrs = useMemo(() => db.correspondence.filter((c) => c.orgId === me?.orgId && !c.archived), [db.correspondence, me?.orgId]);
  const linkedCorrs = useMemo(() => orgCorrs.filter((c) => c.attachments.includes(d.id)), [orgCorrs, d.id]);

  const doDownload = () => {
    if (backend) {
      if (d.storageKey) { void docDownload(d.id); return; }
      download(d.fileName.replace(/\.[^.]+$/, '') + '.txt', d.body ?? d.title);
      toast('Text of the record saved', 'info');
      return;
    }
    const content = d.body ?? `${d.title}\n${d.fileNumber}\n\nDocument content is stored in the object store in production deployments. This demo exports the record metadata and extracted text.`;
    download(d.fileName.replace(/\.[^.]+$/, '') + '.txt', content);
    toast('Secure download prepared', 'info');
  };

  const doPrint = () => {
    /* the print stylesheet isolates the record for a clean institutional copy */
    window.print();
  };

  return (
    <Drawer open onClose={onClose} w="max-w-2xl"
      title={<span className="flex items-center gap-2 flex-wrap"><span className="ref text-pine-700">{d.fileNumber}</span><Chip meta={DOC_STATUS_META[d.status]} /><Chip meta={SECURITY_META[d.security]} /></span>}
      subtitle={`${d.category} · owner ${owner?.name ?? '—'} · updated ${relTime(d.updatedAt)}`}
      footer={
        <div className="flex flex-wrap gap-2">
          {editorFor(d.mime, d.fileName) && !d.archived && ((backend ? d.storageKey : d.editorContent) || editorFor(d.mime, d.fileName) === 'word') && <button className="btn-primary btn-sm" onClick={() => setEditorId(d.id)}><IcEdit size={13} /> Open in {EDITOR_NAME[editorFor(d.mime, d.fileName)!]}</button>}
          {isNative(d.mime) && <button className="btn-ghost btn-sm" onClick={() => void import('../office/download').then((m) => m.downloadAsOffice(d)).catch((e) => toast((e as Error).message, 'error'))}><IcDownload size={13} /> Download as {editorFor(d.mime, d.fileName) === 'sheet' ? 'Excel' : 'Word'}</button>}
          {!isNative(d.mime) && <button className="btn-primary btn-sm" onClick={doDownload}><IcDownload size={13} /> Download</button>}
          <button className="btn-ghost btn-sm" hidden={isNative(d.mime)} onClick={doPrint} title="Print this record"><IcPrinter size={13} /> Print</button>
          <button className={cx('btn-sm', offline ? 'btn-brass' : 'btn-ghost')} onClick={toggleOffline} disabled={offlineBusy || (offlineBlocked && !offline)}
            title={offlineBlocked && !offline ? (offlinePolicy?.enabled ? `Your organisation does not allow ${d.security} documents to be kept offline` : 'Your organisation has switched off offline copies') : offline ? 'A local copy is cached for offline use. Click to remove it' : 'Cache this document for offline use'}>
            {offline ? <><IcCheck size={13} /> Available offline</> : <><IcArchive size={13} /> Make available offline</>}
          </button>
          {canUser('create') && <button className="btn-ghost btn-sm" disabled={backend && approval?.overall === 'Pending'} title={backend && approval?.overall === 'Pending' ? 'Waiting for approval. Withdraw the request to revise it.' : undefined} onClick={() => setVerOpen(true)}><IcHistory size={13} /> New version</button>}
          {backend && d.storageKey && !isNative(d.mime) && canModify && !d.archived && !(approval && approval.overall === 'Pending') && (
            <button className="btn-ghost btn-sm" onClick={() => setXeOpen(true)} title="Open in Word, WPS Office or a PDF editor and bring it back"><IcEdit size={13} /> Edit in your own app</button>
          )}
          {!isNative(d.mime) && (
            <button className="btn-ghost btn-sm" onClick={() => (backend && d.storageKey ? setCloudOpen(true) : nav({ name: 'cloud' }))} title="Save a copy to Google Drive, OneDrive, Dropbox or other storage, or bring an edited file back"><IcArchive size={13} /> Cloud storage</button>
          )}
          {d.status === 'Draft' && !d.archived && canUser('create') && (!approval || approval.overall !== 'Pending') && (
            <button className="btn-brass btn-sm" disabled={sendingApr} onClick={async () => { setSendingApr(true); await requestApproval(d.id); setSendingApr(false); }}><IcStamp size={13} /> Send for approval</button>
          )}
          {approval && approval.overall === 'Pending' && approval.requestedById === me?.id && (
            <button className="btn-ghost btn-sm" onClick={() => cancelApproval(approval.id)}>Withdraw request</button>
          )}
          {myStep && <button className="btn-brass btn-sm" onClick={() => setDecideOpen('Approved')}><IcCheck size={13} /> Approve</button>}
          {myStep && <button className="btn-danger btn-sm" onClick={() => setDecideOpen('Rejected')}><IcX size={13} /> Reject</button>}
          {myStep && <button className="btn-ghost btn-sm" onClick={() => setDecideOpen('Changes Requested')}><IcEdit size={13} /> Request changes</button>}
          {canUser('archive') && !d.archived && <button className="btn-ghost btn-sm !text-clay-600" onClick={() => setArchiveAsk(true)}><IcArchive size={13} /> Archive</button>}
          {d.archived && <button className="btn-ghost btn-sm" onClick={() => { restoreRecord('document', d.id); }}><IcRestore size={13} /> Restore</button>}
        </div>
      }>
      {editorId && <Suspense fallback={null}><OfficeEditor docId={editorId} onClose={() => setEditorId(null)} onOpen={setEditorId} /></Suspense>}
      <div className="space-y-4">
        {lockedByOther && (
          <div className="flex items-center gap-2.5 rounded-md border border-brass-300 bg-brass-50 px-3.5 py-2.5 anim-fade">
            <span className="text-brass-600"><IcLock size={16} /></span>
            <p className="text-[12.5px] text-brass-700 leading-snug">
              <span className="font-semibold">{d.lock?.userName}</span> has locked this file for editing
              {d.lock ? ` (${relTime(d.lock.at)})` : ''}. You can view and download, but changes are blocked until the lock is released.
            </p>
          </div>
        )}
        {lockedByMe && (
          <div className="flex items-center gap-2.5 rounded-md border border-pine-300 bg-pine-50 px-3.5 py-2.5 anim-fade">
            <span className="text-pine-600"><IcLock size={16} /></span>
            <p className="text-[12.5px] text-pine-700 flex-1">You hold the edit lock — others can view but not modify.</p>
            <button className="btn-ghost btn-sm" onClick={() => unlockDocument(d.id)}>Release lock</button>
          </div>
        )}
        <div>
          {renaming ? (
            <div className="flex gap-2 items-center">
              <input className="input flex-1 !font-display !font-bold !text-[15px]" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter' && titleDraft.trim()) { updateDocument(d.id, { title: titleDraft.trim() }, 'Renamed document'); setRenaming(false); toast('Document renamed'); } if (e.key === 'Escape') { setTitleDraft(d.title); setRenaming(false); } }} />
              <button className="btn-primary btn-sm !px-2" aria-label="Save title" onClick={() => { if (titleDraft.trim()) { updateDocument(d.id, { title: titleDraft.trim() }, 'Renamed document'); setRenaming(false); toast('Document renamed'); } }}><IcCheck size={14} /></button>
              <button className="btn-ghost btn-sm !px-2" aria-label="Cancel rename" onClick={() => { setTitleDraft(d.title); setRenaming(false); }}><IcX size={14} /></button>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <h4 className="font-display font-bold text-[17px] text-ink leading-snug flex-1">{d.title}</h4>
              {canUser('create') && (
                <button className="btn-ghost btn-sm !px-1.5 shrink-0" title="Rename document" aria-label="Rename document" onClick={() => { setTitleDraft(d.title); setRenaming(true); }}><IcEdit size={13} /></button>
              )}
            </div>
          )}
          <p className="text-[11.5px] font-mono text-ink-faint mt-1">
            {d.fileName} · {fileSizeLabel(d.sizeKb)}
            {d.originalKb ? ` (compressed from ${fileSizeLabel(d.originalKb)})` : ''}
            {' · '}{d.versions.length} version{d.versions.length === 1 ? '' : 's'}
          </p>
        </div>

        {/* preview */}
        {!editorId && <Suspense fallback={<p role="status" className="text-[13px] text-ink-faint">Loading the preview…</p>}><DocPreview d={d} /></Suspense>}

        <MinutingPanel d={d} />

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="card p-3.5">
            <KV k="File number" v={d.fileNumber} mono />
            <KV k="Category" v={d.category} />
            <KV k="Owner" v={owner?.name ?? '—'} />
            <KV k="Created" v={fmtDate(d.createdAt)} />
            <KV k="Last updated" v={fmtDateTime(d.updatedAt)} />
            <KV k="Retention" v={d.retention} />
            <KV k="Matter" v={matter ? <button className="text-pine-700 font-medium hover:underline cursor-pointer" onClick={() => nav({ name: 'matter', id: matter.id })}>{matter.fileNumber}</button> : (
              canUser('create') ? (
                <select className="input !h-7 !text-[12px]" value="" onChange={(e) => e.target.value && linkToMatter('document', d.id, e.target.value)}>
                  <option value="">Link to matter…</option>
                  {db.matters.filter((m) => m.orgId === me?.orgId && !m.archived).map((m) => <option key={m.id} value={m.id}>{m.fileNumber}</option>)}
                </select>
              ) : 'Not linked'
            )} />
          </div>
          <div className="card p-3.5">
            <p className="label flex items-center gap-1.5"><IcStamp size={12} /> Approval workflow</p>
            {!approval ? <p className="text-[12px] text-ink-faint">No approval chain on this record. {d.status === 'Draft' ? 'Use Send for approval to start one.' : ''}</p> : (
              <ol className="mt-1">
                {approval.chain.map((s, i) => (
                  <li key={i} className="flex items-center gap-2 py-1.5 border-b border-line-soft last:border-0">
                    <span className="ref text-ink-faint w-4">{i + 1}</span>
                    <span className={cx('text-[12.5px] flex-1', i === approval.currentStep && approval.overall === 'Pending' ? 'font-semibold text-ink' : 'text-ink-soft')}>{s.roleLabel ?? s.role}</span>
                    {s.userId && <span className="text-[10.5px] text-ink-faint">{users.find((u) => u.id === s.userId)?.name?.split(' ')[0]}</span>}
                    <Chip meta={APPROVAL_META[s.state]} />
                  </li>
                ))}
              </ol>
            )}
            {approval && approval.overall === 'Pending' && !myStep && (
              <p className="text-[11.5px] text-ink-faint mt-2 flex items-center gap-1.5"><IcLock size={12} /> Awaiting {approval.chain[approval.currentStep]?.roleLabel ?? approval.chain[approval.currentStep]?.role}. Decisions are checked on the server.</p>
            )}
            {myStep && <p className="text-[11.5px] text-brass-700 font-medium mt-2">{approval && approval.actingFor ? 'This step is yours to decide under a delegation.' : 'This step is assigned to your role.'}</p>}
            {approval?.dueAt && approval.overall === 'Pending' && <p className={cx('text-[11.5px] mt-1.5', Date.parse(approval.dueAt) < Date.now() ? 'text-clay-600 font-medium' : 'text-ink-faint')}>{Date.parse(approval.dueAt) < Date.now() ? 'Overdue since ' : 'Decision due by '}{new Date(approval.dueAt).toLocaleDateString('en-GB')}</p>}
          </div>
        </div>

        {/* registry folders & file jackets bidirectional links */}
        <div className="card p-3.5">
          <p className="label flex items-center gap-1.5"><IcLink size={12} /> Registry folders &amp; correspondence jackets</p>
          <div className="grid sm:grid-cols-2 gap-3 mt-2">
            <div>
              <p className="text-[11px] font-semibold text-ink-faint uppercase tracking-wide mb-1.5">Registry folders ({linkedFolders.length})</p>
              {linkedFolders.length === 0 ? (
                <p className="text-[11.5px] text-ink-faint mb-2">Not filed in a registry folder yet.</p>
              ) : (
                <div className="space-y-1 mb-2">
                  {linkedFolders.map((f) => (
                    <button key={f.id} type="button" onClick={() => { onClose(); nav({ name: 'documents', tab: 'folders' }); }}
                      className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-line-soft hover:bg-pine-50/70 transition-colors cursor-pointer">
                      <span className="min-w-0">
                        <span className="block text-[11px] font-mono text-pine-700 font-semibold truncate">{f.fileCode} · {f.volume}</span>
                        <span className="block text-[12px] text-ink truncate">{f.title}</span>
                      </span>
                      <span className="text-[10.5px] text-pine-700 shrink-0 font-semibold">Open</span>
                    </button>
                  ))}
                </div>
              )}
              {canUser('create') && orgFolders.length > 0 && (
                <div className="flex gap-1.5">
                  <select className="input !h-8 !text-[12px] flex-1 min-w-0" value={linkFolderId} onChange={(e) => setLinkFolderId(e.target.value)}>
                    <option value="">File in folder…</option>
                    {orgFolders.filter((f) => !linkedFolders.some((lf) => lf.id === f.id)).map((f) => (
                      <option key={f.id} value={f.id}>{f.fileCode} — {f.title}</option>
                    ))}
                  </select>
                  <button type="button" className="btn-ghost btn-sm !h-8 shrink-0" disabled={!linkFolderId}
                    onClick={() => {
                      const target = orgFolders.find((f) => f.id === linkFolderId);
                      if (!target) return;
                      addFolioToFolder(target.id, { direction: 'ATTACHMENT', title: d.title, ref: d.fileNumber, filedByName: me?.name ?? 'User', linkedType: 'document', linkedId: d.id });
                      setLinkFolderId('');
                      toast(`Filed into ${target.fileCode}`, 'success');
                    }}>File</button>
                </div>
              )}
            </div>
            <div>
              <p className="text-[11px] font-semibold text-ink-faint uppercase tracking-wide mb-1.5">File jackets ({linkedCorrs.length})</p>
              {linkedCorrs.length === 0 ? (
                <p className="text-[11.5px] text-ink-faint mb-2">Not attached to any correspondence jacket yet.</p>
              ) : (
                <div className="space-y-1 mb-2">
                  {linkedCorrs.map((c) => (
                    <button key={c.id} type="button" onClick={() => { onClose(); nav({ name: 'correspondence', id: c.id }); }}
                      className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-line-soft hover:bg-pine-50/70 transition-colors cursor-pointer">
                      <span className="min-w-0">
                        <span className="block text-[11px] font-mono text-pine-700 font-semibold truncate">{c.ref}</span>
                        <span className="block text-[12px] text-ink truncate">{c.subject}</span>
                      </span>
                      <span className="text-[10.5px] text-pine-700 shrink-0 font-semibold">Open</span>
                    </button>
                  ))}
                </div>
              )}
              {canUser('create') && orgCorrs.length > 0 && (
                <div className="flex gap-1.5">
                  <select className="input !h-8 !text-[12px] flex-1 min-w-0" value={linkCorrId} onChange={(e) => setLinkCorrId(e.target.value)}>
                    <option value="">Attach to jacket…</option>
                    {orgCorrs.filter((c) => !linkedCorrs.some((lc) => lc.id === c.id)).map((c) => (
                      <option key={c.id} value={c.id}>{c.ref} — {c.subject}</option>
                    ))}
                  </select>
                  <button type="button" className="btn-ghost btn-sm !h-8 shrink-0" disabled={!linkCorrId}
                    onClick={() => {
                      const target = orgCorrs.find((c) => c.id === linkCorrId);
                      if (!target) return;
                      updateCorrespondence(target.id, { attachments: [...target.attachments, d.id] }, `Attached document ${d.fileNumber}`);
                      setLinkCorrId('');
                      toast(`Attached to ${target.ref}`, 'success');
                    }}>Attach</button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* versions */}
        <div className="card p-3.5">
          <p className="label flex items-center gap-1.5"><IcHistory size={12} /> Version history · restorable, never overwritten</p>
          <div className="space-y-1">
            {[...d.versions].reverse().map((v) => (
              <div key={v.version} className="flex items-center gap-2.5 py-1.5 border-b border-line-soft last:border-0">
                <span className="ref font-semibold text-pine-700 w-10">v{v.version}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[12.5px] text-ink truncate">{v.note}</span>
                  <span className="block text-[10.5px] text-ink-faint">{users.find((u) => u.id === v.authorId)?.name ?? '—'} · {fmtDateTime(v.at)} · {fileSizeLabel(v.sizeKb)}</span>
                </span>
                {v.version !== d.versions[d.versions.length - 1].version && canUser('create') && (
                  <button className="btn-ghost btn-sm" onClick={() => restoreVersion(d.id, v.version)} title="Restore this version as the current one"><IcRestore size={12} /> Restore</button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* security & collaboration */}
        <div className="card p-3.5">
          <p className="label flex items-center gap-1.5"><IcLock size={12} /> Security & collaboration</p>

          {/* tags */}
          <div className="mt-1.5">
            <p className="text-[11px] font-semibold text-ink-faint uppercase tracking-wide mb-1.5">Tags</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {(d.tags ?? []).map((t) => (
                <span key={t} className="chip bg-pine-100 text-pine-700 !py-1 group">
                  #{t}
                  {canModify && (
                    <button aria-label={`Remove tag ${t}`} onClick={() => removeDocTag(d.id, t)}
                      className="ml-0.5 text-pine-500 hover:text-clay-600 cursor-pointer"><IcX size={11} /></button>
                  )}
                </span>
              ))}
              {canModify && (
                <input className="input !h-7 !w-36 !text-[12px]" placeholder="Add tag…" value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && tagInput.trim()) { addDocTag(d.id, tagInput); setTagInput(''); } }}
                  onBlur={() => { if (tagInput.trim()) { addDocTag(d.id, tagInput); setTagInput(''); } }} />
              )}
              {(d.tags ?? []).length === 0 && !canModify && <span className="text-[11.5px] text-ink-faint">No tags</span>}
            </div>
          </div>

          {/* sharing */}
          <div className="mt-3">
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[11px] font-semibold text-ink-faint uppercase tracking-wide">Shared with</p>
              {canUser('create') && <button className="btn-ghost btn-sm !h-6.5" onClick={() => setShareOpen(true)}><IcUsers size={12} /> Share</button>}
            </div>
            {(d.shares ?? []).length === 0 ? (
              <p className="text-[11.5px] text-ink-faint">Private — only the owner, authorised roles and explicit grants can access.</p>
            ) : (
              <div className="space-y-1">
                {(d.shares ?? []).map((s) => (
                  <div key={s.id} className="flex items-center gap-2 text-[12px]">
                    <span className="dot bg-steel-500" />
                    <span className="text-ink flex-1 truncate">{s.name} <span className="text-ink-faint">· by {s.grantedBy} · {relTime(s.at)}</span></span>
                    {canUser('create') && <button className="btn-ghost btn-sm !h-6 !text-clay-600" onClick={() => unshareDocument(d.id, s.id)}>Revoke</button>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* lock + compress + secure delete */}
          <div className="mt-3 flex flex-wrap gap-2">
            {!d.lock && canUser('create') && !lockedByOther && (
              <button className="btn-ghost btn-sm" onClick={() => lockDocument(d.id)}><IcLock size={12} /> Lock for editing</button>
            )}
            {!backend && canUser('create') && !d.originalKb && (
              <button className="btn-ghost btn-sm" onClick={() => compressDocument(d.id)} title="Reduce stored size of a heavy file"><IcDownload size={12} /> Compress file</button>
            )}
            {isSensitive && canUser('archive') && (
              <button className="btn-ghost btn-sm !text-clay-600" onClick={() => setDelOpen(true)}><IcX size={12} /> Secure delete</button>
            )}
          </div>
          {isSensitive && (
            <p className="text-[10.5px] text-ink-faint mt-2 flex items-center gap-1"><IcShield size={11} /> Classified {d.security} — deletion requires your password and is written to the immutable audit trail.</p>
          )}
        </div>

        {/* comments */}
        <div>
          <p className="label flex items-center gap-1.5"><IcPaperclip size={12} /> Comments ({comments.length})</p>
          <div className="mb-2"><CommentThread docId={d.id} canReply={!readOnly} /></div>
          {!readOnly && (
            <div className="flex gap-2">
              <input className="input flex-1" placeholder="Comment on this document…" value={comment} onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && comment.trim()) { addComment('document', d.id, comment.trim()); setComment(''); } }} />
              <button className="btn-ghost" onClick={() => { if (comment.trim()) { addComment('document', d.id, comment.trim()); setComment(''); } }}>Post</button>
            </div>
          )}
        </div>
      </div>

      {/* new version modal */}
      {backend && <ExternalEdit open={xeOpen} onClose={() => setXeOpen(false)} docId={d.id} title={d.title} />}
      {backend && <DocumentCloud open={cloudOpen} onClose={() => setCloudOpen(false)} docId={d.id} title={d.title} versionId={(d as { currentVersionId?: string }).currentVersionId} />}
      <VersionModal open={verOpen} onClose={() => setVerOpen(false)} onSave={(note, file) => { addDocumentVersion(d.id, { note, file, fileName: file?.name, sizeKb: file ? Math.max(1, Math.round(file.size / 1024)) : undefined }); setVerOpen(false); }} />

      {/* decide modal */}
      <Modal open={!!decideOpen} onClose={() => setDecideOpen(null)} title={`Decision: ${decideOpen}`}
        subtitle="Every decision is written to the audit trail with your name and timestamp"
        footer={<>
          <button className="btn-ghost" onClick={() => setDecideOpen(null)}>Cancel</button>
          <button className={decideOpen === 'Rejected' ? 'btn-danger' : 'btn-primary'} onClick={() => {
            const cm = (document.getElementById('appr-comment') as HTMLTextAreaElement)?.value ?? '';
            if (decideOpen) decideApproval(approval!.id, decideOpen, cm.trim() || undefined);
            setDecideOpen(null);
          }}>Record decision</button>
        </>}>
        <Field label="Comment (recorded with the decision)">
          <textarea id="appr-comment" className="textarea" rows={3} placeholder="e.g. Approved for circulation. / Tighten clause 4 before circulation." />
        </Field>
      </Modal>

      <Confirm open={archiveAsk} onClose={() => setArchiveAsk(false)} title="Archive this document?"
        body={<>Archiving moves <span className="font-semibold text-ink">{d.title}</span> to the institutional archive under its retention policy. It remains restorable; versions are preserved.</>}
        confirmLabel="Archive document" onConfirm={() => { archiveRecord('document', d.id); onClose(); }} />

      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} docTitle={d.title}
        people={users.filter((u) => u.orgId === me?.orgId && u.id !== me?.id && u.active)}
        depts={departments}
        onShare={(s) => { shareDocument(d.id, s); setShareOpen(false); }} />

      <SecureDeleteModal open={delOpen} onClose={() => setDelOpen(false)} doc={d}
        onDelete={(pw) => secureDeleteDocument(d.id, pw)} onDone={onClose} />
    </Drawer>
  );
}

/* ── share dialog ────────────────────────────────────────────────────── */
function ShareModal({ open, onClose, docTitle, people, depts, onShare }: {
  open: boolean; onClose: () => void; docTitle: string;
  people: { id: string; name: string; title: string }[];
  depts: { id: string; name: string }[];
  onShare: (s: { userId?: string; departmentId?: string; name: string }) => void;
}) {
  const [kind, setKind] = useState<'user' | 'department'>('user');
  const [userId, setUserId] = useState('');
  const [deptId, setDeptId] = useState('');
  const ready = kind === 'user' ? !!userId : !!deptId;
  const submit = () => {
    if (kind === 'user') {
      const u = people.find((p) => p.id === userId);
      if (u) onShare({ userId: u.id, name: u.name });
    } else {
      const dep = depts.find((x) => x.id === deptId);
      if (dep) onShare({ departmentId: dep.id, name: `Dept — ${dep.name}` });
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Share within the organisation" w="max-w-md"
      subtitle={<span>Grant access to <span className="font-semibold text-ink">{docTitle}</span>. The grant is recorded and revocable.</span>}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready} onClick={submit}>Grant access</button></>}>
      <Seg value={kind} onChange={setKind} options={[{ v: 'user', label: 'A person' }, { v: 'department', label: 'A department' }]} />
      <div className="mt-3">
        {kind === 'user' ? (
          <Field label="Person" req>
            <select className="input" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Select person…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.title}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Department" req>
            <select className="input" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
              <option value="">Select department…</option>
              {depts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        )}
        <p className="text-[11px] text-ink-faint mt-2">Sharing never weakens the file's security classification — recipients still need the matching clearance.</p>
      </div>
    </Modal>
  );
}

/* ── password-gated secure delete ───────────────────────────────────── */
function SecureDeleteModal({ open, onClose, doc, onDelete, onDone }: {
  open: boolean; onClose: () => void; doc: DocumentRecord;
  onDelete: (password: string) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
  onDone: () => void;
}) {
  const { backend } = useStore();
  const [pwd, setPwd] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = () => {
    setErr('');
    if (!pwd) { setErr('Enter your password to confirm.'); return; }
    setBusy(true);
    /* small delay so the re-authentication feels deliberate, not instant */
    window.setTimeout(() => {
      void Promise.resolve(onDelete(pwd)).then((r) => {
        setBusy(false);
        if (!r.ok) { setErr(r.error ?? 'Unable to delete.'); setPwd(''); return; }
        setPwd('');
        onDone();
      });
    }, 450);
  };
  return (
    <Modal open={open} onClose={onClose} title="Secure delete — sensitive file" w="max-w-md"
      subtitle={<span><span className="font-semibold text-ink">{doc.title}</span> is classified <span className="font-semibold text-clay-600">{doc.security}</span>.</span>}
      footer={<><button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-danger" disabled={busy} onClick={submit}>
          {busy ? <><span className="animate-pulse">Verifying…</span></> : 'Verify & delete permanently'}
        </button></>}>
      <div className="rounded-md border border-clay-100 bg-clay-50 px-3 py-2.5 text-[12px] text-clay-700 leading-relaxed">
        {backend
          ? 'This removes the document from the register for everyone. The record, its versions and its minutes are kept for accountability and cannot be changed. Your password is required and the removal is written to the audit trail. A document under legal hold cannot be removed.'
          : 'This permanently removes the file and all its versions from the register. It cannot be restored from the archive. Your password is required and the deletion is written to the immutable audit trail.'}
      </div>
      <div className="mt-3">
        <Field label="Confirm with your password" req error={err || undefined}>
          <input type="password" className="input" value={pwd} autoComplete="current-password"
            onChange={(e) => setPwd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function VersionModal({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (note: string, file?: File) => void }) {
  const [note, setNote] = useState('');
  const [fname, setFname] = useState('');
  const [file, setFile] = useState<File | undefined>();
  return (
    <Modal open={open} onClose={onClose} title="Record a new version" subtitle="Previous versions are preserved and restorable"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!note.trim()} onClick={() => { onSave(note.trim(), file); setNote(''); setFname(''); setFile(undefined); }}>Save version</button></>}>
      <div className="space-y-3">
        <Field label="Change description" req>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Incorporated legal comments" />
        </Field>
        <Field label="Replacement file (optional)">
          <input type="file" className="input !py-1.5" onChange={(e) => { setFile(e.target.files?.[0]); setFname(e.target.files?.[0]?.name ?? ''); }} />
          {fname && <p className="text-[11px] text-ink-faint mt-1 font-mono">{fname}</p>}
        </Field>
      </div>
    </Modal>
  );
}

void IcSeal;
