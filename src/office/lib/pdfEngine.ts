import { degrees, PDFDocument, rgb, StandardFonts, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PdfAnnotation, PdfRedactionRect } from '../types/office';
import {
  hexToRgb01,
  PaperSizeId,
  resolveFontOption,
  resolvePaperDimensions,
} from '../data/officeStandards';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface PdfSearchHit {
  page: number;
  snippet: string;
}

export interface PdfFormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'unknown';
  value: string;
}

export async function createStarterPdfBytes(
  title: string,
  bodyLines: string[],
  pageOpts?: { paperSize?: PaperSizeId; orientation?: 'portrait' | 'landscape'; fontFamily?: string },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('CORTEXA Office · CORTEXA PDF');
  const fontSpec = resolveFontOption(pageOpts?.fontFamily);
  const regName =
    fontSpec.pdfFamily === 'TimesRoman'
      ? StandardFonts.TimesRoman
      : fontSpec.pdfFamily === 'Courier'
        ? StandardFonts.Courier
        : StandardFonts.Helvetica;
  const boldName =
    fontSpec.pdfFamily === 'TimesRoman'
      ? StandardFonts.TimesRomanBold
      : fontSpec.pdfFamily === 'Courier'
        ? StandardFonts.CourierBold
        : StandardFonts.HelveticaBold;
  const font = await doc.embedFont(regName);
  const bold = await doc.embedFont(boldName);

  const dim = resolvePaperDimensions(pageOpts?.paperSize || 'A4', pageOpts?.orientation || 'portrait');
  const page = doc.addPage([dim.ptW, dim.ptH]);
  const { width, height } = page.getSize();
  page.drawText('CORTEXA OFFICE · INSTITUTIONAL RECORD', { x: 54, y: height - 56, size: 9, font: bold, color: rgb(0.04, 0.55, 0.82) });
  page.drawText(title.replace(/[^\x20-\x7E]/g, ' '), { x: 54, y: height - 86, size: 19, font: bold, color: rgb(0.09, 0.06, 0.26) });
  page.drawLine({ start: { x: 54, y: height - 100 }, end: { x: width - 54, y: height - 100 }, thickness: 1, color: rgb(0.84, 0.86, 0.9) });

  let y = height - 130;
  for (const line of bodyLines) {
    if (y < 54) break;
    page.drawText(line.replace(/[^\x20-\x7E]/g, ' '), { x: 54, y, size: 11, font, color: rgb(0.16, 0.16, 0.22) });
    y -= 20;
  }

  return doc.save();
}

/** Parse once and keep the document, for screens that draw pages as they are scrolled to. */
export const openPdf = (bytes: Uint8Array) => pdfjsLib.getDocument({ data: bytes.slice() }).promise;
export type PdfDoc = Awaited<ReturnType<typeof openPdf>>;

export async function getPdfInfo(bytes: Uint8Array): Promise<{ pageCount: number; texts: string[] }> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;
  const texts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const pageText = tc.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    texts.push(pageText);
  }
  return { pageCount: pdf.numPages, texts };
}

export async function renderPdfPageToCanvas(
  bytes: Uint8Array,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.25,
  rotationOffset = 0,
): Promise<{ width: number; height: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;
  const safePage = Math.max(1, Math.min(pageNumber, pdf.numPages));
  const page = await pdf.getPage(safePage);
  const viewport = page.getViewport({ scale, rotation: (page.rotate + rotationOffset) % 360 });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return { width: viewport.width, height: viewport.height };
}

export function searchPdfTexts(texts: string[], query: string): PdfSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: PdfSearchHit[] = [];
  texts.forEach((txt, idx) => {
    const lower = txt.toLowerCase();
    const pos = lower.indexOf(q);
    if (pos >= 0) {
      const start = Math.max(0, pos - 32);
      const end = Math.min(txt.length, pos + q.length + 52);
      hits.push({ page: idx + 1, snippet: txt.slice(start, end) });
    }
  });
  return hits;
}

export async function mergePdfs(filesBytes: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const b of filesBytes) {
    const src = await PDFDocument.load(b);
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
  }
  return merged.save();
}

export async function extractPdfPages(bytes: Uint8Array, pageNumbers1Based: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const validIndices = pageNumbers1Based.map((n) => n - 1).filter((i) => i >= 0 && i < src.getPageCount());
  if (!validIndices.length) throw new Error('No valid pages selected.');
  const copied = await out.copyPages(src, validIndices);
  copied.forEach((p) => out.addPage(p));
  return out.save();
}

export async function deletePdfPage(bytes: Uint8Array, pageNumber1Based: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  if (doc.getPageCount() <= 1) throw new Error('Cannot delete the only remaining page.');
  doc.removePage(pageNumber1Based - 1);
  return doc.save();
}

export async function rotatePdfPage(bytes: Uint8Array, pageNumber1Based: number, deg = 90): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(pageNumber1Based - 1);
  page.setRotation(degrees((page.getRotation().angle + deg) % 360));
  return doc.save();
}

export async function reorderPdfPage(bytes: Uint8Array, from1Based: number, to1Based: number): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const count = src.getPageCount();
  const order = Array.from({ length: count }, (_, i) => i);
  const [moved] = order.splice(from1Based - 1, 1);
  order.splice(Math.max(0, Math.min(count - 1, to1Based - 1)), 0, moved);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, order);
  copied.forEach((p) => out.addPage(p));
  return out.save();
}

export async function applyPdfWatermark(bytes: Uint8Array, text: string, colorHex?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const c = hexToRgb01(colorHex, [0.55, 0.58, 0.65]);
  doc.getPages().forEach((page) => {
    const { width, height } = page.getSize();
    page.drawText(text.toUpperCase().replace(/[^\x20-\x7E]/g, ' ').slice(0, 28), {
      x: width * 0.16,
      y: height * 0.45,
      size: 46,
      font: bold,
      color: rgb(c[0], c[1], c[2]),
      opacity: 0.28,
      rotate: degrees(32),
    });
  });
  return doc.save();
}

export async function burnAnnotationsIntoPdf(bytes: Uint8Array, annotations: PdfAnnotation[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const fonts = {
    Helvetica: await doc.embedFont(StandardFonts.Helvetica),
    HelveticaBold: await doc.embedFont(StandardFonts.HelveticaBold),
    TimesRoman: await doc.embedFont(StandardFonts.TimesRoman),
    TimesRomanBold: await doc.embedFont(StandardFonts.TimesRomanBold),
    Courier: await doc.embedFont(StandardFonts.Courier),
    CourierBold: await doc.embedFont(StandardFonts.CourierBold),
  };
  const pages = doc.getPages();

  annotations.forEach((a) => {
    const page = pages[a.page - 1];
    if (!page) return;
    const { width, height } = page.getSize();
    const x = a.x * width;
    const y = height - a.y * height;
    const fSpec = resolveFontOption(a.fontFamily);
    const regFont = fonts[fSpec.pdfFamily];
    const boldFont = fonts[`${fSpec.pdfFamily}Bold` as keyof typeof fonts];

    if (a.type === 'highlight') {
      const hc = hexToRgb01(a.bgColor || a.color, [0.99, 0.92, 0.42]);
      page.drawRectangle({
        x,
        y: y - (a.height ?? 0.04) * height,
        width: (a.width ?? 0.25) * width,
        height: (a.height ?? 0.04) * height,
        color: rgb(hc[0], hc[1], hc[2]),
        opacity: 0.35,
      });
    } else if (a.type === 'stamp') {
      const borderRgb = hexToRgb01(a.textColor || a.color, [0.04, 0.55, 0.82]);
      const fillRgb = hexToRgb01(a.bgColor, [0.94, 0.98, 1]);
      page.drawRectangle({
        x,
        y: y - 34,
        width: 185,
        height: 36,
        borderColor: rgb(borderRgb[0], borderRgb[1], borderRgb[2]),
        borderWidth: 1.5,
        color: rgb(fillRgb[0], fillRgb[1], fillRgb[2]),
        opacity: 0.92,
      });
      page.drawText('VISUAL APPROVAL STAMP', { x: x + 8, y: y - 13, size: 7, font: boldFont, color: rgb(borderRgb[0], borderRgb[1], borderRgb[2]) });
      page.drawText(a.text.replace(/[^\x20-\x7E]/g, ' ').slice(0, 28), { x: x + 8, y: y - 26, size: Math.max(7, Math.min(12, a.fontSize || 9)), font: boldFont, color: rgb(borderRgb[0], borderRgb[1], borderRgb[2]) });
    } else {
      const tc = hexToRgb01(a.textColor || a.color, [0.09, 0.06, 0.26]);
      if (a.bgColor) {
        const bg = hexToRgb01(a.bgColor, [1, 0.98, 0.8]);
        page.drawRectangle({
          x: x - 3,
          y: y - (a.fontSize || 10) - 4,
          width: Math.min(240, Math.max(60, a.text.length * 5.6 + 8)),
          height: (a.fontSize || 10) + 8,
          color: rgb(bg[0], bg[1], bg[2]),
          opacity: 0.85,
        });
      }
      page.drawText(a.text.replace(/[^\x20-\x7E]/g, ' ').slice(0, 64), {
        x,
        y: y - (a.fontSize || 10),
        size: Math.max(7, Math.min(28, a.fontSize || 10)),
        font: regFont,
        color: rgb(tc[0], tc[1], tc[2]),
      });
    }
  });

  return doc.save();
}

/**
 * TRUE destructive redaction:
 * Rasterizes every affected page to a bitmap canvas, burns opaque black pixels over
 * redacted coordinates, discards original vector/text streams completely, and constructs
 * a brand-new flattened PDF so protected content CANNOT be copied or extracted from bytes.
 */
export async function applyDestructiveRedaction(
  bytes: Uint8Array,
  rects: PdfRedactionRect[],
): Promise<{ redactedBytes: Uint8Array; verifiedRemoved: boolean; remainingChars: number }> {
  if (!rects.length) throw new Error('Draw at least one redaction box before applying.');

  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const srcPdfJs = await loadingTask.promise;
  const srcPdfLib = await PDFDocument.load(bytes);
  const outPdf = await PDFDocument.create();
  outPdf.setCreator('CORTEXA Office · True Flattened Redaction');

  const pagesWithRedaction = new Set(rects.map((r) => r.page));

  for (let pNum = 1; pNum <= srcPdfJs.numPages; pNum++) {
    if (!pagesWithRedaction.has(pNum)) {
      const [copied] = await outPdf.copyPages(srcPdfLib, [pNum - 1]);
      outPdf.addPage(copied);
      continue;
    }

    const pageJs = await srcPdfJs.getPage(pNum);
    const viewport = pageJs.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable for rasterized redaction.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pageJs.render({ canvas, canvasContext: ctx, viewport }).promise;

    // Burn solid opaque black over redacted regions at pixel level
    ctx.fillStyle = '#000000';
    rects
      .filter((r) => r.page === pNum)
      .forEach((r) => {
        ctx.fillRect(
          r.x * canvas.width,
          r.y * canvas.height,
          r.width * canvas.width,
          r.height * canvas.height,
        );
      });

    const dataUrl = canvas.toDataURL('image/png');
    // Decoded here: the security policy refuses fetch() of data: addresses, which broke redaction on the live site.
    const imgBytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    const pngImg = await outPdf.embedPng(imgBytes);
    const srcPage = srcPdfLib.getPage(pNum - 1);
    const { width, height } = srcPage.getSize();
    const newPage = outPdf.addPage([width, height]);
    newPage.drawImage(pngImg, { x: 0, y: 0, width, height });
  }

  const redactedBytes = await outPdf.save();

  // Verify using pdfjs that zero text remains on redacted pages
  const verifyInfo = await getPdfInfo(redactedBytes);
  const remainingChars = Array.from(pagesWithRedaction).reduce((acc, p) => acc + (verifyInfo.texts[p - 1]?.length || 0), 0);

  return { redactedBytes, verifiedRemoved: remainingChars === 0, remainingChars };
}

// Tested with instanceof: class names are shortened in the live build, so matching on names silently did nothing.
export async function inspectPdfFormFields(bytes: Uint8Array): Promise<PdfFormFieldInfo[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getForm().getFields().map((field) => {
    const name = field.getName();
    const of = <T,>(read: () => T, otherwise: T) => { try { return read(); } catch { return otherwise; } };
    if (field instanceof PDFTextField) return { name, type: 'text' as const, value: of(() => field.getText() ?? '', '') };
    if (field instanceof PDFCheckBox) return { name, type: 'checkbox' as const, value: of(() => (field.isChecked() ? 'true' : 'false'), 'false') };
    if (field instanceof PDFDropdown || field instanceof PDFOptionList) return { name, type: 'text' as const, value: of(() => field.getSelected().join(', '), '') };
    if (field instanceof PDFRadioGroup) return { name, type: 'text' as const, value: of(() => field.getSelected() ?? '', '') };
    return { name, type: 'unknown' as const, value: '' };
  });
}

export async function fillPdfFormFields(bytes: Uint8Array, values: Record<string, string>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  for (const [name, val] of Object.entries(values)) {
    try {
      const f = form.getField(name);
      if (f instanceof PDFTextField) f.setText(val);
      else if (f instanceof PDFCheckBox) { if (val === 'true') f.check(); else f.uncheck(); }
      else if (val && (f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup)) f.select(val);
    } catch {
      // a value that is not one of the field's choices is left as it was
    }
  }
  return doc.save();
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
