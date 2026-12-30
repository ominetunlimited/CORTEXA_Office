/* Prints the document itself, not the app around it. No pop-up window, so nothing to block. */
import { sanitizeHtml } from './lib/wordInterop';

export interface PrintPaper { widthMm: number; heightMm: number; margins: { top: number; right: number; bottom: number; left: number }; pageNumbers: boolean }

export function printDocument(html: string, opts: { header?: string; footer?: string; paper?: PrintPaper } = {}) {
  document.getElementById('office-print')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'office-print';
  sheet.className = 'cortexa-prose';
  /* the paper and margins of the document, so the printer breaks pages where the screen does */
  if (opts.paper) {
    const { widthMm, heightMm, margins: m, pageNumbers } = opts.paper;
    const rule = document.createElement('style');
    rule.textContent = `@media print { @page { size: ${widthMm}mm ${heightMm}mm; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; ${pageNumbers ? '@bottom-right { content: "Page " counter(page); font-size: 9px; color: #555; }' : ''} } }`;
    sheet.appendChild(rule);
  }
  /* a table's head and foot are repeated on every printed page: that is what carries the header and footer */
  const layout = document.createElement('table'); layout.className = 'office-print-layout';
  const part = (tag: 'thead' | 'tbody' | 'tfoot', cls: string, content?: string) => {
    if (!content) return;
    const group = layout.appendChild(document.createElement(tag)), cell = group.appendChild(document.createElement('tr')).appendChild(document.createElement('td'));
    cell.className = cls; cell.innerHTML = sanitizeHtml(content);
  };
  part('thead', 'office-print-head', opts.header);
  part('tbody', 'office-print-body', html);
  part('tfoot', 'office-print-foot', opts.footer);
  sheet.appendChild(layout);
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
