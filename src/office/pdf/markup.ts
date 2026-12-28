/* Markup is saved as real PDF annotations, so it can be moved or deleted later, here or in another PDF reader. */
import * as pdfjs from 'pdfjs-dist';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, BlendMode, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, setGraphicsState } from 'pdf-lib';

export type Tool = 'select' | 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'highlight' | 'underline' | 'strike' | 'text' | 'note' | 'image' | 'field' | 'check';
export interface Item { id: string; page: number; type: Exclude<Tool, 'select'>; x: number; y: number; w: number; h: number; color: string; width: number; size: number; text?: string; src?: string; points?: [number, number][] }
export interface PageBox { width: number; height: number }

const KEY = PDFName.of('CtxObj');
const images = new Map<string, HTMLImageElement>();
export function loadImage(src: string): Promise<HTMLImageElement> {
  const known = images.get(src);
  if (known?.complete) return Promise.resolve(known);
  return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => { images.set(src, i); resolve(i); }; i.onerror = reject; i.src = src; });
}

/** One drawing routine for the screen and the file, so what you see is what is saved. Units are page points. */
export function drawItem(ctx: CanvasRenderingContext2D, it: Item) {
  const { x, y, w, h } = it;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = it.color;
  ctx.lineWidth = it.width; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (it.type === 'pen' && it.points) { it.points.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](x + px * w, y + py * h)); ctx.stroke(); }
  if ((it.type === 'line' || it.type === 'arrow') && it.points) {
    const [a, b] = it.points.map(([px, py]) => [x + px * w, y + py * h]);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    if (it.type === 'arrow') {
      const t = Math.atan2(b[1] - a[1], b[0] - a[0]), n = 6 + it.width * 2;
      for (const d of [-0.45, 0.45]) { ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - n * Math.cos(t + d), b[1] - n * Math.sin(t + d)); }
    }
    ctx.stroke();
  }
  if (it.type === 'rect') ctx.strokeRect(x, y, w, h);
  if (it.type === 'ellipse') { ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
  if (it.type === 'highlight') { ctx.globalAlpha = 0.4; ctx.fillRect(x, y, w, h); }
  if (it.type === 'underline') ctx.fillRect(x, y + h - it.width, w, it.width);
  if (it.type === 'strike') ctx.fillRect(x, y + h / 2 - it.width / 2, w, it.width);
  if (it.type === 'note') { ctx.fillStyle = '#FFF3A8'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#111'; }
  if (it.type === 'text' || it.type === 'note') {
    ctx.font = `${it.size}px Arimo, Arial, sans-serif`; ctx.textBaseline = 'top';
    let row = y + 2;
    for (const paragraph of (it.text ?? '').split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        if (line && ctx.measureText(`${line} ${word}`).width > w - 4) { ctx.fillText(line, x + 2, row); row += it.size * 1.25; line = word; }
        else line = line ? `${line} ${word}` : word;
      }
      ctx.fillText(line, x + 2, row); row += it.size * 1.25;
    }
  }
  if (it.type === 'image' && it.src) { const i = images.get(it.src); if (i) ctx.drawImage(i, x, y, w, h); }
  if (it.type === 'field' || it.type === 'check') { ctx.setLineDash([4, 3]); ctx.strokeStyle = '#0B8CD0'; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h); }
  ctx.restore();
}

async function viewports(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out = [];
  for (let n = 1; n <= doc.numPages; n++) out.push((await doc.getPage(n)).getViewport({ scale: 1 }));
  await task.destroy();
  return out;
}

/** Takes our markup out of a file so it can be edited again. */
export async function readMarkup(bytes: Uint8Array): Promise<{ base: Uint8Array; items: Item[] }> {
  const pdf = await PDFDocument.load(bytes.slice());
  const items: Item[] = [];
  pdf.getPages().forEach((page, i) => {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    for (let a = (annots?.size() ?? 0) - 1; a >= 0; a--) {
      const dict = annots!.lookupMaybe(a, PDFDict);
      const stored = dict?.lookupMaybe(KEY, PDFHexString);
      if (!stored) continue;
      try { items.unshift({ ...JSON.parse(stored.decodeText()), page: i + 1 }); } catch { continue; }
      const ref = annots!.get(a); annots!.remove(a); if (ref instanceof PDFRef) pdf.context.delete(ref);
    }
  });
  return items.length ? { base: await pdf.save(), items } : { base: bytes, items };
}

/** flatten: burn into the page for good. Otherwise each mark stays a separate, movable annotation. */
export async function writeMarkup(base: Uint8Array, items: Item[], flatten = false): Promise<Uint8Array> {
  if (!items.length && !flatten) return base;
  const views = await viewports(base);
  const pdf = await PDFDocument.load(base.slice());
  for (const [n, it] of items.entries()) {
    const view = views[it.page - 1], page = pdf.getPage(it.page - 1);
    const pad = it.type === 'field' || it.type === 'check' ? 0 : it.width + 8;
    const [ax, ay] = view.convertToPdfPoint(it.x - pad, it.y - pad), [bx, by] = view.convertToPdfPoint(it.x + it.w + pad, it.y + it.h + pad);
    const rect = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
    if (it.type === 'field' || it.type === 'check') {
      const form = pdf.getForm(), name = `${it.text?.trim() || it.type}_${Date.now()}_${n}`;
      if (it.type === 'field') form.createTextField(name).addToPage(page, rect); else form.createCheckBox(name).addToPage(page, rect);
      continue;
    }
    if (it.src) await loadImage(it.src);
    const k = 3, upright = document.createElement('canvas');
    upright.width = Math.ceil((it.w + pad * 2) * k); upright.height = Math.ceil((it.h + pad * 2) * k);
    const ctx = upright.getContext('2d')!;
    ctx.scale(k, k); ctx.translate(pad - it.x, pad - it.y); drawItem(ctx, it);
    // Turn the picture to suit a rotated page.
    const turn = ((view.rotation % 360) + 360) % 360;
    const out = document.createElement('canvas');
    out.width = turn % 180 ? upright.height : upright.width; out.height = turn % 180 ? upright.width : upright.height;
    const o = out.getContext('2d')!;
    o.translate(out.width / 2, out.height / 2); o.rotate((-turn * Math.PI) / 180); o.drawImage(upright, -upright.width / 2, -upright.height / 2);
    const image = await pdf.embedPng(out.toDataURL('image/png'));
    const blend = it.type === 'highlight' ? BlendMode.Multiply : BlendMode.Normal;
    if (flatten) { page.drawImage(image, { ...rect, blendMode: blend }); continue; }
    const c = pdf.context;
    const look = c.register(c.formXObject(
      [pushGraphicsState(), setGraphicsState('GS'), concatTransformationMatrix(rect.width, 0, 0, rect.height, 0, 0), drawObject('Im'), popGraphicsState()],
      { BBox: c.obj([0, 0, rect.width, rect.height]), Resources: { XObject: { Im: image.ref }, ExtGState: { GS: { BM: blend } } } },
    ));
    const annot = c.obj({ Type: 'Annot', Subtype: 'Stamp', F: 4, Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height], AP: { N: look } });
    annot.set(KEY, PDFHexString.fromText(JSON.stringify(it)));
    annot.set(PDFName.of('Contents'), PDFHexString.fromText(it.text ?? it.type));
    page.node.addAnnot(c.register(annot));
  }
  if (flatten) { try { pdf.getForm().flatten(); } catch { /* no fillable fields */ } }
  return pdf.save();
}
