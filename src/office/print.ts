/* Prints the document itself, not the app around it. No pop-up window, so nothing to block. */
import { sanitizeHtml } from './lib/wordInterop';

export function printDocument(html: string, opts: { header?: string; footer?: string } = {}) {
  document.getElementById('office-print')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'office-print';
  sheet.className = 'cortexa-prose';
  const add = (cls: string, text?: string) => { if (!text) return; const el = document.createElement('div'); el.className = cls; el.textContent = text; sheet.appendChild(el); };
  add('office-print-head', opts.header);
  const body = document.createElement('div'); body.innerHTML = sanitizeHtml(html); sheet.appendChild(body);
  add('office-print-foot', opts.footer);
  document.body.appendChild(sheet);
  document.body.classList.add('printing-office');
  const done = () => { document.body.classList.remove('printing-office'); sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
