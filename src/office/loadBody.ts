/* Turns a stored record into what an editor (or the preview) can draw. */
import * as docsvc from '../lib/docs-service';
import type { DocumentRecord } from '../lib/types';
import { DEFAULT_WORD_PAGE_SETUP } from './data/templates';
import { importWordFile } from './lib/wordInterop';
import { importWorkbookFile } from './lib/sheetInterop';
import { isNative, type EditorKind } from './format';

export const toBase64 = (bytes: Uint8Array) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
export const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
export const wordBody = (html: string, pageSetup = DEFAULT_WORD_PAGE_SETUP) => JSON.stringify({ html, pageSetup, trackedChanges: [] });

/** Turns whatever the record holds into the editor's body: our own format, or an imported office file. */
export async function loadBody(d: DocumentRecord, kind: EditorKind): Promise<{ body: string; warnings: string[]; original?: ArrayBuffer }> {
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
