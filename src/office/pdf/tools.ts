/* Page assembly, protection, compression, clean-up, certificate signing and conversion. All on the device. */
import * as pdfjs from 'pdfjs-dist';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import qpdfWasm from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';
import { renderPdfPageToCanvas } from '../lib/pdfEngine';
import { ocrLines, textLines, type Line } from '../PdfTextEditor';

/** `order` lists old page numbers in their new order; 0 is a blank page. Extra turns are in degrees. */
export async function arrange(bytes: Uint8Array, order: number[], turn: Record<number, number> = {}) {
  const source = await PDFDocument.load(bytes.slice()), out = await PDFDocument.create();
  const copies = await out.copyPages(source, order.filter((n) => n > 0).map((n) => n - 1));
  let c = 0;
  order.forEach((n, i) => {
    const page = n > 0 ? out.addPage(copies[c++]) : out.addPage([595.28, 841.89]);
    if (turn[i]) page.setRotation(degrees((page.getRotation().angle + turn[i]) % 360));
  });
  return out.save();
}

export async function appendFiles(bytes: Uint8Array, files: File[]) {
  const out = await PDFDocument.load(bytes.slice());
  for (const file of files) {
    if (/\.pdf$/i.test(file.name)) {
      const other = await PDFDocument.load(await file.arrayBuffer());
      (await out.copyPages(other, other.getPageIndices())).forEach((p) => out.addPage(p));
      continue;
    }
    // Any photo the browser can read becomes an A4 page.
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = await out.embedJpg(canvas.toDataURL('image/jpeg', 0.9));
    const wide = image.width > image.height, W = wide ? 841.89 : 595.28, H = wide ? 595.28 : 841.89;
    const s = Math.min(W / image.width, H / image.height);
    out.addPage([W, H]).drawImage(image, { x: (W - image.width * s) / 2, y: (H - image.height * s) / 2, width: image.width * s, height: image.height * s });
  }
  return out.save();
}

/** Keeps the pages and drops titles, authors, scripts and attachments. */
export async function removeHidden(bytes: Uint8Array) {
  const source = await PDFDocument.load(bytes.slice()), out = await PDFDocument.create({ updateMetadata: false });
  (await out.copyPages(source, source.getPageIndices())).forEach((p) => out.addPage(p));
  return out.save();
}

async function qpdf(bytes: Uint8Array, args: string[]) {
  const { default: create } = await import('@neslinesli93/qpdf-wasm');
  type Qpdf = { FS: { writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array }; callMain(args: string[]): number };
  const q = (await create({ locateFile: () => qpdfWasm, noInitialRun: true } as Parameters<typeof create>[0])) as unknown as Qpdf;
  q.FS.writeFile('/in.pdf', bytes);
  q.callMain([...args, '/in.pdf', '/out.pdf']);
  return new Uint8Array(q.FS.readFile('/out.pdf'));
}

export const protect = (bytes: Uint8Array, password: string, allow: { print: boolean; copy: boolean; change: boolean }) =>
  qpdf(bytes, ['--encrypt', password, `${crypto.randomUUID()}`, '256', `--print=${allow.print ? 'full' : 'none'}`, `--extract=${allow.copy ? 'y' : 'n'}`, `--modify=${allow.change ? 'all' : 'none'}`, '--']);

export async function compress(bytes: Uint8Array, strong: boolean, onProgress?: (m: string) => void) {
  if (!strong) return qpdf(bytes, ['--object-streams=generate', '--recompress-flate', '--compression-level=9']);
  // Strong: each page becomes a lighter picture with its words kept searchable.
  const out = await PDFDocument.create(), font = await out.embedFont(StandardFonts.Helvetica), known = new Set(font.getCharacterSet());
  const count = (await PDFDocument.load(bytes.slice())).getPageCount();
  for (let n = 1; n <= count; n++) {
    onProgress?.(`Compressing page ${n} of ${count}…`);
    const canvas = document.createElement('canvas');
    await renderPdfPageToCanvas(bytes.slice(), n, canvas, 1.5);
    const W = canvas.width / 1.5, H = canvas.height / 1.5, page = out.addPage([W, H]);
    page.drawImage(await out.embedJpg(canvas.toDataURL('image/jpeg', 0.6)), { x: 0, y: 0, width: W, height: H });
    for (const l of await textLines(bytes, n)) {
      const text = Array.from(l.text).filter((c) => known.has(c.codePointAt(0)!)).join('');
      if (text.trim()) page.drawText(text, { x: l.x / 2.5, y: H - (l.y + l.h * 0.78) / 2.5, size: Math.max(2, (l.h / 2.5) * 0.8), font, opacity: 0 });
    }
  }
  return out.save();
}

/** Certificate (PKCS#12) signature. The certificate and password are used here and never stored. */
export async function signWithCertificate(bytes: Uint8Array, certificate: ArrayBuffer, passphrase: string, who: { name: string; reason: string; location: string }) {
  const { Buffer } = await import('buffer');
  (globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;
  const [{ SignPdf }, { P12Signer }, { pdflibAddPlaceholder }] = await Promise.all([import('@signpdf/signpdf'), import('@signpdf/signer-p12'), import('@signpdf/placeholder-pdf-lib')]);
  const pdfDoc = await PDFDocument.load(bytes.slice());
  pdflibAddPlaceholder({ pdfDoc, name: who.name, reason: who.reason, location: who.location, contactInfo: '', signatureLength: 16000 });
  const ready = await pdfDoc.save({ useObjectStreams: false });
  return new Uint8Array(await new SignPdf().sign(Buffer.from(ready), new P12Signer(Buffer.from(certificate), { passphrase })));
}

async function pageLines(bytes: Uint8Array, n: number): Promise<Line[]> {
  const found = await textLines(bytes, n);
  if (found.length >= 3) return found;
  const canvas = document.createElement('canvas');
  await renderPdfPageToCanvas(bytes.slice(), n, canvas, 2.5);
  return ocrLines(canvas, n);
}

/** Lines sharing a height form a row; their left edges form the columns. */
export async function toRows(bytes: Uint8Array, onProgress?: (m: string) => void) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const count = (await task.promise).numPages; await task.destroy();
  const pages: Line[][][] = [];
  for (let n = 1; n <= count; n++) {
    onProgress?.(`Reading page ${n} of ${count}…`);
    const rows: Line[][] = [];
    for (const l of (await pageLines(bytes, n)).sort((a, b) => a.y - b.y)) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row[0].y - l.y) < l.h * 0.6) row.push(l); else rows.push([l]);
    }
    pages.push(rows.map((r) => r.sort((a, b) => a.x - b.x)));
  }
  return pages;
}
