import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/store';
import * as docsvc from '../lib/docs-service';
import type { DocumentRecord } from '../lib/types';
import { CortexaWord } from './components/word/CortexaWord';
import { DEFAULT_WORD_PAGE_SETUP } from './data/templates';
import { importWordFile, triggerDownload } from './lib/wordInterop';
import DocxView from './DocxView';
import PdfView from './PdfView';
import PdfTextEditor from './PdfTextEditor';
import PdfStudio from './pdf/PdfStudio';
import MinutesPanel from './MinutesPanel';
import Shortcuts from './Shortcuts';
import { ProofMenu, WordFinder } from './proofing/Proofing';
import { DOC_CANVAS_OPTIONS, getDocCanvas, setDocCanvas, type DocCanvasMode } from '../lib/theme';
import { Keyboard, X } from 'lucide-react';
import { editorHost } from './services/host';
import OcrPanel from './OcrPanel';
import { CortexaSheet } from './components/sheet/CortexaSheet';
import { CortexaPdf } from './components/pdf/CortexaPdf';
import { importWorkbookFile } from './lib/sheetInterop';
import { EDITOR_NAME, editorFor, isNative, SHEET_EXT, SHEET_MIME, WORD_EXT, WORD_MIME, type EditorKind } from './format';
import { setEditorHost } from './services/host';
import type { OfficeDocument, Organisation, SessionActor } from './types/office';
import './office.css';

const toBase64 = (bytes: Uint8Array) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const wordBody = (html: string, pageSetup = DEFAULT_WORD_PAGE_SETUP) => JSON.stringify({ html, pageSetup, trackedChanges: [] });

/** Turns whatever the record holds into the editor's body: our own format, or an imported office file. */
async function loadBody(d: DocumentRecord, kind: EditorKind): Promise<{ body: string; warnings: string[]; original?: ArrayBuffer }> {
  if (d.editorContent) return { body: d.editorContent, warnings: [] };
  const versionId = (d as Partial<docsvc.ServerDoc>).currentVersionId;
  if (versionId && d.storageKey) {
    const link = await docsvc.downloadUrl(versionId);
    if (!link.ok || !link.data) throw new Error(link.error ?? 'The file could not be opened.');
    const res = await fetch(link.data.url);
    if (!res.ok) throw new Error('The file could not be downloaded. Check your connection and try again.');
    if (isNative(d.mime)) return { body: await res.text(), warnings: [] };
    if (kind === 'pdf') {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { body: JSON.stringify({ sourceName: d.fileName, pageCount: 1, annotations: [], inlinePdfBase64: toBase64(bytes) }), warnings: [] };
    }
    const file = new File([await res.blob()], d.fileName);
    // Word files are shown as they arrived first; conversion happens only if the person chooses to edit.
    if (/\.docx$/i.test(d.fileName)) return { body: '', warnings: [], original: await file.arrayBuffer() };
    if (kind === 'sheet') { const r = await importWorkbookFile(file); return { body: JSON.stringify(r.workbook), warnings: r.warnings }; }
    const r = await importWordFile(file);
    return { body: wordBody(r.html, r.pageSetup), warnings: r.warnings };
  }
  if (kind !== 'word') throw new Error('This record has no stored file to open.');
  const p = document.createElement('div');
  return { body: wordBody((d.body ?? '').split('\n').map((line) => { p.textContent = line; return `<p>${p.innerHTML}</p>`; }).join('')), warnings: [] };
}

/** Text kept on the record so it can be found by search. */
const searchText = (kind: EditorKind, body: string) => {
  try {
    const x = JSON.parse(body);
    const text = kind === 'word' ? new DOMParser().parseFromString(x.html ?? '', 'text/html').body.textContent
      : kind === 'sheet' ? x.sheets.map((sh: { name: string; cells: Record<string, string> }) => `${sh.name} ${Object.values(sh.cells).join(' ')}`).join(' ')
      : x.extractedTextPreview;
    return String(text ?? '').slice(0, 100000);
  } catch { return ''; }
};
const fileFor = (kind: EditorKind, title: string, body: string) => {
  const name = title.replace(/[/\\]+/g, '-').slice(0, 150);
  if (kind === 'pdf') return new File([fromBase64(JSON.parse(body).inlinePdfBase64)], `${name.replace(/\.pdf$/i, '')}.pdf`, { type: 'application/pdf' });
  return kind === 'sheet' ? new File([body], `${name}${SHEET_EXT}`, { type: SHEET_MIME }) : new File([body], `${name}${WORD_EXT}`, { type: WORD_MIME });
};

export default function OfficeEditor({ docId, onClose, onOpen, startEditing }: { docId: string; onClose: () => void; onOpen: (id: string) => void; startEditing?: boolean }) {
  const { db, me, backend, canUser, toast, addDocument, saveEditorVersion } = useStore();
  const record = db.documents.find((d) => d.id === docId);
  const org = db.orgs.find((o) => o.id === me?.orgId);
  const [doc, setDoc] = useState<OfficeDocument | null>(null);
  const [error, setError] = useState('');
  const [original, setOriginal] = useState<ArrayBuffer | null>(null);
  // Existing records open for reading; only a brand-new one starts in edit.
  const [editing, setEditing] = useState(!!startEditing);
  const [reload, setReload] = useState(0);
  // Independent Document Canvas appearance (White / Warm Paper / Soft Sage / Dark Ash) decoupled from app theme
  const [canvas, setCanvas] = useState<DocCanvasMode>(() => getDocCanvas());
  const [comfortFocus, setComfortFocus] = useState(false);
  const pickCanvas = (next: DocCanvasMode) => { setCanvas(next); setDocCanvas(next); };
  const [textEdit, setTextEdit] = useState(false);
  const [side, setSide] = useState<'minutes' | 'words' | null>(null);
  const [help, setHelp] = useState(false);
  const [picked, setPicked] = useState('');
  const openWords = () => { setPicked(window.getSelection()?.toString().trim().split(/\s+/)[0]?.replace(/[^A-Za-z'-]/g, '') ?? ''); setSide('words'); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); setHelp((v) => !v); }
      else if (e.shiftKey && e.key === 'F7') { e.preventDefault(); openWords(); }
      else if (e.key === 'Escape') setHelp(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [classic, setClassic] = useState(false); // the earlier tool set: redaction, stamps, forms, compare
  // Decoded once per version: a new array on every render would restart the viewer and lose the selection.
  const pdfBytes = useMemo(() => (doc?.kind === 'pdf' ? fromBase64(JSON.parse(doc.bodyContent).inlinePdfBase64) : null), [doc?.kind, doc?.bodyContent]);
  const first = useRef(docId);
  useEffect(() => { if (first.current !== docId) { first.current = docId; setEditing(false); setTextEdit(false); setClassic(false); } }, [docId]);
  const mayEdit = canUser('create') && !!record && !record.archived && !db.approvals.some((a) => a.recordId === docId && a.overall === 'Pending') && !(record.lock && record.lock.userId !== me?.id);
  const isEditing = editing && mayEdit;
  const [ocrOpen, setOcrOpen] = useState(false);
  const rowVersion = useRef(0);
  const records = useRef(db.documents); records.current = db.documents;
  const [kind, setKind] = useState<EditorKind>('word');

  const actor: SessionActor = { uid: me?.id ?? '', displayName: me?.name ?? '', email: me?.email ?? '', mode: 'local', role: canUser('create') ? 'staff' : 'viewer', department: '' } as SessionActor;

  const toOffice = (d: DocumentRecord, body: string, as: EditorKind): OfficeDocument => {
    const pending = db.approvals.some((a) => a.recordId === d.id && a.overall === 'Pending');
    return {
      id: d.id, orgId: d.orgId, kind: as, title: d.title, referenceNumber: d.fileNumber, department: '', moduleLink: 'Documents',
      status: d.status as OfficeDocument['status'], ownerId: d.ownerId, ownerName: '', updatedBy: me?.id ?? '', updatedByName: me?.name ?? '',
      versionNumber: d.versions.length || 1, isArchived: d.archived, isLocked: !canUser('create') || pending || (!!d.lock && d.lock.userId !== me?.id),
      bodyContent: body, retentionYears: 7, collaboratorIds: [], createdAt: d.createdAt, updatedAt: d.updatedAt,
    };
  };

  useEffect(() => {
    let live = true;
    const d = records.current.find((x) => x.id === docId);
    if (!d) { setError('That document is not available to you.'); return; }
    rowVersion.current = (d as Partial<docsvc.ServerDoc>).rowVersion ?? 0;
    const as = editorFor(d.mime, d.fileName) ?? 'word';
    setKind(as); setDoc(null); setError(''); setOriginal(null);
    loadBody(d, as).then(({ body, warnings, original: file }) => {
      if (!live) return;
      if (file) { setOriginal(file); return; }
      setDoc(toOffice(d, body, as));
      if (warnings.length) toast(`Imported with ${warnings.length} compatibility notes. The original file stays in the version history.`, 'info');
    }).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, reload]);

  const editCopy = async () => {
    const d = records.current.find((x) => x.id === docId);
    if (!d || !original) return;
    try {
      const r = await importWordFile(new File([original], d.fileName));
      setDoc(toOffice(d, wordBody(r.html, r.pageSetup), 'word'));
      setOriginal(null);
      setEditing(true);
      toast('Editing a converted copy. The original stays in the version history.', 'info');
    } catch (e) { setError((e as Error).message); }
  };

  // OCR results become new records, so the file that was read is never altered.
  async function createFrom(as: EditorKind, title: string, body: string) {
    const file = fileFor(as, title, body);
    const made = await addDocument({ title, category: record?.category ?? 'Other', security: record?.security ?? 'Internal', departmentId: record?.departmentId, fileName: file.name, file, mime: file.type, sizeKb: Math.ceil(file.size / 1024), body: searchText(as, body), editorContent: backend ? undefined : body });
    if (made) { setOcrOpen(false); onOpen(made.id); }
  }

  async function setMode(edit: boolean) {
    if (edit === isEditing) return;
    if (edit) { if (original) await editCopy(); else setEditing(true); return; }
    if (!window.confirm('Switch to Read? Unsaved changes will be lost.')) return;
    setEditing(false); setTextEdit(false); setClassic(false); setReload((n) => n + 1); // show what is actually stored
  }

  setEditorHost({
    save: async (current, title, body, note) => {
      const r = await saveEditorVersion(current.id, { expectedRowVersion: rowVersion.current, title, file: fileFor(current.kind, title, body), content: body, text: searchText(current.kind, body), note });
      if (!r.ok) throw new Error(r.error ?? 'The document could not be saved.');
      rowVersion.current = r.rowVersion ?? rowVersion.current;
      return { ...current, title, bodyContent: body, versionNumber: current.versionNumber + 1 };
    },
    create: async (input) => {
      const file = fileFor(input.kind, input.title, input.bodyContent);
      const made = await addDocument({
        title: input.title, category: record?.category ?? 'Other', security: record?.security ?? 'Internal', departmentId: record?.departmentId,
        fileName: file.name, file, mime: file.type, sizeKb: Math.ceil(file.size / 1024),
        body: searchText(input.kind, input.bodyContent), editorContent: backend ? undefined : input.bodyContent,
      });
      if (!made) throw new Error('The new record could not be created.');
      return { ...toOffice(made, input.bodyContent, input.kind), kind: input.kind };
    },
  });
  useEffect(() => () => setEditorHost(null), []);

  // Keep the keyboard inside the editor: without this, Enter still presses the button behind it.
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const app = document.getElementById('root');
    const before = document.activeElement as HTMLElement | null;
    app?.setAttribute('inert', '');
    dialog.current?.focus();
    return () => { app?.removeAttribute('inert'); before?.focus(); };
  }, []);

  const officeOrg = useMemo(() => ({ id: org?.id ?? '', name: org?.name ?? '', code: '', letterheadLine1: org?.name ?? '', retentionYears: 7, aiAssistEnabled: false }) as unknown as Organisation, [org?.id, org?.name]);

  return createPortal(
    <div ref={dialog} tabIndex={-1} data-doc-canvas={canvas} data-doc-focus={comfortFocus ? 'on' : 'off'} className={`office-editor ${isEditing ? '' : 'office-reading'} fixed inset-0 z-[60] bg-paper flex flex-col`} role="dialog" aria-modal="true" aria-label={`CORTEXA ${EDITOR_NAME[kind]}`}>
      <div className="flex items-center gap-2 border-b border-line bg-card px-4 py-2.5 flex-wrap sm:flex-nowrap">
        <span className="mr-auto truncate font-editorial font-medium text-[15px] text-ink">
          CORTEXA {EDITOR_NAME[kind]}
          <span className="hidden sm:inline font-sans text-[12px] font-normal text-ink-faint"> · {record?.title}</span>
        </span>
        <div role="group" aria-label="Editor mode" className="flex rounded-[10px] border border-line bg-surface-elevated p-0.5 gap-0.5">
          <button aria-pressed={!isEditing} className={`px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold cursor-pointer transition-colors ${!isEditing ? 'bg-card text-ink shadow-xs' : 'text-ink-faint hover:text-ink'}`} onClick={() => void setMode(false)}>Read</button>
          <button aria-pressed={isEditing} disabled={!mayEdit} title={mayEdit ? '' : 'You cannot edit this record at the moment'} className={`px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-40 ${isEditing ? 'bg-card text-ink shadow-xs' : 'text-ink-faint hover:text-ink'}`} onClick={() => void setMode(true)}>Edit</button>
        </div>
        {kind === 'pdf' && doc && isEditing && classic && <button className="btn-primary btn-sm whitespace-nowrap" onClick={() => { if (window.confirm('Unsaved marks on this screen will be lost. Continue?')) setClassic(false); }}>Markup and sign</button>}
        {kind === 'pdf' && doc && <button className="btn-ghost btn-sm" onClick={() => setOcrOpen(true)}>OCR</button>}
        <button className={`btn-sm whitespace-nowrap ${side === 'minutes' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={side === 'minutes'} onClick={() => setSide(side === 'minutes' ? null : 'minutes')}>Minutes</button>
        {kind === 'word' && <button className={`btn-sm ${side === 'words' ? 'btn-primary' : 'btn-ghost'}`} aria-label="Dictionary and thesaurus" title="Dictionary and thesaurus (Shift+F7)" onMouseDown={(e) => e.preventDefault()} onClick={() => (side === 'words' ? setSide(null) : openWords())}>Aa</button>}
        <div role="radiogroup" aria-label="Document reading mode" className="hidden md:flex items-center gap-1 rounded-[10px] border border-line bg-surface-elevated p-0.5" title="Eye-friendly document reading mode (independent of app theme)">
          {DOC_CANVAS_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={canvas === o.value}
              aria-label={`Reading mode: ${o.label}`}
              title={o.label}
              onClick={() => pickCanvas(o.value)}
              className={`h-7 px-2 rounded-[8px] border flex items-center gap-1.5 text-[10.5px] font-mono cursor-pointer transition-all ${canvas === o.value ? 'border-pine-600 bg-card text-ink font-medium' : 'border-transparent text-ink-faint hover:text-ink'}`}
            >
              <span className="size-3 rounded-full border border-black/20 shrink-0" style={{ background: o.swatch }} />
              <span>{o.shortLabel}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={comfortFocus}
          onClick={() => setComfortFocus((v) => !v)}
          className={`btn-sm hidden lg:inline-flex ${comfortFocus ? 'btn-primary' : 'btn-ghost'}`}
          title="Warm eye-comfort reading filter"
        >
          Eye comfort
        </button>
        <button className="btn-ghost btn-sm !px-2 hidden sm:inline-flex" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (Ctrl+/)" onClick={() => setHelp(true)}><Keyboard size={15} strokeWidth={1.6} /></button>
        <button className="btn-ghost btn-sm !px-2" aria-label="Close editor" onClick={() => { if (!isEditing || window.confirm('Close the editor? Unsaved changes will be lost.')) onClose(); }}><X size={15} strokeWidth={1.6} /></button>
      </div>
      {ocrOpen && doc && pdfBytes && <OcrPanel bytes={pdfBytes!} canCreate={canUser('create')} onClose={() => setOcrOpen(false)}
        onWord={(text) => void createFrom('word', `${doc.title} (text)`, wordBody(text.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('')))}
        onSearchable={(bytes, text) => void createFrom('pdf', `${doc.title} (searchable)`, JSON.stringify({ inlinePdfBase64: toBase64(bytes), annotations: [], extractedTextPreview: text }))} />}
      <div className="relative flex min-h-0 flex-1">
      <div className="min-h-0 min-w-0 flex-1 overflow-auto">
        {error ? <p role="alert" className="p-6 text-sm text-red-700">{error}</p>
          : original ? (
            <div className="flex h-full flex-col">
              <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-xs">
                <span className="mr-auto">Original file, read only</span>
                <button className="btn-ghost btn-sm" onClick={() => triggerDownload(new Blob([original]), record?.fileName ?? 'document.docx')}>Download original</button>
              </div>
              <div className="min-h-0 flex-1"><DocxView data={original} /></div>
            </div>
          )
          : doc && kind === 'pdf' && textEdit && mayEdit ? <PdfTextEditor bytes={pdfBytes!} onCancel={() => setTextEdit(false)}
              onSave={async (bytes, text) => {
                const body = JSON.stringify({ ...JSON.parse(doc.bodyContent), inlinePdfBase64: toBase64(bytes), annotations: [], extractedTextPreview: text });
                setDoc(await editorHost().save(doc, doc.title, body, 'Text edited'));
                setTextEdit(false); toast('Saved as a new version. Earlier versions keep the old text.', 'info');
              }} />
          : doc && kind === 'pdf' && isEditing && !classic ? <PdfStudio bytes={pdfBytes!} title={doc.title} onClose={() => setEditing(false)} onEditText={() => setTextEdit(true)} onClassic={() => setClassic(true)}
              onSave={async (bytes) => {
                const body = JSON.stringify({ ...JSON.parse(doc.bodyContent), inlinePdfBase64: toBase64(bytes), annotations: [] });
                setDoc(await editorHost().save(doc, doc.title, body, 'Edited in CORTEXA PDF'));
                toast('Saved as a new version.', 'info');
              }} />
          : doc && kind === 'pdf' && !isEditing ? <PdfView bytes={pdfBytes!} />
          : !doc ? <p className="p-6 text-sm text-ink-soft">Opening document…</p>
          : (() => {
            const Editor = kind === 'sheet' ? CortexaSheet : kind === 'pdf' ? CortexaPdf : CortexaWord;
            return <Editor key={`${doc.id}-${isEditing}`} actor={actor} org={officeOrg} doc={isEditing ? { ...doc, isLocked: false } : { ...doc, isLocked: true }} onToast={(m: string) => toast(m, 'info')} onDocUpdated={setDoc}
              onDocCreated={(next: OfficeDocument) => { if (next.id !== docId) onOpen(next.id); }} />;
          })()}
      </div>
      {side && doc !== undefined && (
        <section aria-label={side === 'minutes' ? 'Minutes and comments' : 'Dictionary and thesaurus'} className="absolute inset-y-0 right-0 z-30 w-[min(22rem,90vw)] overflow-auto border-l border-line bg-card p-3 shadow-xl md:static md:shrink-0 md:shadow-none">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-bold text-sm">{side === 'minutes' ? 'Minutes and comments' : 'Dictionary and thesaurus'}</h2><button className="btn-ghost btn-sm" onClick={() => setSide(null)}>Hide</button></div>
          {side === 'minutes' ? <MinutesPanel docId={docId} /> : <WordFinder key={picked} initial={picked} />}
        </section>
      )}
      </div>
      <ProofMenu />
      {help && <Shortcuts kind={kind} onClose={() => setHelp(false)} />}
    </div>,
    document.body,
  );
}
