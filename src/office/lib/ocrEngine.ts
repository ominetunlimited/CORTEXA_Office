import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { PaperSizeId } from '../data/officeStandards';
import { resolvePaperDimensions } from '../data/officeStandards';
import type { CellFormatType, Organisation, SheetData, WorkbookPayload } from '../types/office';

export type OcrPreset = 'auto' | 'receipt' | 'clean_bw' | 'photo' | 'original';
export type OcrLanguage = 'eng' | 'fra' | 'spa' | 'por' | 'deu' | 'ara';
export type OcrPsmMode = 'auto' | 'single_block' | 'single_column' | 'sparse_text' | 'receipt';

export interface OcrPreprocessOptions {
  preset: OcrPreset;
  rotation?: number; // 0, 90, 180, 270
  contrast?: number; // -50..100
  brightness?: number; // -50..50
  threshold?: number; // 0 (auto otsu) or 40..230
  autoCrop?: boolean;
  upscale?: boolean;
}

export interface OcrLineBox {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface ParsedLineItem {
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface ParsedFinancialDoc {
  isLikelyFinancial: boolean;
  documentType: 'invoice' | 'receipt' | 'voucher' | 'statement';
  vendor: string;
  referenceNumber: string;
  date: string;
  currencyCode: string;
  currencySymbol: string;
  cellFormat: CellFormatType;
  items: ParsedLineItem[];
  subtotal: number;
  tax: number;
  total: number;
  confidenceNotes: string[];
}

export interface ParsedLetterDoc {
  sender: string;
  referenceNumber: string;
  date: string;
  subject: string;
  bodyParagraphs: string[];
}

export interface AdvancedOcrResult {
  pageNumber: number;
  text: string;
  cleanedText: string;
  confidence: number;
  lines: OcrLineBox[];
  wordCount: number;
  durationMs: number;
  imageWidth: number;
  imageHeight: number;
  language: OcrLanguage;
  tables: string[][][];
  financial: ParsedFinancialDoc;
  letter: ParsedLetterDoc;
}

export const OCR_LANGUAGES: { id: OcrLanguage; label: string }[] = [
  { id: 'eng', label: 'English' }, // other languages need their data file added by scripts/copy-ocr-assets.mjs
];

export const OCR_PRESETS: { id: OcrPreset; label: string; description: string }[] = [
  { id: 'auto', label: 'Auto Document', description: 'Upscale, contrast stretch, sharpen & clean scan' },
  { id: 'receipt', label: 'Receipt / Thermal', description: 'High-contrast Otsu binarization for faded ink' },
  { id: 'clean_bw', label: 'Clean B&W Print', description: 'Crisp black-on-white threshold for office scans' },
  { id: 'photo', label: 'Photo / Color', description: 'Gentle contrast enhance preserving page color' },
  { id: 'original', label: 'Original Unfiltered', description: 'Send raw image directly to OCR engine' },
];

const PSM_NUMERIC: Record<OcrPsmMode, string> = {
  auto: '3',
  single_block: '6',
  single_column: '4',
  sparse_text: '11',
  receipt: '4',
};

const CURRENCY_MATCHERS: { regex: RegExp; code: string; symbol: string; cellFormat: CellFormatType }[] = [
  { regex: /(₦|\bNGN\b)/i, code: 'NGN', symbol: '₦', cellFormat: 'currency_ngn' },
  { regex: /(₵|\bGHS\b)/i, code: 'GHS', symbol: '₵', cellFormat: 'currency_ghs' },
  { regex: /(£|\bGBP\b)/i, code: 'GBP', symbol: '£', cellFormat: 'currency_gbp' },
  { regex: /(€|\bEUR\b)/i, code: 'EUR', symbol: '€', cellFormat: 'currency_eur' },
  { regex: /(\bZAR\b|\bR\s?\d{2,})/i, code: 'ZAR', symbol: 'R', cellFormat: 'currency_zar' },
  { regex: /(\bKES\b|\bKSh\b)/i, code: 'KES', symbol: 'KSh', cellFormat: 'currency_kes' },
  { regex: /(\bXOF\b|\bFCFA\b)/i, code: 'XOF', symbol: 'CFA', cellFormat: 'currency_xof' },
  { regex: /(₹|\bINR\b)/i, code: 'INR', symbol: '₹', cellFormat: 'currency_inr' },
  { regex: /(\bAED\b)/i, code: 'AED', symbol: 'AED', cellFormat: 'currency_aed' },
  { regex: /(\bSAR\b)/i, code: 'SAR', symbol: 'SAR', cellFormat: 'currency_sar' },
  { regex: /(\bCAD\b|C\$)/i, code: 'CAD', symbol: 'C$', cellFormat: 'currency_cad' },
  { regex: /(\bAUD\b|A\$)/i, code: 'AUD', symbol: 'A$', cellFormat: 'currency_aud' },
  { regex: /(¥|\bJPY\b)/i, code: 'JPY', symbol: '¥', cellFormat: 'currency_jpy' },
  { regex: /(\bCHF\b)/i, code: 'CHF', symbol: 'CHF', cellFormat: 'currency_chf' },
  { regex: /(\$|\bUSD\b)/i, code: 'USD', symbol: '$', cellFormat: 'currency_usd' },
];

export function computeOtsuThreshold(grayHistogram: number[], totalPixels: number): number {
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * grayHistogram[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += grayHistogram[t];
    if (wB === 0) continue;
    const wF = totalPixels - wB;
    if (wF === 0) break;
    sumB += t * grayHistogram[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return Math.max(60, Math.min(220, threshold));
}

export async function loadImageToCanvas(source: File | Blob | string | HTMLCanvasElement): Promise<HTMLCanvasElement> {
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    copy.getContext('2d')?.drawImage(source, 0, 0);
    return copy;
  }

  const url = typeof source === 'string' ? source : URL.createObjectURL(source as Blob);
  const shouldRevoke = typeof source !== 'string';
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    return canvas;
  } finally {
    if (shouldRevoke) URL.revokeObjectURL(url);
  }
}

export function preprocessImageCanvas(
  sourceCanvas: HTMLCanvasElement,
  opts: OcrPreprocessOptions,
): HTMLCanvasElement {
  const rotation = (((opts.rotation || 0) % 360) + 360) % 360;
  const swap = rotation === 90 || rotation === 270;

  let baseW = sourceCanvas.width;
  let baseH = sourceCanvas.height;

  // Upscale smaller images so Tesseract gets crisp glyph resolution
  let scale = 1;
  if (opts.upscale !== false && opts.preset !== 'original') {
    const longest = Math.max(baseW, baseH);
    if (longest < 1400 && longest > 0) {
      scale = Math.min(2.2, 1600 / longest);
    } else if (longest > 2400) {
      scale = 2200 / longest;
    }
  }

  const scaledW = Math.max(1, Math.round(baseW * scale));
  const scaledH = Math.max(1, Math.round(baseH * scale));
  const out = document.createElement('canvas');
  out.width = swap ? scaledH : scaledW;
  out.height = swap ? scaledW : scaledH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.save();
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(sourceCanvas, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
  ctx.restore();

  if (opts.preset === 'original') return out;

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const data = imgData.data;
  const totalPixels = out.width * out.height;

  // Photo mode: gentle contrast & brightness boost while preserving color
  if (opts.preset === 'photo') {
    const contrastFactor = 1 + (opts.contrast ?? 18) / 100;
    const brightShift = opts.brightness ?? 6;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.max(0, Math.min(255, (data[i] - 128) * contrastFactor + 128 + brightShift));
      data[i + 1] = Math.max(0, Math.min(255, (data[i + 1] - 128) * contrastFactor + 128 + brightShift));
      data[i + 2] = Math.max(0, Math.min(255, (data[i + 2] - 128) * contrastFactor + 128 + brightShift));
    }
    ctx.putImageData(imgData, 0, 0);
    return opts.autoCrop ? autoCropCanvas(out) : out;
  }

  // Convert to grayscale & build histogram for contrast stretching + Otsu threshold
  const gray = new Uint8ClampedArray(totalPixels);
  const hist = new Array<number>(256).fill(0);
  let meanSum = 0;
  for (let p = 0, i = 0; p < totalPixels; p++, i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = lum;
    hist[lum]++;
    meanSum += lum;
  }

  // Invert dark-background scans (e.g. white text on dark slate)
  const mean = meanSum / Math.max(1, totalPixels);
  if (mean < 95) {
    hist.fill(0);
    for (let p = 0; p < totalPixels; p++) {
      gray[p] = 255 - gray[p];
      hist[gray[p]]++;
    }
  }

  // Percentile contrast stretch (clip bottom 1% and top 1%)
  const lowTarget = Math.floor(totalPixels * 0.01);
  const highTarget = Math.floor(totalPixels * 0.99);
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let t = 0; t < 256; t++) {
    acc += hist[t];
    if (acc >= lowTarget) {
      low = t;
      break;
    }
  }
  acc = 0;
  for (let t = 255; t >= 0; t--) {
    acc += hist[t];
    if (totalPixels - acc <= highTarget) {
      high = t;
      break;
    }
  }
  const span = Math.max(20, high - low);
  const stretchedHist = new Array<number>(256).fill(0);
  const contrastMul = 1 + (opts.contrast ?? (opts.preset === 'receipt' ? 35 : 15)) / 100;
  const brightAdd = opts.brightness ?? (opts.preset === 'receipt' ? 8 : 0);

  for (let p = 0; p < totalPixels; p++) {
    let v = ((gray[p] - low) * 255) / span;
    v = (v - 128) * contrastMul + 128 + brightAdd;
    const clamped = Math.max(0, Math.min(255, Math.round(v)));
    gray[p] = clamped;
    stretchedHist[clamped]++;
  }

  // Mild 3x3 unsharp pass for crisper character edges
  const sharp = new Uint8ClampedArray(gray);
  const w = out.width;
  const h = out.height;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const val =
        gray[idx] * 5 -
        gray[idx - 1] -
        gray[idx + 1] -
        gray[idx - w] -
        gray[idx + w];
      sharp[idx] = Math.max(0, Math.min(255, val));
    }
  }

  const shouldBinarize = opts.preset === 'receipt' || opts.preset === 'clean_bw';
  const thresh = shouldBinarize
    ? opts.threshold && opts.threshold > 0
      ? opts.threshold
      : computeOtsuThreshold(stretchedHist, totalPixels)
    : 0;

  for (let p = 0, i = 0; p < totalPixels; p++, i += 4) {
    let v = sharp[p];
    if (shouldBinarize) {
      v = v >= thresh ? 255 : 0;
    }
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return opts.autoCrop ? autoCropCanvas(out) : out;
}

export function autoCropCanvas(canvas: HTMLCanvasElement, paddingPx = 18): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
      if (lum < 232) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }
  if (!found || maxX - minX < 40 || maxY - minY < 40) return canvas;
  const sx = Math.max(0, minX - paddingPx);
  const sy = Math.max(0, minY - paddingPx);
  const sw = Math.min(width - sx, maxX - minX + paddingPx * 2);
  const sh = Math.min(height - sy, maxY - minY + paddingPx * 2);
  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  cropped.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropped;
}

export function cleanOcrText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/-\n([a-z])/g, '$1') // stitch hyphenated line breaks
    .replace(/[|~`]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractTablesFromOcrLines(text: string): string[][][] {
  const lines = text.split(/\r?\n/);
  const tables: string[][][] = [];
  let current: string[][] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current.length >= 2) tables.push(current);
      current = [];
      continue;
    }
    const cols = trimmed
      .split(/\t+|\s{2,}|\s*\|\s*/)
      .map((c) => c.trim())
      .filter(Boolean);

    if (cols.length >= 2) {
      current.push(cols);
    } else {
      if (current.length >= 2) tables.push(current);
      current = [];
    }
  }
  if (current.length >= 2) tables.push(current);

  // Normalize column count inside each table
  return tables.map((tbl) => {
    const maxCols = Math.max(...tbl.map((r) => r.length));
    return tbl.map((r) => [...r, ...Array<string>(maxCols - r.length).fill('')]);
  });
}

function parseNumberToken(raw: string): number {
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseFinancialDocumentFromText(text: string): ParsedFinancialDoc {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lower = text.toLowerCase();
  const isReceipt = /\b(receipt|pos|cashier|thank you for shopping|till)\b/.test(lower);
  const isVoucher = /\b(voucher|requisition|imprest|payment advice)\b/.test(lower);
  const isStatement = /\b(statement of account|opening balance|closing balance)\b/.test(lower);
  const isInvoice = /\b(invoice|bill to|tax invoice|vat|subtotal|total due|amount due)\b/.test(lower);
  const isLikelyFinancial = isInvoice || isReceipt || isVoucher || isStatement || /\btotal\b/i.test(text);

  const documentType = isReceipt ? 'receipt' : isVoucher ? 'voucher' : isStatement ? 'statement' : 'invoice';

  // Detect currency
  let currencyCode = 'USD';
  let currencySymbol = '$';
  let cellFormat: CellFormatType = 'currency_usd';
  for (const m of CURRENCY_MATCHERS) {
    if (m.regex.test(text)) {
      currencyCode = m.code;
      currencySymbol = m.symbol;
      cellFormat = m.cellFormat;
      break;
    }
  }

  // Vendor: first strong header line that isn't a generic doc title
  const vendor =
    lines.find(
      (l) =>
        l.length >= 3 &&
        !/^(tax\s*)?(invoice|receipt|statement|voucher|page\s+\d|date\b|ref\b)/i.test(l) &&
        !/^\d+[/-]\d+/.test(l),
    ) || 'Unidentified Vendor';

  // Reference / Invoice # (same line, must contain at least one digit)
  const refMatch = text.match(/(?:invoice|receipt|ref(?:erence)?|voucher)[ \t]*(?:no\.?|num\.?|number|#|:)[ \t]*[:#-]?[ \t]*((?=[A-Z0-9/_-]*\d)[A-Z0-9][A-Z0-9/_-]{2,24})/i);
  const referenceNumber = refMatch ? refMatch[1].trim() : '';

  // Date
  const dateMatch = text.match(
    /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i,
  );
  const date = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);

  // Extract subtotal / tax / total
  let subtotal = 0;
  let tax = 0;
  let total = 0;
  const items: ParsedLineItem[] = [];

  for (const line of lines) {
    const subM = line.match(/\bsub\s*-?\s*total\b[^0-9]*([0-9][0-9,.\s]*)/i);
    if (subM) {
      subtotal = parseNumberToken(subM[1]);
      continue;
    }
    const taxM = line.match(/\b(vat|tax|gst|sales\s+tax)\b[^0-9]*([0-9][0-9,.\s]*)/i);
    if (taxM) {
      const candidate = parseNumberToken(taxM[2]);
      if (candidate > 0) tax = candidate;
      continue;
    }
    const totM = line.match(/\b(grand\s*total|total\s*due|amount\s*due|total)\b[^0-9]*([0-9][0-9,.\s]*)/i);
    if (totM) {
      const candidate = parseNumberToken(totM[2]);
      if (candidate > 0) total = candidate;
      continue;
    }

    // Line item pattern: "Item description   2   150.00   300.00"
    const fullRow = line.match(/^(.{3,60}?)\s{1,}(\d{1,4})\s+[x@*]?[^\d-]{0,4}([\d,]+\.\d{2})\s+[^\d-]{0,4}([\d,]+\.\d{2})$/);
    if (fullRow) {
      items.push({
        description: fullRow[1].trim(),
        qty: parseInt(fullRow[2], 10) || 1,
        unitPrice: parseNumberToken(fullRow[3]),
        amount: parseNumberToken(fullRow[4]),
      });
      continue;
    }

    // Simpler line item pattern: "Item description   1,250.00"
    const simpleRow = line.match(/^([A-Za-z][A-Za-z0-9 &()/'.,-]{2,60}?)\s+[^\d-]{0,5}([\d,]+\.\d{2})$/);
    if (simpleRow && !/\b(balance|discount|change|cash|paid|tendered|tel|phone|zip)\b/i.test(simpleRow[1])) {
      const amt = parseNumberToken(simpleRow[2]);
      if (amt > 0) {
        items.push({
          description: simpleRow[1].trim(),
          qty: 1,
          unitPrice: amt,
          amount: amt,
        });
      }
    }
  }

  const computedSubtotal = items.reduce((s, it) => s + it.amount, 0);
  if (!subtotal && computedSubtotal > 0) subtotal = Number(computedSubtotal.toFixed(2));
  if (!total && (subtotal > 0 || tax > 0)) total = Number((subtotal + tax).toFixed(2));

  const confidenceNotes: string[] = [];
  if (items.length === 0) confidenceNotes.push('No structured line items detected; verify raw OCR text.');
  if (computedSubtotal > 0 && subtotal > 0 && Math.abs(computedSubtotal - subtotal) > 0.05) {
    confidenceNotes.push(`Line items sum (${computedSubtotal.toFixed(2)}) differs from subtotal (${subtotal.toFixed(2)}).`);
  }
  if (!referenceNumber) confidenceNotes.push('Invoice/receipt number not found.');

  return {
    isLikelyFinancial,
    documentType,
    vendor,
    referenceNumber,
    date,
    currencyCode,
    currencySymbol,
    cellFormat,
    items,
    subtotal,
    tax,
    total,
    confidenceNotes,
  };
}

export function parseLetterFromText(text: string): ParsedLetterDoc {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const refM = text.match(/(?:our\s*ref|ref(?:erence)?)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/_-]{2,30})/i);
  const dateM = text.match(
    /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i,
  );
  const subjectM = text.match(/^(?:re|subject|subj)\s*[:.-]\s*(.+)$/im);

  const sender =
    lines.find((l) => l.length >= 3 && !/^(date|ref|our ref|to|dear|subject|re:)/i.test(l)) ||
    'External Correspondent';

  const bodyParagraphs = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').trim())
    .filter((p) => p.length > 0);

  return {
    sender: sender.slice(0, 120),
    referenceNumber: refM ? refM[1].trim() : '',
    date: dateM ? dateM[1] : new Date().toISOString().slice(0, 10),
    subject: subjectM ? subjectM[1].trim().slice(0, 160) : (lines[0] || 'Scanned Incoming Correspondence').slice(0, 120),
    bodyParagraphs,
  };
}

export async function runAdvancedOcr(
  source: File | Blob | string | HTMLCanvasElement,
  options: {
    language?: OcrLanguage;
    psm?: OcrPsmMode;
    preprocess?: OcrPreprocessOptions;
    pageNumber?: number;
    onProgress?: (pct: number, status: string) => void;
  } = {},
): Promise<AdvancedOcrResult> {
  const started = Date.now();
  const language: OcrLanguage = options.language || 'eng';
  const psm: OcrPsmMode = options.psm || 'auto';

  options.onProgress?.(5, 'Preprocessing image…');
  const rawCanvas = await loadImageToCanvas(source);
  const processed = preprocessImageCanvas(
    rawCanvas,
    options.preprocess || { preset: 'auto', rotation: 0, autoCrop: false, upscale: true },
  );

  options.onProgress?.(18, `Loading OCR engine (${language.toUpperCase()})…`);
  const { createWorker, PSM } = await import('tesseract.js');
  const base = `${location.origin}${import.meta.env.BASE_URL}ocr`;
  const worker = await createWorker(language, 1, {
    workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, workerBlobURL: false, // all served by us
    logger: (m) => {
      if (m.status === 'recognizing text') {
        options.onProgress?.(Math.min(98, 25 + Math.round(m.progress * 73)), `Recognizing text (${Math.round(m.progress * 100)}%)…`);
      } else if (m.status === 'loading language traineddata') {
        options.onProgress?.(20, `Loading ${language.toUpperCase()} language data…`);
      }
    },
  });

  try {
    const psmCode = PSM_NUMERIC[psm];
    const psmEnum = (PSM as unknown as Record<string, string>)[psmCode] ?? psmCode;
    await worker.setParameters({
      tessedit_pageseg_mode: psmEnum as unknown as typeof PSM.AUTO,
      preserve_interword_spaces: '1',
    });

    const response = await worker.recognize(processed, {}, { text: true, blocks: true });
    const rawText = (response.data.text || '').trim();
    const cleanedText = cleanOcrText(rawText);
    const lines: OcrLineBox[] = [];

    const blocks = (response.data as unknown as {
      blocks?: Array<{
        paragraphs?: Array<{
          lines?: Array<{ text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }>;
        }>;
      }>;
    }).blocks;

    if (Array.isArray(blocks)) {
      for (const blk of blocks) {
        for (const para of blk.paragraphs || []) {
          for (const ln of para.lines || []) {
            if (ln.text?.trim()) {
              lines.push({
                text: ln.text.trim(),
                confidence: Math.round(ln.confidence || 0),
                bbox: ln.bbox || { x0: 0, y0: 0, x1: processed.width, y1: 16 },
              });
            }
          }
        }
      }
    }

    if (lines.length === 0 && cleanedText) {
      cleanedText.split('\n').forEach((ln, idx) => {
        if (ln.trim()) {
          lines.push({
            text: ln.trim(),
            confidence: Math.round(response.data.confidence || 0),
            bbox: { x0: 20, y0: 24 + idx * 24, x1: processed.width - 20, y1: 42 + idx * 24 },
          });
        }
      });
    }

    const tables = extractTablesFromOcrLines(rawText);
    const financial = parseFinancialDocumentFromText(rawText);
    const letter = parseLetterFromText(cleanedText);
    const wordCount = cleanedText ? cleanedText.split(/\s+/).filter(Boolean).length : 0;

    options.onProgress?.(100, 'Complete');
    return {
      pageNumber: options.pageNumber || 1,
      text: rawText,
      cleanedText,
      confidence: Math.round(response.data.confidence || 0),
      lines,
      wordCount,
      durationMs: Date.now() - started,
      imageWidth: processed.width,
      imageHeight: processed.height,
      language,
      tables,
      financial,
      letter,
    };
  } finally {
    await worker.terminate();
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function ocrResultsToWordHtml(results: AdvancedOcrResult[], title: string): string {
  const sections = results.map((res) => {
    const header =
      results.length > 1
        ? `<h2>Scanned Page ${res.pageNumber} <span style="font-size:11px;font-weight:400;color:#64748b;">(${res.confidence}% OCR confidence)</span></h2>`
        : '';

    const tableHtml = res.tables
      .map((tbl) => {
        const rows = tbl
          .map((row, rIdx) => {
            const tag = rIdx === 0 ? 'th' : 'td';
            return `<tr>${row.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`;
          })
          .join('');
        return `<table><tbody>${rows}</tbody></table>`;
      })
      .join('');

    const paras = res.cleanedText
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
      .join('');

    const finSummary =
      res.financial.isLikelyFinancial && (res.financial.total > 0 || res.financial.items.length > 0)
        ? `<blockquote><strong>Detected ${res.financial.documentType.toUpperCase()}:</strong> ${escapeHtml(res.financial.vendor)}${res.financial.referenceNumber ? ` · Ref: ${escapeHtml(res.financial.referenceNumber)}` : ''} · Date: ${escapeHtml(res.financial.date)} · Total: ${res.financial.currencySymbol}${res.financial.total.toFixed(2)}</blockquote>`
        : '';

    return `${header}${finSummary}${paras}${tableHtml ? `<h3>Detected Table Data</h3>${tableHtml}` : ''}`;
  });

  const avgConf = results.length
    ? Math.round(results.reduce((s, r) => s + r.confidence, 0) / results.length)
    : 0;

  return `<h1>${escapeHtml(title)}</h1><p><em>Converted via CORTEXA OCR Engine · Avg. Confidence: ${avgConf}% · Review text and figures against original scan before formal approval.</em></p><hr />${sections.join('<hr />')}`;
}

export function buildReplyLetterHtml(
  parsed: ParsedLetterDoc,
  org: Organisation,
  userDisplayName: string,
): string {
  const today = new Date().toISOString().slice(0, 10);
  const body = parsed.bodyParagraphs
    .slice(0, 3)
    .map((p) => `<blockquote>${escapeHtml(p)}</blockquote>`)
    .join('');

  return `
    <h2>${escapeHtml(org.letterheadLine1 || org.name)}</h2>
    <p><em>${escapeHtml(org.letterheadLine2 || 'Office of the Secretariat')}</em></p>
    <hr />
    <p><strong>Date:</strong> ${today}<br /><strong>In Reply To Ref:</strong> ${escapeHtml(parsed.referenceNumber || 'Pending')}<br /><strong>To:</strong> ${escapeHtml(parsed.sender)}</p>
    <h3>RE: ${escapeHtml(parsed.subject)}</h3>
    <p>Dear Sir / Madam,</p>
    <p>We acknowledge receipt of your correspondence dated ${escapeHtml(parsed.date)} regarding the subject noted above.</p>
    <p><strong>Summary of Incoming Correspondence (OCR Extract):</strong></p>
    ${body || '<p><em>Insert summary from scanned letter.</em></p>'}
    <p>Please be advised of our official response below:</p>
    <p>[Draft institutional response here.]</p>
    <p>Yours faithfully,</p>
    <p><strong>${escapeHtml(userDisplayName)}</strong><br />${escapeHtml(org.name)}</p>
  `.trim();
}

export function ocrFinanceToWorkbook(
  financial: ParsedFinancialDoc,
  tables: string[][][],
  sourceTitle: string,
): WorkbookPayload {
  const cells: Record<string, string> = {};
  const styles: SheetData['styles'] = {};

  // Header metadata
  cells.A1 = 'CORTEXA Finance OCR Schedule';
  cells.A2 = 'Source Document';
  cells.B2 = sourceTitle;
  cells.A3 = 'Vendor / Counterparty';
  cells.B3 = financial.vendor;
  cells.A4 = 'Reference #';
  cells.B4 = financial.referenceNumber || 'Pending';
  cells.A5 = 'Date';
  cells.B5 = financial.date;
  cells.D2 = 'Currency';
  cells.E2 = financial.currencyCode;

  styles.A1 = { bold: true, fontSize: 13, textColor: '#170F42' };
  ['A2', 'A3', 'A4', 'A5', 'D2'].forEach((k) => {
    styles[k] = { bold: true, bgColor: '#F4F1E8', textColor: '#170F42' };
  });

  // Item table header at Row 7
  const headerRow = 7;
  cells[`A${headerRow}`] = 'Description';
  cells[`B${headerRow}`] = 'Qty';
  cells[`C${headerRow}`] = 'Unit Price';
  cells[`D${headerRow}`] = 'Amount';
  ['A', 'B', 'C', 'D'].forEach((col) => {
    styles[`${col}${headerRow}`] = {
      bold: true,
      bgColor: '#170F42',
      textColor: '#F4F1E8',
      align: col === 'A' ? 'left' : 'right',
    };
  });

  let row = headerRow + 1;
  if (financial.items.length > 0) {
    for (const item of financial.items) {
      cells[`A${row}`] = item.description;
      cells[`B${row}`] = String(item.qty);
      cells[`C${row}`] = String(item.unitPrice);
      cells[`D${row}`] = `=B${row}*C${row}`;
      styles[`B${row}`] = { format: 'number', align: 'right' };
      styles[`C${row}`] = { format: financial.cellFormat, align: 'right' };
      styles[`D${row}`] = { format: financial.cellFormat, align: 'right' };
      row++;
    }
  } else if (tables.length > 0) {
    // Fallback to raw detected table rows
    for (const tblRow of tables[0]) {
      tblRow.slice(0, 6).forEach((val, cIdx) => {
        const letter = String.fromCharCode(65 + cIdx);
        cells[`${letter}${row}`] = val;
      });
      row++;
    }
  } else {
    cells[`A${row}`] = 'OCR Entry — Review & Update';
    cells[`B${row}`] = '1';
    cells[`C${row}`] = String(financial.total || 0);
    cells[`D${row}`] = `=B${row}*C${row}`;
    styles[`C${row}`] = { format: financial.cellFormat, align: 'right' };
    styles[`D${row}`] = { format: financial.cellFormat, align: 'right' };
    row++;
  }

  const lastItemRow = row - 1;
  const subRow = lastItemRow + 2;
  cells[`C${subRow}`] = 'Subtotal';
  cells[`D${subRow}`] = `=SUM(D${headerRow + 1}:D${lastItemRow})`;
  styles[`C${subRow}`] = { bold: true, align: 'right' };
  styles[`D${subRow}`] = { bold: true, format: financial.cellFormat, align: 'right', borderTop: true };

  cells[`C${subRow + 1}`] = 'Tax / VAT';
  cells[`D${subRow + 1}`] = String(financial.tax || 0);
  styles[`C${subRow + 1}`] = { bold: true, align: 'right' };
  styles[`D${subRow + 1}`] = { format: financial.cellFormat, align: 'right' };

  cells[`C${subRow + 2}`] = 'Total Due';
  cells[`D${subRow + 2}`] = `=D${subRow}+D${subRow + 1}`;
  styles[`C${subRow + 2}`] = { bold: true, bgColor: '#E0F2FE', textColor: '#170F42', align: 'right' };
  styles[`D${subRow + 2}`] = { bold: true, bgColor: '#E0F2FE', textColor: '#170F42', format: financial.cellFormat, align: 'right', borderDoubleBottom: true };

  if (financial.total > 0) {
    cells[`C${subRow + 3}`] = 'Scanned Total Check';
    cells[`D${subRow + 3}`] = String(financial.total);
    cells[`E${subRow + 3}`] = `=D${subRow + 2}-D${subRow + 3}`;
    styles[`C${subRow + 3}`] = { italic: true, textColor: '#64748b', align: 'right' };
    styles[`D${subRow + 3}`] = { format: financial.cellFormat, align: 'right' };
    styles[`E${subRow + 3}`] = { format: financial.cellFormat, align: 'right' };
  }

  const sheet: SheetData = {
    id: 'sheet-ocr-1',
    name: financial.documentType === 'receipt' ? 'Receipt Extract' : 'Invoice Extract',
    cells,
    styles,
    colWidths: { 0: 260, 1: 80, 2: 140, 3: 140, 4: 120 },
    freezeRow: headerRow,
    freezeCol: 0,
    comments: {},
    conditionalRules: [],
    validations: [],
    charts: [
      {
        id: 'chart-ocr-1',
        title: 'Extracted Amounts',
        type: 'bar',
        labelCol: 0,
        valueCols: [3],
        startRow: headerRow,
        endRow: Math.max(headerRow + 1, lastItemRow),
      },
    ],
  };

  return {
    sheets: [sheet],
    activeSheetId: sheet.id,
    namedRanges: {},
    printSetup: {
      paperSize: 'A4',
      orientation: 'portrait',
      margins: 'normal',
      showGridlines: true,
      fitToWidth: true,
      headerText: `CORTEXA Finance OCR · ${financial.vendor}`,
      footerText: 'Verify extracted figures against source scan',
    },
  };
}

export interface SearchablePdfPageInput {
  imageBytes?: Uint8Array;
  imageMime?: 'image/png' | 'image/jpeg';
  imageDataUrl?: string;
  text: string;
  lines?: OcrLineBox[];
  sourceWidth?: number;
  sourceHeight?: number;
  paperSize?: PaperSizeId;
  orientation?: 'portrait' | 'landscape';
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } {
  const [header, b64] = dataUrl.split(',');
  const mime = header.includes('png') ? 'image/png' : 'image/jpeg';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime };
}

/**
 * Generates a genuinely searchable PDF containing rasterized scan pages
 * plus an invisible selectable text layer positioned via OCR bounding boxes.
 */
export async function buildSearchablePdfBytes(
  title: string,
  pages: SearchablePdfPageInput[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator('CORTEXA Office · Searchable OCR PDF Engine');
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const pg of pages) {
    const dim = resolvePaperDimensions(pg.paperSize || 'A4', pg.orientation || 'portrait');
    const page = pdf.addPage([dim.ptW, dim.ptH]);
    const pageW = page.getWidth();
    const pageH = page.getHeight();

    let imgBytes = pg.imageBytes;
    let imgMime = pg.imageMime || 'image/jpeg';
    if (!imgBytes && pg.imageDataUrl) {
      const decoded = dataUrlToBytes(pg.imageDataUrl);
      imgBytes = decoded.bytes;
      imgMime = decoded.mime;
    }

    let drawX = 0;
    let drawY = 0;
    let drawW = pageW;
    let drawH = pageH;

    if (imgBytes && imgBytes.byteLength > 0) {
      const embedded =
        imgMime === 'image/png' ? await pdf.embedPng(imgBytes) : await pdf.embedJpg(imgBytes);
      const scale = Math.min(pageW / embedded.width, pageH / embedded.height);
      drawW = embedded.width * scale;
      drawH = embedded.height * scale;
      drawX = (pageW - drawW) / 2;
      drawY = (pageH - drawH) / 2;
      page.drawImage(embedded, { x: drawX, y: drawY, width: drawW, height: drawH });
    }

    // Invisible selectable OCR text layer (opacity 0 so scan looks crisp while Ctrl+F works)
    const srcW = pg.sourceWidth || 1000;
    const srcH = pg.sourceHeight || 1414;
    if (pg.lines && pg.lines.length > 0) {
      for (const ln of pg.lines) {
        const clean = ln.text.replace(/[^\x20-\x7E]/g, ' ').trim();
        if (!clean) continue;
        const x = drawX + (ln.bbox.x0 / srcW) * drawW;
        const boxH = Math.max(8, ((ln.bbox.y1 - ln.bbox.y0) / srcH) * drawH);
        const y = drawY + drawH - (ln.bbox.y1 / srcH) * drawH;
        const size = Math.max(6, Math.min(28, boxH * 0.85));
        page.drawText(clean.slice(0, 140), {
          x: Math.max(4, Math.min(pageW - 20, x)),
          y: Math.max(4, Math.min(pageH - 12, y)),
          size,
          font,
          color: rgb(0, 0, 0),
          opacity: imgBytes ? 0 : 1,
        });
      }
    } else if (pg.text.trim()) {
      const fallbackLines = pg.text.split(/\r?\n/).filter((l) => l.trim());
      let y = pageH - 42;
      for (const ln of fallbackLines) {
        if (y < 24) break;
        const clean = ln.replace(/[^\x20-\x7E]/g, ' ').slice(0, 110);
        page.drawText(clean, {
          x: 36,
          y,
          size: 10,
          font,
          color: rgb(0, 0, 0),
          opacity: imgBytes ? 0 : 1,
        });
        y -= 14;
      }
    }
  }

  return pdf.save();
}
