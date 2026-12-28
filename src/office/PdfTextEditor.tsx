/* Edit the words on a PDF page, typed or scanned. A changed page is redrawn with the new words and
   rebuilt as a picture with a searchable text layer, so the old words are not left hidden underneath. */
import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { renderPdfPageToCanvas } from './lib/pdfEngine';
import { runAdvancedOcr } from './lib/ocrEngine';

const SCALE = 2.5; // about 180 dpi: sharp on screen and on paper
const FONTS = { serif: 'Tinos, "Times New Roman", serif', sans: 'Arimo, Arial, sans-serif', mono: 'Cousine, "Courier New", monospace' };
export interface Line { x: number; y: number; w: number; h: number; text: string; was: string; font: keyof typeof FONTS; bold: boolean; zoom?: number }
const changed = (l: Line) => l.text !== l.was;

export async function textLines(bytes: Uint8Array, n: number): Promise<Line[]> {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const page = await (await task.promise).getPage(n);
  const view = page.getViewport({ scale: SCALE });
  const content = await page.getTextContent();
  const out: Line[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const t = pdfjs.Util.transform(view.transform, item.transform);
    if (Math.abs(t[1]) > Math.abs(t[0]) * 0.1) continue; // slanted text is left alone
    const size = Math.hypot(t[2], t[3]), x = t[4], y = t[5] - size * 0.95, w = item.width * SCALE, h = size * 1.25;
    const family = content.styles[item.fontName]?.fontFamily ?? '';
    const last = out[out.length - 1];
    // Words on one baseline join into a line; a wide gap means another column.
    if (last && Math.abs(last.y - y) < size * 0.4 && x - (last.x + last.w) < size * 1.2 && x >= last.x) {
      const gap = x - (last.x + last.w) > size * 0.15 && !last.text.endsWith(' ') ? ' ' : '';
      last.text += gap + item.str; last.was = last.text; last.w = x + w - last.x;
    } else out.push({ x, y, w, h, text: item.str, was: item.str, bold: false, font: family.includes('sans') ? 'sans' : family.includes('mono') ? 'mono' : 'serif' });
  }
  await task.destroy();
  return out;
}

export async function ocrLines(canvas: HTMLCanvasElement, n: number): Promise<Line[]> {
  const r = await runAdvancedOcr(canvas, { pageNumber: n, preprocess: { preset: 'original', rotation: 0, autoCrop: false, upscale: false } });
  const k = canvas.width / (r.imageWidth || canvas.width);
  return r.lines.filter((l) => l.text.trim()).map((l) => ({ x: l.bbox.x0 * k, y: l.bbox.y0 * k, w: (l.bbox.x1 - l.bbox.x0) * k, h: (l.bbox.y1 - l.bbox.y0) * k, text: l.text.trim(), was: l.text.trim(), font: 'serif' as const, bold: false }));
}

const ruler = document.createElement('canvas').getContext('2d')!;
/** The size at which the old words filled their space, so new words match them. */
function fontSize(l: Line) {
  ruler.font = `${l.bold ? 'bold ' : ''}100px ${FONTS[l.font]}`;
  const fit = l.was ? (l.w / Math.max(1, ruler.measureText(l.was).width)) * 100 : l.h * 0.8;
  return Math.max(l.h * 0.7, Math.min(l.h * 1.4, fit)) * (l.zoom ?? 1);
}

/** Paper colour from just around the words, ink colour from the darkest mark inside them. */
function colours(ctx: CanvasRenderingContext2D, l: Line) {
  const x = Math.max(0, Math.floor(l.x - 4)), y = Math.max(0, Math.floor(l.y - 4));
  const w = Math.max(1, Math.min(ctx.canvas.width - x, Math.ceil(l.w + 8))), h = Math.max(1, Math.min(ctx.canvas.height - y, Math.ceil(l.h + 8)));
  const d = ctx.getImageData(x, y, w, h).data;
  const edge: number[][] = [];
  let ink = [0, 0, 0], darkest = 766;
  for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
    const i = (row * w + col) * 4, p = [d[i], d[i + 1], d[i + 2]], sum = p[0] + p[1] + p[2];
    if (row < 2 || row >= h - 2 || col < 2 || col >= w - 2) edge.push(p);
    else if (sum < darkest) { darkest = sum; ink = p; }
  }
  edge.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const paper = edge[Math.floor(edge.length * 0.7)] ?? [255, 255, 255];
  return { paper: `rgb(${paper.join(',')})`, ink: darkest < 600 ? `rgb(${ink.join(',')})` : '#111' };
}

function paint(ctx: CanvasRenderingContext2D, l: Line) {
  const { paper, ink } = colours(ctx, l);
  if (l.was) { ctx.fillStyle = paper; ctx.fillRect(l.x - 3, l.y - 2, l.w + 6, l.h + 4); }
  let size = fontSize(l);
  const face = () => `${l.bold ? 'bold ' : ''}${size}px ${FONTS[l.font]}`;
  ctx.font = face();
  const room = ctx.canvas.width - l.x - 8, wide = ctx.measureText(l.text).width;
  if (wide > room && room > 0) { size *= room / wide; ctx.font = face(); }
  ctx.fillStyle = ink; ctx.textBaseline = 'alphabetic'; ctx.fillText(l.text, l.x, l.y + l.h * 0.78);
}

async function rebuild(bytes: Uint8Array, pages: Map<number, Line[]>) {
  const source = await PDFDocument.load(bytes.slice());
  // A fresh document: replaced pages are not carried along as hidden leftovers.
  const out = await PDFDocument.create();
  const helv = await out.embedFont(StandardFonts.Helvetica);
  const known = new Set(helv.getCharacterSet());
  const words: string[] = [];
  for (let n = 1; n <= source.getPageCount(); n++) {
    const lines = pages.get(n);
    if (!lines?.some(changed)) { out.addPage((await out.copyPages(source, [n - 1]))[0]); continue; }
    const canvas = document.createElement('canvas');
    await renderPdfPageToCanvas(bytes.slice(), n, canvas, SCALE);
    const ctx = canvas.getContext('2d')!;
    lines.filter(changed).forEach((l) => paint(ctx, l));
    const W = canvas.width / SCALE, H = canvas.height / SCALE;
    const image = await out.embedJpg(canvas.toDataURL('image/jpeg', 0.92));
    const page = out.addPage([W, H]);
    page.drawImage(image, { x: 0, y: 0, width: W, height: H });
    for (const l of lines) {
      words.push(l.text);
      const text = Array.from(l.text).filter((c) => known.has(c.codePointAt(0)!)).join('');
      if (!text.trim()) continue;
      const size = Math.max(2, Math.min((l.h / SCALE) * 0.8, l.w / SCALE / Math.max(0.1, helv.widthOfTextAtSize(text, 1))));
      page.drawText(text, { x: l.x / SCALE, y: H - (l.y + l.h * 0.78) / SCALE, size, font: helv, opacity: 0 });
    }
  }
  return { bytes: await out.save(), text: words.join('\n') };
}

export default function PdfTextEditor({ bytes, onSave, onCancel }: { bytes: Uint8Array; onSave: (bytes: Uint8Array, text: string) => Promise<void>; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const store = useRef(new Map<number, Line[]>());
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(1);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [lines, setLines] = useState<Line[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState('Opening the page…');

  const keep = (next: Line[]) => { store.current.set(page, next); setLines(next); };
  const update = (i: number, patch: Partial<Line>) => keep(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const readPicture = async () => {
    setBusy('Reading the words from the picture (OCR)…'); setActive(null);
    try {
      const found = await ocrLines(canvas.current!, page);
      keep([...found, ...lines.filter(changed)]);
      setBusy(found.length ? '' : 'No words were found on this page. You can still use Add text.');
    } catch (e) { setBusy(`OCR could not read this page: ${(e as Error).message ?? e}`); }
  };

  useEffect(() => {
    let live = true;
    setActive(null); setLines([]); setBusy('Opening the page…');
    (async () => {
      const task = pdfjs.getDocument({ data: bytes.slice() });
      const pages = (await task.promise).numPages; await task.destroy();
      const off = document.createElement('canvas');
      await renderPdfPageToCanvas(bytes.slice(), page, off, SCALE);
      if (!live) return;
      const el = canvas.current!;
      el.width = off.width; el.height = off.height; el.getContext('2d')!.drawImage(off, 0, 0);
      setCount(pages); setSize({ w: off.width, h: off.height });
      let found = store.current.get(page);
      if (!found) {
        found = await textLines(bytes, page);
        if (found.length < 3) { if (live) setBusy('This looks like a scan. Reading the words (OCR)…'); found = await ocrLines(el, page); }
      }
      if (!live) return;
      store.current.set(page, found); setLines(found);
      setBusy(found.length ? '' : 'No words were found on this page. You can still use Add text.');
    })().catch((e) => live && setBusy(`This page could not be opened: ${(e as Error).message ?? e}`));
    return () => { live = false; };
  }, [bytes, page]);

  const dirty = () => Array.from(store.current.values()).some((p) => p.some(changed));
  const save = async () => {
    setActive(null); setBusy('Saving…');
    try { const r = await rebuild(bytes, store.current); await onSave(r.bytes, r.text); }
    catch (e) { setBusy(`Not saved: ${(e as Error).message ?? e}`); }
  };
  const pick = active === null ? null : lines[active];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-xs">
        <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {count}</span>
        <button className="btn-ghost btn-sm" disabled={page >= count} onClick={() => setPage(page + 1)}>Next</button>
        <button className={`btn-sm ${adding ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={adding} onClick={() => setAdding(!adding)}>Add text</button>
        <button className="btn-ghost btn-sm" onClick={() => void readPicture()}>Read with OCR</button>
        <span className="mr-auto" />
        <button className="btn-ghost btn-sm" onClick={() => { if (!dirty() || window.confirm('Discard your changes?')) onCancel(); }}>Cancel</button>
        <button className="btn-primary btn-sm" disabled={busy === 'Saving…'} onClick={() => { if (dirty()) void save(); else onCancel(); }}>Save changes</button>
      </div>
      <p className="px-3 py-1 text-xs text-ink-soft" aria-live="polite">{busy || (adding ? 'Tap the page where the new words should go.' : 'Tap any line to change it. Check the font matches before saving.')}</p>
      {pick && (
        <div className="flex flex-wrap items-center gap-2 border-y border-line px-3 py-2 text-xs">
          <input className="input min-w-0 flex-1" autoFocus aria-label="Line text" value={pick.text} onChange={(e) => update(active!, { text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && setActive(null)} />
          <select className="input w-auto" aria-label="Font" value={pick.font} onChange={(e) => update(active!, { font: e.target.value as Line['font'] })}><option value="serif">Times</option><option value="sans">Arial</option><option value="mono">Courier</option></select>
          <button className={`btn-sm ${pick.bold ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={pick.bold} onClick={() => update(active!, { bold: !pick.bold })}>Bold</button>
          <button className="btn-ghost btn-sm" aria-label="Smaller text" onClick={() => update(active!, { zoom: (pick.zoom ?? 1) * 0.92 })}>A−</button>
          <button className="btn-ghost btn-sm" aria-label="Larger text" onClick={() => update(active!, { zoom: (pick.zoom ?? 1) * 1.08 })}>A+</button>
          <button className="btn-ghost btn-sm" onClick={() => setActive(null)}>Done</button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-2">
        <div className="office-pdf-page relative mx-auto w-full max-w-[900px] bg-white [container-type:inline-size]" style={{ cursor: adding ? 'crosshair' : 'default' }}
          onClick={(e) => {
            if (!adding) return;
            const box = e.currentTarget.getBoundingClientRect(), k = size.w / box.width, h = 14 * SCALE;
            keep([...lines, { x: (e.clientX - box.left) * k, y: (e.clientY - box.top) * k - h / 2, w: 200 * SCALE, h, text: 'New text', was: '', font: 'serif', bold: false }]);
            setActive(lines.length); setAdding(false);
          }}>
          <canvas ref={canvas} className="block h-auto w-full" />
          {lines.map((l, i) => (
            <button key={i} type="button" aria-label={`Edit line: ${l.text}`} onClick={(e) => { e.stopPropagation(); setActive(i); }}
              className={`absolute overflow-visible whitespace-pre text-left leading-none ${active === i ? 'outline-2 outline-[#0B8CD0]' : 'outline-1 outline-dashed outline-[#0B8CD0]/40'} ${changed(l) ? 'bg-white text-black' : 'text-transparent'}`}
              style={{ left: `${(l.x / size.w) * 100}%`, top: `${(l.y / size.h) * 100}%`, minWidth: `${(l.w / size.w) * 100}%`, height: `${(l.h / size.h) * 100}%`, fontFamily: FONTS[l.font], fontWeight: l.bold ? 700 : 400, fontSize: `${(fontSize(l) / size.w) * 100}cqw` }}>
              {changed(l) ? l.text : ''}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
