import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/store';
import * as docsvc from '../lib/docs-service';
import type { DocumentRecord } from '../lib/types';
import { CortexaWord } from './components/word/CortexaWord';
import { DEFAULT_WORD_PAGE_SETUP } from './data/templates';
import { importWordFile } from './lib/wordInterop';
import { isNativeWord, WORD_EXT, WORD_MIME } from './format';
import { setEditorHost } from './services/host';
import type { OfficeDocument, Organisation, SessionActor } from './types/office';
import './office.css';

/** Turns whatever the record holds into the editor's body: our own format, or an imported office file. */
async function loadBody(d: DocumentRecord): Promise<{ body: string; warnings: string[] }> {
  const wrap = (html: string) => JSON.stringify({ html, pageSetup: DEFAULT_WORD_PAGE_SETUP, trackedChanges: [] });
  if (d.editorContent) return { body: d.editorContent, warnings: [] };
  const versionId = (d as Partial<docsvc.ServerDoc>).currentVersionId;
  if (versionId && d.storageKey) {
    const link = await docsvc.downloadUrl(versionId);
    if (!link.ok || !link.data) throw new Error(link.error ?? 'The file could not be opened.');
    const res = await fetch(link.data.url);
    if (!res.ok) throw new Error('The file could not be downloaded. Check your connection and try again.');
    if (isNativeWord(d.mime)) return { body: await res.text(), warnings: [] };
    const imported = await importWordFile(new File([await res.blob()], d.fileName));
    return { body: wrap(imported.html), warnings: imported.warnings };
  }
  const p = document.createElement('div');
  return { body: wrap((d.body ?? '').split('\n').map((line) => { p.textContent = line; return `<p>${p.innerHTML}</p>`; }).join('')), warnings: [] };
}

const plainText = (body: string) => {
  try { return new DOMParser().parseFromString(JSON.parse(body).html ?? '', 'text/html').body.textContent?.slice(0, 100000) ?? ''; }
  catch { return ''; }
};
const fileFor = (title: string, body: string) =>
  new File([body], `${title.replace(/[/\\]+/g, '-').slice(0, 150)}${WORD_EXT}`, { type: WORD_MIME });

export default function WordEditor({ docId, onClose, onOpen }: { docId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { db, me, backend, canUser, toast, addDocument, saveEditorVersion } = useStore();
  const record = db.documents.find((d) => d.id === docId);
  const org = db.orgs.find((o) => o.id === me?.orgId);
  const [doc, setDoc] = useState<OfficeDocument | null>(null);
  const [error, setError] = useState('');
  const rowVersion = useRef(0);
  const records = useRef(db.documents); records.current = db.documents;

  const actor: SessionActor = { uid: me?.id ?? '', displayName: me?.name ?? '', email: me?.email ?? '', mode: 'local', role: canUser('create') ? 'staff' : 'viewer', department: '' } as SessionActor;

  const toOffice = (d: DocumentRecord, body: string): OfficeDocument => {
    const pending = db.approvals.some((a) => a.recordId === d.id && a.overall === 'Pending');
    return {
      id: d.id, orgId: d.orgId, kind: 'word', title: d.title, referenceNumber: d.fileNumber, department: '', moduleLink: 'Documents',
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
    loadBody(d).then(({ body, warnings }) => {
      if (!live) return;
      setDoc(toOffice(d, body));
      if (warnings.length) toast(`Imported with ${warnings.length} compatibility notes. The original file stays in the version history.`, 'info');
    }).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  setEditorHost({
    save: async (current, title, body, note) => {
      const r = await saveEditorVersion(current.id, { expectedRowVersion: rowVersion.current, title, file: fileFor(title, body), content: body, text: plainText(body), note });
      if (!r.ok) throw new Error(r.error ?? 'The document could not be saved.');
      rowVersion.current = r.rowVersion ?? rowVersion.current;
      return { ...current, title, bodyContent: body, versionNumber: current.versionNumber + 1 };
    },
    create: async (input) => {
      const isPdf = input.kind === 'pdf';
      let file: File;
      if (isPdf) {
        const b64 = JSON.parse(input.bodyContent).inlinePdfBase64 as string;
        file = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], `${input.title.replace(/[/\\]+/g, '-')}.pdf`, { type: 'application/pdf' });
      } else file = fileFor(input.title, input.bodyContent);
      const made = await addDocument({
        title: input.title, category: record?.category ?? 'Other', security: record?.security ?? 'Internal', departmentId: record?.departmentId,
        fileName: file.name, file, mime: file.type, sizeKb: Math.ceil(file.size / 1024),
        body: isPdf ? undefined : plainText(input.bodyContent), editorContent: !backend && !isPdf ? input.bodyContent : undefined,
      });
      if (!made) throw new Error('The new record could not be created.');
      return { ...toOffice(made, input.bodyContent), kind: input.kind };
    },
  });
  useEffect(() => () => setEditorHost(null), []);

  const officeOrg = useMemo(() => ({ id: org?.id ?? '', name: org?.name ?? '', code: '', letterheadLine1: org?.name ?? '', retentionYears: 7, aiAssistEnabled: false }) as unknown as Organisation, [org?.id, org?.name]);

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-paper flex flex-col" role="dialog" aria-modal="true" aria-label="CORTEXA Word">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="font-bold text-sm">CORTEXA Word</span>
        <button className="btn-ghost btn-sm" onClick={() => { if (window.confirm('Close the editor? Unsaved changes will be lost.')) onClose(); }}>Close</button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {error ? <p role="alert" className="p-6 text-sm text-red-700">{error}</p>
          : !doc ? <p className="p-6 text-sm text-ink-soft">Opening document…</p>
          : <CortexaWord key={doc.id} actor={actor} org={officeOrg} doc={doc} onToast={(m) => toast(m, 'info')}
              onDocUpdated={setDoc}
              onDocCreated={(next) => { if (next.kind === 'word') onOpen(next.id); else toast(`${next.referenceNumber} saved as a PDF record`); }} />}
      </div>
    </div>,
    document.body,
  );
}
