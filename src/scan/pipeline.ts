/* CORTEXA Scan: rendering pipeline (browser side).
   Order of operations: orient (flip, 90 degree turns, fine angle) -> crop or straighten -> filter -> adjust.
   The original capture is never modified. Exports re-encode through a canvas, which also drops EXIF and location data. */
import type { JobIn, JobOut } from './worker.ts';
import type { Adjust, CropState, FilterId, Orient, Quad, ScanPage } from './model.ts';
import { sheetFor, fitInSheet, mmToPx } from './sizes.ts';
import { buildPdf, type PdfPage } from './pdf.ts';
import { qualityWarnings } from './quality.ts';

/* ── worker client ─────────────────────────────────────────────────────── */
let worker: Worker | null = null; let seq = 0;
const pending = new Map<number, { ok: (o: JobOut) => void; bad: (e: Error) => void }>();
function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<JobOut>) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.error) p.bad(new Error(e.data.error)); else p.ok(e.data); };
  worker.onerror = () => { for (const [, p] of pending) p.bad(new Error('The image processor stopped. Please try again.')); pending.clear(); worker = null; };
  return worker;
}
function runJob(img: ImageData, crop: JobIn['crop'], filter: FilterId, adjust: Adjust): Promise<JobOut> {
  const id = ++seq; const buf = img.data.buffer.slice(0) as ArrayBuffer;
  return new Promise((ok, bad) => { pending.set(id, { ok, bad }); getWorker().postMessage({ id, buf, width: img.width, height: img.height, crop, filter, adjust } satisfies JobIn, [buf]); });
}

/* ── decoding and orientation ──────────────────────────────────────────── */
export async function decode(blob: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch { throw new Error('This browser cannot open that image format. Try a JPEG or PNG, or convert the file first.'); }
}

const MAX_EXPORT_EDGE = 5000; // keeps full-resolution export inside phone memory limits

/** Draws the image with flips, quarter turns and the fine angle. The canvas grows so that no corner is cut off. */
export function orientCanvas(bmp: ImageBitmap, o: Orient, maxEdge: number): HTMLCanvasElement {
  const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const th = ((o.rot + o.fine) * Math.PI) / 180; const c = Math.abs(Math.cos(th)), s = Math.abs(Math.sin(th));
  const cw = Math.max(1, Math.ceil(w * c + h * s)), ch = Math.max(1, Math.ceil(w * s + h * c));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(cw / 2, ch / 2); ctx.rotate(th); ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  return cv;
}

export interface Rendered { canvas: HTMLCanvasElement; orientedW: number; orientedH: number }

/** Renders one page to a canvas. maxEdge limits the working size, so previews stay quick and exports stay at full resolution. */
export async function renderPage(page: ScanPage, maxEdge: number, overrides?: { filter?: FilterId; adjust?: Adjust; crop?: CropState | null }): Promise<Rendered> {
  const bmp = await decode(page.blob);
  try {
    const cv = orientCanvas(bmp, page.orient, maxEdge);
    const img = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, cv.width, cv.height);
    const crop = overrides && 'crop' in overrides ? overrides.crop : page.crop;
    const job = crop ? { mode: crop.mode, quad: crop.quad.map((p) => ({ x: p.x * cv.width, y: p.y * cv.height })) as Quad } : null;
    const out = await runJob(img, job, overrides?.filter ?? page.filter, overrides?.adjust ?? page.adjust);
    const res = document.createElement('canvas'); res.width = out.width!; res.height = out.height!;
    res.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.buf!), out.width!, out.height!), 0, 0);
    return { canvas: res, orientedW: cv.width, orientedH: cv.height };
  } finally { bmp.close(); }
}

/** The oriented image with no crop and no filter, used by the crop screen. */
export async function renderOriented(page: ScanPage, maxEdge: number): Promise<HTMLCanvasElement> {
  const bmp = await decode(page.blob);
  try { return orientCanvas(bmp, page.orient, maxEdge); } finally { bmp.close(); }
}

/* ── import ────────────────────────────────────────────────────────────── */
export async function pageFromBlob(blob: Blob, name: string, source: ScanPage['source']): Promise<ScanPage> {
  const bmp = await decode(blob);
  let warnings: string[] = [];
  try {
    const k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = cv.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const d = ctx.getImageData(0, 0, cv.width, cv.height);
    warnings = qualityWarnings({ data: d.data, width: d.width, height: d.height }, bmp.width, bmp.height);
    return { id: crypto.randomUUID(), name, source, blob, width: bmp.width, height: bmp.height, orient: { rot: 0, fine: 0, flipH: false, flipV: false }, crop: null, filter: 'original', adjust: { brightness: 0, contrast: 0, saturation: 0, sharpness: 0, shadow: 0 }, size: 'original', orientation: 'portrait', warnings };
  } finally { bmp.close(); }
}

/* ── export ────────────────────────────────────────────────────────────── */
const toBlob = (cv: HTMLCanvasElement, type: string, q: number) => new Promise<Blob>((ok, bad) => cv.toBlob((b) => (b ? ok(b) : bad(new Error('The image could not be encoded.'))), type, q));

export async function exportJpeg(page: ScanPage, quality = 0.92): Promise<Blob> {
  const r = await renderPage(page, MAX_EXPORT_EDGE);
  const sheet = sheetFor(page.size, page.orientation, { w: r.canvas.width, h: r.canvas.height }, page.custom);
  return toBlob(sheetCanvas(r.canvas, sheet), 'image/jpeg', quality);
}

/** Puts the page on a white sheet of the chosen size, content fitted whole. */
function sheetCanvas(content: HTMLCanvasElement, sheet: { wmm: number; hmm: number }): HTMLCanvasElement {
  const p = fitInSheet({ w: content.width, h: content.height }, sheet);
  // Never create a sheet bigger than 300 DPI needs, and keep within the memory cap.
  let dpi = 300; const longest = Math.max(sheet.wmm, sheet.hmm);
  if (mmToPx(longest, dpi) > MAX_EXPORT_EDGE) dpi = (MAX_EXPORT_EDGE / longest) * 25.4;
  const cv = document.createElement('canvas'); cv.width = Math.max(1, mmToPx(sheet.wmm, dpi)); cv.height = Math.max(1, mmToPx(sheet.hmm, dpi));
  const ctx = cv.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.imageSmoothingQuality = 'high';
  const k = cv.width / sheet.wmm;
  ctx.drawImage(content, p.x * k, p.y * k, p.w * k, p.h * k);
  return cv;
}

export async function exportPdf(pages: ScanPage[], title: string, onProgress?: (done: number, total: number) => void, cancelled?: () => boolean): Promise<Blob> {
  const out: PdfPage[] = [];
  for (let i = 0; i < pages.length; i++) {
    if (cancelled?.()) throw new Error('Export cancelled.');
    const pg = pages[i];
    const r = await renderPage(pg, MAX_EXPORT_EDGE);
    const sheet = sheetFor(pg.size, pg.orientation, { w: r.canvas.width, h: r.canvas.height }, pg.custom);
    const cv = sheetCanvas(r.canvas, sheet);
    const jpeg = new Uint8Array(await (await toBlob(cv, 'image/jpeg', 0.9)).arrayBuffer());
    out.push({ jpeg, pxW: cv.width, pxH: cv.height, sheet, place: { x: 0, y: 0, w: sheet.wmm, h: sheet.hmm } });
    onProgress?.(i + 1, pages.length);
    await new Promise((r2) => setTimeout(r2, 0)); // let the interface breathe between pages
  }
  return new Blob([buildPdf(out, { title }).buffer as ArrayBuffer], { type: 'application/pdf' });
}
