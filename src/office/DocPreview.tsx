/* The document itself, inside the record: its pages, sheet or picture, scrollable and zoomable. */
import { useEffect, useState } from 'react';
import * as docsvc from '../lib/docs-service';
import type { DocumentRecord } from '../lib/types';
import { editorFor, type EditorKind } from './format';
import { fromBase64, loadBody } from './loadBody';
import WordPages from './WordPages';
import SheetPreview from './SheetPreview';
import PdfView from './PdfView';
import DocxView from './DocxView';

type Shown =
  | { as: 'loading' } | { as: 'word'; body: string } | { as: 'sheet'; body: string } | { as: 'pdf'; bytes: Uint8Array }
  | { as: 'docx'; data: ArrayBuffer } | { as: 'image'; url: string } | { as: 'text'; why?: string };

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;

async function load(d: DocumentRecord): Promise<Shown> {
  const versionId = (d as Partial<docsvc.ServerDoc>).currentVersionId;
  const stored = !!(d.editorContent || (versionId && d.storageKey));
  if (IMAGE.test(d.fileName) && versionId && d.storageKey) {
    const link = await docsvc.downloadUrl(versionId);
    if (!link.ok || !link.data) throw new Error(link.error ?? 'The picture could not be opened.');
    const res = await fetch(link.data.url);
    if (!res.ok) throw new Error('The picture could not be downloaded.');
    return { as: 'image', url: URL.createObjectURL(await res.blob()) };
  }
  const kind: EditorKind | null = editorFor(d.mime, d.fileName);
  if (!stored || !kind) return { as: 'text' };
  const r = await loadBody(d, kind);
  if (r.original) return { as: 'docx', data: r.original };
  if (kind === 'pdf') return { as: 'pdf', bytes: fromBase64(JSON.parse(r.body).inlinePdfBase64) };
  return { as: kind, body: r.body };
}

export default function DocPreview({ d }: { d: DocumentRecord }) {
  const [shown, setShown] = useState<Shown>({ as: 'loading' });
  const [pages, setPages] = useState(0);
  const version = (d as Partial<docsvc.ServerDoc>).currentVersionId;
  useEffect(() => {
    let live = true, url = '';
    setShown({ as: 'loading' }); setPages(0);
    load(d).then((s) => { if (s.as === 'image') url = s.url; if (live) setShown(s); else if (url) URL.revokeObjectURL(url); })
      .catch((e) => live && setShown({ as: 'text', why: (e as Error).message }));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [d.id, version, d.editorContent]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = shown.as === 'word' ? (pages ? `${pages} page${pages === 1 ? '' : 's'}` : 'Pages') : shown.as === 'sheet' ? 'Workbook'
    : shown.as === 'pdf' ? 'PDF' : shown.as === 'docx' ? 'Word file' : shown.as === 'image' ? 'Picture' : shown.as === 'text' ? (d.ocr ? 'OCR text' : 'Text of the record') : '';
  return (
    <section aria-label="Preview" className="rounded-lg border border-line overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-line-soft bg-paper/70">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-faint">Preview</span>
        <span className="ref text-ink-faint">{label}</span>
      </div>
      {shown.as === 'text' && shown.why && <p role="alert" className="px-4 py-2 text-[12px] text-clay-700">{shown.why}</p>}
      <div className="h-[60vh] min-h-64">
        {shown.as === 'loading' && <p role="status" className="p-4 text-[13px] text-ink-faint">Loading the preview…</p>}
        {shown.as === 'word' && <WordPages key={shown.body.length} body={shown.body} onPages={setPages} />}
        {shown.as === 'sheet' && <SheetPreview body={shown.body} />}
        {shown.as === 'pdf' && <PdfView bytes={shown.bytes} />}
        {shown.as === 'docx' && <DocxView data={shown.data} />}
        {shown.as === 'image' && <div className="h-full overflow-auto"><img src={shown.url} alt={d.title} className="mx-auto block max-w-full" /></div>}
        {shown.as === 'text' && (d.body
          ? <WordPages body={d.body} />
          : <p className="p-6 text-center text-[13px] text-ink-faint">There is nothing to show for this record. Download the file to read it.</p>)}
      </div>
    </section>
  );
}
