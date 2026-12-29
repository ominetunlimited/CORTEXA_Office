/* "Open" wherever a module shows a document. It opens for reading; the editor applies the usual permissions to Edit. */
import { lazy, Suspense, useState } from 'react';
import { canSee, useStore } from '../lib/store';
import { EDITOR_NAME, editorFor } from '../office/format';

const OfficeEditor = lazy(() => import('../office/OfficeEditor'));

export function OpenInEditor({ docId, className = 'btn-ghost btn-sm' }: { docId: string; className?: string }) {
  const { db, me, backend } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const d = db.documents.find((x) => x.id === docId);
  const kind = d && canSee(me, d.security) ? editorFor(d.mime, d.fileName) : null;
  // Offered only when there is something to show.
  if (!d || !kind || !((backend ? d.storageKey : d.editorContent) || kind === 'word')) return null;
  return <>
    <button type="button" className={`${className} shrink-0 whitespace-nowrap`} onClick={(e) => { e.stopPropagation(); setOpen(d.id); }}>Open in {EDITOR_NAME[kind]}</button>
    {open && <Suspense fallback={null}><OfficeEditor docId={open} onClose={() => setOpen(null)} onOpen={setOpen} /></Suspense>}
  </>;
}
