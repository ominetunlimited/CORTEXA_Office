/* A record made here leaves as an ordinary Word or Excel file that other programs open. */
import * as docsvc from '../lib/docs-service';
import type { DocumentRecord } from '../lib/types';
import { SHEET_MIME, WORD_MIME } from './format';
import { triggerDownload } from './lib/wordInterop';

export async function downloadAsOffice(d: DocumentRecord) {
  let body = d.editorContent;
  if (!body) {
    const version = (d as Partial<docsvc.ServerDoc>).currentVersionId;
    const link = version ? await docsvc.downloadUrl(version) : null;
    if (!link?.ok || !link.data) throw new Error(link?.error ?? 'The file is not available.');
    body = await (await fetch(link.data.url)).text();
  }
  const data = JSON.parse(body), name = d.title.replace(/[/\\]+/g, '-');
  if (d.mime === WORD_MIME) {
    const { buildDocx } = await import('./lib/docxExport');
    const { DEFAULT_WORD_PAGE_SETUP } = await import('./data/templates');
    triggerDownload(await buildDocx(name, data.html, { ...DEFAULT_WORD_PAGE_SETUP, ...data.pageSetup }), `${name}.docx`);
  } else if (d.mime === SHEET_MIME) {
    const { exportXlsx } = await import('./lib/xlsxStyled');
    triggerDownload(await exportXlsx(data), `${name}.xlsx`);
  }
}
