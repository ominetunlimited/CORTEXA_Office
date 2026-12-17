/* CORTEXA Scan: minimal PDF writer. One JPEG per page, placed on a sheet of the chosen size.
   No dependency, so it works offline and inside a worker. The sheet size is kept exactly in the MediaBox. */
import { mmToPt } from './sizes.ts';
import type { Placement, Sheet } from './sizes.ts';

export interface PdfPage { jpeg: Uint8Array; pxW: number; pxH: number; sheet: Sheet; place: Placement }
export interface PdfMeta { title?: string; producer?: string }

const enc = new TextEncoder();
const num = (n: number) => (Math.round(n * 1000) / 1000).toString();
const esc = (s: string) => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?');

export function buildPdf(pages: PdfPage[], meta: PdfMeta = {}): Uint8Array {
  if (!pages.length) throw new Error('There are no pages to export.');
  const chunks: Uint8Array[] = []; const offsets: number[] = []; let len = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); len += u.length; };
  const begin = (id: number) => { offsets[id] = len; push(`${id} 0 obj\n`); };
  // Object numbering: 1 catalog, 2 pages, 3 info, then three objects per page (page, content, image).
  const kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  begin(1); push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2); push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);
  begin(3); push(`<< /Title (${esc(meta.title ?? 'Scan')}) /Producer (${esc(meta.producer ?? 'CORTEXA Scan')}) >>\nendobj\n`);
  pages.forEach((p, i) => {
    const pid = 4 + i * 3, cid = pid + 1, iid = pid + 2;
    const W = mmToPt(p.sheet.wmm), H = mmToPt(p.sheet.hmm);
    const x = mmToPt(p.place.x), w = mmToPt(p.place.w), h = mmToPt(p.place.h);
    const y = H - mmToPt(p.place.y) - h; // PDF origin is bottom left
    begin(pid); push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /XObject << /Im0 ${iid} 0 R >> >> /Contents ${cid} 0 R >>\nendobj\n`);
    const content = `q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /Im0 Do Q`;
    begin(cid); push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    begin(iid); push(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg); push('\nendstream\nendobj\n');
  });
  const count = 4 + pages.length * 3; const xref = len;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x); push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
