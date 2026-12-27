/* OCR for stored and scanned PDFs: reads each page and lays invisible, searchable text over the untouched original. */
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import { getPdfInfo, renderPdfPageToCanvas } from './lib/pdfEngine';
import { runAdvancedOcr } from './lib/ocrEngine';

export async function ocrPdf(bytes: Uint8Array, onProgress?: (message: string) => void) {
  const { pageCount, texts } = await getPdfInfo(bytes.slice(0));
  const pdf = await PDFDocument.load(bytes.slice(0));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const known = new Set(font.getCharacterSet());
  const all: string[] = [];
  for (let n = 1; n <= pageCount; n++) {
    // A page that already carries text is left alone, so nothing is doubled.
    if ((texts[n - 1] ?? '').trim().length > 20) { all.push(texts[n - 1]); continue; }
    onProgress?.(`Reading page ${n} of ${pageCount}…`);
    const canvas = document.createElement('canvas');
    await renderPdfPageToCanvas(bytes.slice(0), n, canvas, 2);
    const r = await runAdvancedOcr(canvas, { pageNumber: n, preprocess: { preset: 'original', rotation: 0, autoCrop: false, upscale: false } });
    all.push(r.cleanedText);
    const page = pdf.getPage(n - 1);
    const { width: W, height: H } = page.getSize();
    const turn = ((page.getRotation().angle % 360) + 360) % 360;
    const scale = (turn % 180 ? H : W) / (r.imageWidth || canvas.width);
    for (const line of r.lines) {
      const text = Array.from(line.text).filter((c) => known.has(c.codePointAt(0)!)).join('').trim();
      if (!text) continue;
      const x = line.bbox.x0 * scale, y = line.bbox.y1 * scale;
      const wide = (line.bbox.x1 - line.bbox.x0) * scale;
      const size = Math.max(2, Math.min((line.bbox.y1 - line.bbox.y0) * scale * 0.85, wide / font.widthOfTextAtSize(text, 1)));
      const at = turn === 90 ? { x: y, y: x } : turn === 180 ? { x: W - x, y } : turn === 270 ? { x: W - y, y: H - x } : { x, y: H - y };
      page.drawText(text, { ...at, size, font, rotate: degrees(turn), opacity: 0 });
    }
  }
  return { bytes: await pdf.save(), text: all.join('\n\n').trim() };
}
