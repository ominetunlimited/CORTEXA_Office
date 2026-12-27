/* Prints the document itself, not the app around it. No pop-up window, so nothing to block. */
import { sanitizeHtml } from './lib/wordInterop';

export function printDocument(html: string, opts: { header?: string; footer?: string } = {}) {
  document.getElementById('office-print')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'office-print';
  sheet.className = 'cortexa-prose';
  const add = (cls: string, text?: string) => { if (!text) return; const el = document.createElement('div'); el.className = cls; el.innerHTML = sanitizeHtml(text); sheet.appendChild(el); };
  add('office-print-head', opts.header);
  const body = document.createElement('div'); body.innerHTML = sanitizeHtml(html); sheet.appendChild(body);
  add('office-print-foot', opts.footer);
  startPrint(sheet);
}

function startPrint(sheet: HTMLElement) {
  document.body.appendChild(sheet);
  document.body.classList.add('printing-office');
  const done = () => { document.body.classList.remove('printing-office'); sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

/** Prints a real PDF page by page, so what comes out matches the file. */
export async function printPdfBytes(bytes: Uint8Array) {
  const { getPdfInfo, renderPdfPageToCanvas } = await import('./lib/pdfEngine');
  const { pageCount } = await getPdfInfo(bytes);
  const pages: string[] = [];
  for (let n = 1; n <= pageCount; n++) {
    const canvas = document.createElement('canvas');
    await renderPdfPageToCanvas(bytes, n, canvas, 2);
    pages.push(canvas.toDataURL('image/png'));
  }
  document.getElementById('office-print')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'office-print';
  await Promise.all(pages.map((src) => { const img = new Image(); img.src = src; img.className = 'office-print-page'; sheet.appendChild(img); return img.decode(); }));
  startPrint(sheet);
}
