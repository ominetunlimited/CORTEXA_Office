/* Draws an issued document as an A5 PDF. Text is set in Inter, embedded and subset, so the naira sign and
   letters such as ọ, ẹ, ṣ, ị and ụ print correctly. The PDF library is loaded only when a document is made. */
import { PDFDocument, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { labelsFor } from './i18n.ts';
import { paperFor, payslipTotals, transcriptStats, KINDS, formatMoney, amountInWordsFor, lineTotal, resolveTotals, validateInput, type DocInput } from './model.ts';
import { templateById, type TemplateStyle } from './templates.ts';

export const A5 = { w: 419.53, h: 595.28 };
export const A4 = { w: 595.28, h: 841.89 };
/* Layouts are drawn on a logical page and scaled onto the paper: receipts on A5 as designed, other documents on a
   logical page 1.2 times smaller than A4 (so body text prints at about 10 pt), certificates on A5 landscape blown up to A4. */
const A4_SCALE = 1.2;
import { FONT_FILES, type FontBytes, type Script } from './fontfiles.ts';
export { FONT_FILES };
export type { FontBytes, Script };

type Weight = 'regular' | 'bold';
interface Face { font: PDFFont; has: Set<number> }
type Rgb = ReturnType<typeof rgb>;

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const col = (h: string): Rgb => { const [r, g, b] = hex(h); return rgb(r, g, b); };
const lum = (h: string) => { const [r, g, b] = hex(h).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const onAccent = (h: string) => (lum(h) > 0.4 ? '#111827' : '#FFFFFF');
const INK = '#111827', SOFT = '#4B5563', FAINT = '#6B7280', RULE = '#D1D5DB', TINT = '#F3F4F6';

class Ink {
  faces: Record<Weight, Face[]> = { regular: [], bold: [] };
  async load(pdf: PDFDocument, bytes: FontBytes) {
    pdf.registerFontkit(fontkit);
    for (const s of ['latin', 'latin-ext', 'vietnamese'] as Script[]) {
      for (const w of ['regular', 'bold'] as Weight[]) {
        const font = await pdf.embedFont(bytes[s][w], { subset: true });
        this.faces[w].push({ font, has: new Set(font.getCharacterSet()) });
      }
    }
  }
  /** Splits text into runs, each set in a face that actually has the letters. */
  runs(text: string, w: Weight): { font: PDFFont; text: string }[] {
    const out: { font: PDFFont; text: string }[] = [];
    for (const ch of text.replace(/[\u0000-\u001f]/g, ' ')) {
      const cp = ch.codePointAt(0)!;
      let f = this.faces[w].find((x) => x.has.has(cp));
      let c = ch;
      if (!f) { f = this.faces[w][0]; c = '?'; }
      const last = out[out.length - 1];
      if (last && last.font === f.font) last.text += c; else out.push({ font: f.font, text: c });
    }
    return out;
  }
  width(text: string, size: number, w: Weight = 'regular') { return this.runs(text, w).reduce((s, r) => s + r.font.widthOfTextAtSize(r.text, size), 0); }
  draw(page: PDFPage, text: string, x: number, y: number, size: number, o: { w?: Weight; color?: string; align?: 'left' | 'right' | 'center'; opacity?: number; rotate?: number } = {}) {
    const w = o.w ?? 'regular'; const total = this.width(text, size, w);
    let cx = o.align === 'right' ? x - total : o.align === 'center' ? x - total / 2 : x;
    for (const r of this.runs(text, w)) {
      page.drawText(r.text, { x: cx, y, size, font: r.font, color: col(o.color ?? INK), opacity: o.opacity, rotate: o.rotate ? degrees(o.rotate) : undefined });
      cx += r.font.widthOfTextAtSize(r.text, size);
    }
  }
  wrap(text: string, size: number, maxW: number, w: Weight = 'regular'): string[] {
    const lines: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      let cur = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const t = cur ? `${cur} ${word}` : word;
        if (this.width(t, size, w) <= maxW) { cur = t; continue; }
        if (cur) lines.push(cur);
        let piece = '';
        for (const ch of word) { if (this.width(piece + ch, size, w) > maxW && piece) { lines.push(piece); piece = ch; } else piece += ch; }
        cur = piece;
      }
      lines.push(cur);
    }
    return lines.length ? lines : [''];
  }
}

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));
export const fmtDay = (iso: string, months: string[] = labelsFor('en').months) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${Number(m[3])} ${months[Number(m[2]) - 1] ?? ''} ${m[1]}` : iso; };

export interface RenderResult { bytes: Uint8Array; pages: number }

export async function renderDocument(input: DocInput, fonts: FontBytes): Promise<RenderResult> {
  const problems = validateInput(input);
  if (problems.length) throw new Error(problems[0]);
  const tpl: TemplateStyle = templateById(input.templateId) ?? templateById('inv-classic')!;
  const info = KINDS[input.kind];
  const L = labelsFor(input.language); const kt = L.kind[input.kind]; const lang = L.locale;
  const day = (iso: string) => fmtDay(iso, L.months);
  const accent = input.accent ?? tpl.accent;
  const onAcc = onAccent(accent);
  /* the accent used for text on white paper: a pale colour is darkened until it can be read */
  const accentText = (() => { let [r, g, b] = hex(accent); let c = accent; let k = 0; while (lum(c) > 0.2 && k++ < 20) { r *= 0.9; g *= 0.9; b *= 0.9; c = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); } return c; })();
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${kt.title} ${input.number}`); pdf.setProducer('CORTEXA Office'); pdf.setCreator('CORTEXA Office'); pdf.setAuthor(input.issuer.name);
  const ink = new Ink(); await ink.load(pdf, fonts);
  let logo: PDFImage | null = null;
  if (input.issuer.logo) { try { logo = input.issuer.logo.type === 'png' ? await pdf.embedPng(input.issuer.logo.bytes) : await pdf.embedJpg(input.issuer.logo.bytes); } catch { logo = null; } }

  const isCert = info.family === 'certificate';
  const landscape = isCert && (input.certificate?.orientation ?? 'landscape') !== 'portrait';
  const paper = paperFor(input.kind);
  const K = paper === 'A5' ? 1 : landscape ? A4.h / A5.h : A4_SCALE;            // logical to physical scale
  const { w: W, h: H } = landscape ? { w: A5.h, h: A5.w } : paper === 'A4' ? { w: A4.w / A4_SCALE, h: A4.h / A4_SCALE } : A5;
  const ML = tpl.header === 'sidebar' ? 38 : 30, MR = 30, CW = W - ML - MR;
  const BOTTOM = 46;
  const fs = tpl.compact ? 7.6 : 8.6;                 // body size
  const lh = fs + 3.2;
  const cur = input.currency;
  const money = (n: number) => formatMoney(n, cur, lang);
  const T = resolveTotals(input);
  const pages: PDFPage[] = [];
  let page!: PDFPage; let y = 0;                       // y is measured upward from the page bottom

  const rect = (x: number, yy: number, w: number, h: number, o: { fill?: string; stroke?: string; sw?: number; opacity?: number }) =>
    page.drawRectangle({ x, y: yy, width: w, height: h, color: o.fill ? col(o.fill) : undefined, borderColor: o.stroke ? col(o.stroke) : undefined, borderWidth: o.stroke ? o.sw ?? 0.6 : 0, opacity: o.opacity });
  const hline = (x1: number, x2: number, yy: number, c = RULE, w = 0.6) => page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness: w, color: col(c) });
  const text = (s: string, x: number, yy: number, size: number, o: Parameters<Ink['draw']>[5] = {}) => ink.draw(page, s, x, yy, size, o);

  /* a faint mark behind the content: the organisation's logo or monogram, a diagonal word, or a tiled word */
  const watermark = () => {
    const w = input.watermark; if (!w || w.style === 'none') return;
    const op = Math.min(0.25, Math.max(0.03, w.opacity ?? 0.08)); const tone = col(accent);
    const label = (w.text?.trim() || input.issuer.name).slice(0, 40);
    if (w.style === 'logo' && logo) {
      const k = Math.min((W * 0.6) / logo.width, (H * 0.4) / logo.height); const lw = logo.width * k, lh2 = logo.height * k;
      page.drawImage(logo, { x: (W - lw) / 2, y: (H - lh2) / 2, width: lw, height: lh2, opacity: op }); return;
    }
    if (w.style === 'logo' || w.style === 'monogram') {
      const r = Math.min(W, H) * 0.26; const m = (input.issuer.monogram || input.issuer.name).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase();
      page.drawCircle({ x: W / 2, y: H / 2, size: r, borderColor: tone, borderWidth: 5, opacity: op, borderOpacity: op });
      page.drawCircle({ x: W / 2, y: H / 2, size: r - 12, borderColor: tone, borderWidth: 1.2, opacity: op, borderOpacity: op });
      const fz = r * (m.length > 2 ? 0.7 : 0.9); const f = ink.faces.bold[0].font; const tw = f.widthOfTextAtSize(m, fz);
      if (ink.faces.bold[0].has.has(m.codePointAt(0) ?? 0)) page.drawText(m, { x: W / 2 - tw / 2, y: H / 2 - fz * 0.34, size: fz, font: f, color: tone, opacity: op });
      return;
    }
    const f = ink.faces.bold[0].font; const safe = [...label].filter((c) => ink.faces.bold[0].has.has(c.codePointAt(0) ?? 0)).join('') || input.issuer.name.slice(0, 20);
    if (w.style === 'text') {
      const ang = Math.atan2(H, W) * 0.8; const len = Math.hypot(W, H) * 0.62; const sz = Math.min(80, len / Math.max(safe.length * 0.62, 1)); const tw = f.widthOfTextAtSize(safe, sz);
      page.drawText(safe, { x: W / 2 - (tw / 2) * Math.cos(ang) + (sz * 0.3) * Math.sin(ang), y: H / 2 - (tw / 2) * Math.sin(ang) - sz * 0.3 * Math.cos(ang), size: sz, font: f, color: tone, opacity: op, rotate: degrees((ang * 180) / Math.PI) });
      return;
    }
    const sz = 13; const tw = f.widthOfTextAtSize(safe, sz); const gx = tw + 60, gy = 78;
    for (let row = -2, j = 0; row * gy < H + 200; row++, j++) for (let x = -tw + (j % 2) * (gx / 2); x < W + tw; x += gx) page.drawText(safe, { x: x + row * 22, y: row * gy + 20, size: sz, font: f, color: tone, opacity: op * 0.8, rotate: degrees(30) });
  };

  const mark = (x: number, top: number, size: number, tone: 'accent' | 'light') => {
    const fill = tone === 'accent' ? accent : '#FFFFFF'; const fg = tone === 'accent' ? onAcc : accent;
    if (logo) {
      const k = Math.min(size / logo.width, size / logo.height);
      const w = logo.width * k, h = logo.height * k;
      if (tone === 'light') rect(x - 2, top - size - 2, w + 4, size + 4, { fill: '#FFFFFF' });
      page.drawImage(logo, { x, y: top - h, width: w, height: h });
      return w;
    }
    const r = size * 0.2;
    page.drawSvgPath(`M ${r} 0 H ${size - r} Q ${size} 0 ${size} ${r} V ${size - r} Q ${size} ${size} ${size - r} ${size} H ${r} Q 0 ${size} 0 ${size - r} V ${r} Q 0 0 ${r} 0 Z`, { x, y: top, color: col(fill) });
    const m = (input.issuer.monogram || input.issuer.name).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase();
    const fsz = m.length > 2 ? size * 0.3 : size * 0.38;
    text(m, x + size / 2, top - size / 2 - fsz * 0.34, fsz, { w: 'bold', color: fg, align: 'center' });
    return size;
  };
  const contactLines = () => {
    const i = input.issuer; const a = [...(i.address ?? [])];
    const c = [i.email, i.phone, i.website].filter(Boolean).join('   ');
    return [...a, ...(c ? [c] : []), ...(i.taxId ? [`${L.taxId} ${i.taxId}`] : [])];
  };

  /* a long title (Statement of account) is reduced to fit beside the organisation name */
  const fitSize = (str: string, want: number, avail: number) => { let sz = want; while (sz > 8 && ink.width(str, sz, 'bold') > avail) sz -= 0.5; return sz; };
  const header = (): number => {
    const top = H - 28; const i = input.issuer;
    const title = kt.title.toUpperCase();
    if (tpl.header === 'bar') {
      const bh = 62; rect(0, H - bh, W, bh, { fill: accent });
      const mw = mark(ML, H - 14, 34, 'light');
      text(i.name, ML + mw + 10, H - 32, 12, { w: 'bold', color: onAcc });
      { const av = W - MR - (ML + mw + 10 + ink.width(i.name, 12, 'bold')) - 12; text(title, W - MR, H - 34, fitSize(title, 15, av), { w: 'bold', color: onAcc, align: 'right' }); }
      let yy = H - bh - 13; for (const l of contactLines()) { text(l, ML, yy, 7.2, { color: FAINT }); yy -= 9.4; }
      return yy - 4;
    }
    if (tpl.header === 'centered') {
      const mw = mark(W / 2 - 19, top + 6, 38, 'accent'); void mw;
      let yy = top - 46; text(i.name, W / 2, yy, 12.5, { w: 'bold', align: 'center' }); yy -= 12;
      for (const l of contactLines()) { for (const wl of ink.wrap(l, 7.2, CW)) { text(wl, W / 2, yy, 7.2, { color: FAINT, align: 'center' }); yy -= 9.4; } }
      yy -= 3; hline(ML, W - MR, yy, accent, 1.4); hline(ML, W - MR, yy - 2.6, accent, 0.4);
      yy -= 18; text(title, W / 2, yy, 12.5, { w: 'bold', color: accentText, align: 'center' });
      return yy - 12;
    }
    if (tpl.header === 'split') {
      const mw = mark(ML, top + 4, 32, 'accent');
      text(i.name, ML + mw + 9, top - 12, 11, { w: 'bold' });
      let yy = top - 44; for (const l of contactLines().slice(0, 4)) { for (const wl of ink.wrap(l, 7.2, CW * 0.5)) { text(wl, ML, yy, 7.2, { color: FAINT }); yy -= 9.4; } }
      text(title, W - MR, top - 4, 8.2, { w: 'bold', color: FAINT, align: 'right' });
      text(input.number, W - MR, top - 24, 17, { w: 'bold', color: accentText, align: 'right' });
      yy -= 3; hline(ML, W - MR, yy, accent, 1.2); return yy - 12;
    }
    if (tpl.header === 'boxed') {
      const bh = 58; rect(ML, top - bh + 6, CW, bh, { stroke: accent, sw: 1 });
      const mw = mark(ML + 8, top - 2, 34, 'accent');
      text(i.name, ML + mw + 18, top - 16, 11, { w: 'bold' });
      let yy = top - 28; for (const l of contactLines().slice(0, 3)) { text(l, ML + mw + 18, yy, 7, { color: FAINT }); yy -= 9; }
      const tw = Math.max(86, ink.width(title, 11, 'bold') + 20);
      rect(W - MR - tw, top - bh + 6, tw, bh, { fill: accent });
      text(title, W - MR - tw / 2, top - bh / 2 + 3, 11, { w: 'bold', color: onAcc, align: 'center' });
      return top - bh - 8;
    }
    if (tpl.header === 'sidebar') rect(0, 0, 14, H, { fill: accent });
    const mw = mark(ML, top + 4, 34, 'accent');
    text(i.name, ML + mw + 9, top - 10, 11.5, { w: 'bold' });
    let yy = top - 22; for (const l of contactLines().slice(0, 4)) { for (const wl of ink.wrap(l, 7.2, CW * 0.55 - mw)) { text(wl, ML + mw + 9, yy, 7.2, { color: FAINT }); yy -= 9.2; } }
    { const av = W - MR - (ML + mw + 9 + ink.width(i.name, 11.5, 'bold')) - 12; text(title, W - MR, top - 8, fitSize(title, 15, av), { w: 'bold', color: accentText, align: 'right' }); }
    yy = Math.min(yy, top - 36) - 4; hline(ML, W - MR, yy, accent, 1.2); return yy - 12;
  };

  const continued = (): number => {
    if (tpl.header === 'sidebar') rect(0, 0, 14, H, { fill: accent });
    const yy = H - 36;
    text(input.issuer.name, ML, yy, 9, { w: 'bold' });
    text(`${kt.title} ${input.number} (${L.continued})`, W - MR, yy, 8, { color: FAINT, align: 'right' });
    hline(ML, W - MR, yy - 7, accent, 1); return yy - 22;
  };

  const addPage = () => {
    const pw = paper === 'A5' ? W : landscape ? A4.h : A4.w, ph = paper === 'A5' ? H : landscape ? A4.w : A4.h;   // exact paper size
    page = pdf.addPage([pw, ph]); pages.push(page);
    if (K !== 1) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(K, 0, 0, K, (pw - W * K) / 2, (ph - H * K) / 2));
    watermark();
  };
  const newPage = (first = false) => { addPage(); y = first ? header() : continued(); };
  const ensure = (h: number, redraw?: () => void) => { if (y - h < BOTTOM) { newPage(); redraw?.(); } };

  /* ---------- party and meta ---------- */
  const partyAndMeta = () => {
    const c = input.client; const colW = CW * 0.52; const startY = y;
    text(kt.partyLabel.toUpperCase(), ML, y, 6.8, { w: 'bold', color: accentText }); let ly = y - 12;
    text(c.name, ML, ly, fs + 1.2, { w: 'bold' }); ly -= lh + 1;
    for (const a of [...(c.address ?? []), ...[c.email, c.phone].filter(Boolean) as string[], ...(c.taxId ? [`${L.taxId} ${c.taxId}`] : [])]) {
      for (const wl of ink.wrap(a, fs - 0.6, colW)) { text(wl, ML, ly, fs - 0.6, { color: SOFT }); ly -= lh - 0.6; }
    }
    const rows: [string, string][] = [[kt.numberLabel, input.number], [kt.dateLabel, day(input.issueDate)]];
    if (kt.dueLabel && input.dueDate) rows.push([kt.dueLabel, day(input.dueDate)]);
    if (input.reference) rows.push([L.reference, input.reference]);
    const rx = W - MR; let ry = startY - 12; const labW = 62;
    for (const [k, v] of rows) {
      const vl = ink.wrap(v, fs, CW * 0.46 - labW);
      text(k, rx - (CW * 0.46 - labW) - 6, ry, fs - 0.8, { color: FAINT, align: 'right' });
      for (const l of vl) { text(l, rx, ry, fs, { w: 'bold', align: 'right' }); ry -= lh; }
    }
    y = Math.min(ly, ry) - 8;
  };

  /* ---------- items table ---------- */
  const priced = info.priced;
  /* column widths follow the real figures, so large amounts never collide with the neighbouring column */
  const nf = fs;
  const wAmt = Math.max(ink.width(L.amount.toUpperCase(), 7, 'bold'), ...input.lines.map((l) => ink.width(money(lineTotal(l)), nf, 'bold'))) + 10;
  const wUnit = Math.max(ink.width(L.unitPrice.toUpperCase(), 7, 'bold'), ...input.lines.map((l) => ink.width(money(l.unitMinor), nf))) + 10;
  const wQty = Math.max(ink.width((priced ? L.qty : L.quantity).toUpperCase(), 7, 'bold'), ...input.lines.map((l) => ink.width(`${fmtQty(l.qty)}${l.unit ? ' ' + l.unit : ''}`, nf))) + 10;
  const cols = priced
    ? { n: ML, d: ML + (tpl.table === 'grid' ? 20 : 16), a: ML + CW, u: ML + CW - wAmt, q: ML + CW - wAmt - wUnit }
    : { n: ML, d: ML + 18, a: ML + CW, u: 0, q: ML + CW - 4 };
  const qtyRight = cols.q;
  const descW = cols.q - wQty - (cols.d) - 4;
  const tableHead = () => {
    const hh = 17;
    if (tpl.table === 'filled') rect(ML, y - hh + 5, CW, hh, { fill: accent });
    if (tpl.table === 'grid') { rect(ML, y - hh + 5, CW, hh, { fill: TINT, stroke: accent, sw: 0.7 }); }
    const hc = tpl.table === 'filled' ? onAcc : tpl.table === 'plain' ? SOFT : accentText;
    const ty = y - 6.5;
    text(L.no, cols.n + 3, ty, 7, { w: 'bold', color: hc }); text(L.description.toUpperCase(), cols.d, ty, 7, { w: 'bold', color: hc });
    text((priced ? L.qty : L.quantity).toUpperCase(), qtyRight, ty, 7, { w: 'bold', color: hc, align: 'right' });
    if (priced) { text(L.unitPrice.toUpperCase(), cols.u, ty, 7, { w: 'bold', color: hc, align: 'right' }); text(L.amount.toUpperCase(), cols.a - 3, ty, 7, { w: 'bold', color: hc, align: 'right' }); }
    if (tpl.table === 'underline') hline(ML, ML + CW, y - hh + 5, accent, 1); if (tpl.table === 'plain') hline(ML, ML + CW, y - hh + 5, INK, 0.8);
    y -= hh + 3;
  };
  const itemsTable = () => {
    tableHead();
    input.lines.forEach((l, idx) => {
      const dl = ink.wrap(l.description, fs, descW, 'regular'); const det = l.detail ? ink.wrap(l.detail, fs - 1.2, descW) : [];
      const rh = dl.length * lh + det.length * (lh - 1.4) + 6;
      if (y - rh < BOTTOM + 8) { newPage(); tableHead(); }
      const top = y;
      if (tpl.table === 'zebra' && idx % 2 === 0) rect(ML, top - rh + 3.6, CW, rh, { fill: TINT });
      if (tpl.table === 'grid') { rect(ML, top - rh + 3.6, CW, rh, { stroke: RULE, sw: 0.5 }); }
      let ty = top - 6.4;
      text(String(idx + 1), cols.n + 3, ty, fs - 0.6, { color: FAINT });
      let dy = ty; for (const s of dl) { text(s, cols.d, dy, fs); dy -= lh; }
      for (const s of det) { text(s, cols.d, dy + 1, fs - 1.2, { color: FAINT }); dy -= lh - 1.4; }
      text(`${fmtQty(l.qty)}${l.unit ? ' ' + l.unit : ''}`, qtyRight, ty, fs, { align: 'right' });
      if (priced) { text(money(l.unitMinor), cols.u, ty, fs, { align: 'right' }); text(money(lineTotal(l)), cols.a - 3, ty, fs, { w: 'bold', align: 'right' }); }
      if (tpl.table === 'underline' || tpl.table === 'plain' || tpl.table === 'zebra') hline(ML, ML + CW, top - rh + 3.6, RULE, 0.4);
      y = top - rh;
    });
    y -= 6;
  };

  /* ---------- totals ---------- */
  const totalsBlock = () => {
    const rows: { k: string; v: string; strong?: boolean; tone?: 'neg' }[] = [{ k: L.subtotal, v: money(T.subtotal) }];
    if (T.discount) rows.push({ k: input.discount?.type === 'percent' ? `${L.discount} (${input.discount.value}%)` : L.discount, v: `-${money(T.discount)}`, tone: 'neg' });
    if (input.tax && input.tax.ratePct > 0) rows.push({ k: `${input.tax.label} (${input.tax.ratePct}%${input.tax.inclusive ? ` ${L.inclTax}` : ''})`, v: money(T.tax) });
    const totalLabel = input.kind === 'credit_note' ? L.creditTotal : input.kind === 'payment_voucher' ? L.amountPaid : L.total;
    const settled = ['receipt', 'donation_receipt', 'fee_receipt'].includes(input.kind);
    const showAmountBox = tpl.amountBox && settled;
    rows.push({ k: totalLabel, v: money(T.total), strong: true });
    if (T.paid > 0 && !settled && input.kind !== 'payment_voucher') { rows.push({ k: L.paid, v: `-${money(T.paid)}` }); rows.push({ k: L.balanceDue, v: money(T.balance), strong: true }); }
    if (settled && T.balance > 0) rows.push({ k: L.balanceOutstanding, v: money(T.balance), strong: true });
    const bw = tpl.totals === 'band' ? CW * 0.62 : CW * 0.5; const bx = ML + CW - bw;
    const need = rows.length * 15 + 14 + (showAmountBox ? 40 : 0);
    ensure(need);
    if (showAmountBox) {
      rect(ML, y - 30, CW, 34, { fill: tpl.header === 'bar' || tpl.totals === 'band' ? accent : TINT, stroke: accent, sw: 0.8 });
      const fg = tpl.header === 'bar' || tpl.totals === 'band' ? onAcc : INK;
      text(settled && T.balance <= 0 ? L.amountReceived.toUpperCase() : L.amountReceivedToDate.toUpperCase(), ML + 10, y - 17, 7.4, { w: 'bold', color: fg });
      text(money(T.paid), ML + CW - 10, y - 20, 15, { w: 'bold', color: fg, align: 'right' });
      y -= 44;
    }
    if (tpl.totals === 'box') rect(bx - 6, y - rows.length * 15 + 8, bw + 6, rows.length * 15 + 4, { stroke: accent, sw: 0.8 });
    rows.forEach((r, i) => {
      const last = r.strong && i === rows.length - 1 || (r.strong && (r.k === L.balanceDue || r.k === L.balanceOutstanding));
      if (tpl.totals === 'band' && r.strong && i === rows.length - 1) { rect(bx - 6, y - 5, bw + 6, 17, { fill: accent }); }
      const fg = tpl.totals === 'band' && r.strong && i === rows.length - 1 ? onAcc : r.tone === 'neg' ? '#9B1C1C' : INK;
      text(r.k, bx, y, last ? fs + 0.6 : fs, { w: r.strong ? 'bold' : 'regular', color: r.strong ? fg : r.tone === 'neg' ? fg : SOFT });
      text(r.v, ML + CW - 3, y, last ? fs + 1.6 : fs, { w: r.strong ? 'bold' : 'regular', color: fg, align: 'right' });
      y -= 15;
    });
    y -= 4;
    const spoken = info.shows.words && T.total > 0 ? amountInWordsFor(settled && T.paid > 0 ? T.paid : T.total, cur, lang) : null;
    if (spoken) {
      const wl = ink.wrap(`${spoken}.`, fs - 0.6, CW - 76);
      ensure(wl.length * (lh - 0.6) + 8);
      text(L.inWords.toUpperCase(), ML, y, 6.8, { w: 'bold', color: accentText });
      let wy = y; for (const s of wl) { text(s, ML + Math.max(50, ink.width(L.inWords.toUpperCase(), 6.8, 'bold') + 8), wy, fs - 0.6, { color: SOFT }); wy -= lh - 0.6; }
      y = wy - 4;
    }
  };

  const paymentBlock = () => {
    const p = input.payment; const rows: string[] = [];
    if (info.shows.payment && (p?.method || p?.reference)) { if (p?.method) rows.push(`${L.paymentMethod}: ${p.method}`); if (p?.reference) rows.push(`${L.paymentReference}: ${p.reference}`); }
    if (info.shows.bank && input.bankLines?.length) rows.push(...input.bankLines);
    if (!rows.length) return;
    const title = info.shows.bank && input.bankLines?.length ? L.paymentDetails.toUpperCase() : L.payment.toUpperCase();
    const lines = rows.flatMap((r) => ink.wrap(r, fs - 0.4, CW - 16));
    const h = lines.length * (lh - 0.4) + 20; ensure(h);
    rect(ML, y - h + 8, CW, h, { fill: TINT });
    text(title, ML + 8, y - 4, 6.8, { w: 'bold', color: accentText });
    let yy = y - 15; for (const l of lines) { text(l, ML + 8, yy, fs - 0.4, { color: INK }); yy -= lh - 0.4; }
    y -= h + 4;
  };

  const notesBlock = () => {
    for (const [label, body] of [[L.notes.toUpperCase(), input.notes], [L.terms.toUpperCase(), input.terms]] as const) {
      if (!body?.trim()) continue;
      const wl = ink.wrap(body, fs - 0.8, CW); ensure(wl.length * (lh - 1) + 14);
      text(label, ML, y, 6.8, { w: 'bold', color: accentText }); y -= 10;
      for (const s of wl) { text(s, ML, y, fs - 0.8, { color: SOFT }); y -= lh - 1; }
      y -= 5;
    }
  };

  const signatureBlock = () => {
    if (!info.shows.signature) return;
    const s = input.signatory ?? {}; ensure(46); y -= 16;
    const lw = (CW - 24) / 2;
    const frame = tpl.signatureFrame;
    for (let i = 0; i < 2; i++) {
      const x = ML + i * (lw + 24);
      if (frame) rect(x, y - 6, lw, 48, { stroke: RULE, sw: 0.6 }); else hline(x, x + lw, y, INK, 0.6);
      const label = i === 0 ? (s.label ?? (['receipt', 'donation_receipt', 'fee_receipt', 'payment_voucher'].includes(input.kind) ? L.receivedBy : input.kind === 'delivery_note' ? L.receivedByClient : L.authorisedSignature)) : L.date;
      text(label, x + (frame ? 4 : 0), y - (frame ? 1 : 9), 6.8, { color: FAINT });
      if (i === 0 && (s.name || s.title)) text([s.name, s.title].filter(Boolean).join(', '), x + (frame ? 4 : 0), y - (frame ? 34 : 19), 7.6, { w: 'bold' });
    }
    y -= 46;
  };

  /* ---------- statement ---------- */
  const statement = () => {
    const rows = input.statementRows!;
    let run = 0; const balances = rows.map((r) => (run += r.debitMinor - r.creditMinor));
    const wBal = Math.max(ink.width(L.balance.toUpperCase(), 7, 'bold'), ...balances.map((b) => ink.width(money(b), fs, 'bold'))) + 10;
    const wCr = Math.max(ink.width(L.credit.toUpperCase(), 7, 'bold'), ...rows.map((r) => (r.creditMinor ? ink.width(money(r.creditMinor), fs) : 0))) + 10;
    const wDb = Math.max(ink.width(L.debit.toUpperCase(), 7, 'bold'), ...rows.map((r) => (r.debitMinor ? ink.width(money(r.debitMinor), fs) : 0))) + 10;
    const c = { d: ML, t: ML + 52, bal: ML + CW, cr: ML + CW - wBal, db: ML + CW - wBal - wCr };
    const head = () => {
      const hh = 17; if (tpl.table === 'filled') rect(ML, y - hh + 5, CW, hh, { fill: accent });
      const hc = tpl.table === 'filled' ? onAcc : accentText;
      text(L.date.toUpperCase(), c.d + 2, y - 6.5, 7, { w: 'bold', color: hc }); text(L.description.toUpperCase(), c.t, y - 6.5, 7, { w: 'bold', color: hc });
      text(L.debit.toUpperCase(), c.db, y - 6.5, 7, { w: 'bold', color: hc, align: 'right' }); text(L.credit.toUpperCase(), c.cr, y - 6.5, 7, { w: 'bold', color: hc, align: 'right' }); text(L.balance.toUpperCase(), c.bal - 2, y - 6.5, 7, { w: 'bold', color: hc, align: 'right' });
      if (tpl.table !== 'filled') hline(ML, ML + CW, y - hh + 5, accent, 1); y -= hh + 3;
    };
    head(); let bal = 0;
    rows.forEach((r, idx) => {
      bal += r.debitMinor - r.creditMinor; const dl = ink.wrap(r.description, fs, c.db - wDb - c.t - 4); const rh = dl.length * lh + 5;
      if (y - rh < BOTTOM + 8) { newPage(); head(); }
      if (tpl.table === 'zebra' && idx % 2 === 0) rect(ML, y - rh + 3.6, CW, rh, { fill: TINT });
      const ty = y - 6.4; text(day(r.date), c.d + 2, ty, fs - 0.8, { color: SOFT });
      let dy = ty; for (const s of dl) { text(s, c.t, dy, fs); dy -= lh; }
      if (r.debitMinor) text(money(r.debitMinor), c.db, ty, fs, { align: 'right' }); if (r.creditMinor) text(money(r.creditMinor), c.cr, ty, fs, { align: 'right' });
      text(money(bal), c.bal - 2, ty, fs, { w: 'bold', align: 'right' }); hline(ML, ML + CW, y - rh + 3.6, RULE, 0.4); y -= rh;
    });
    y -= 8; ensure(40);
    rect(ML + CW * 0.45, y - 24, CW * 0.55, 30, { fill: tpl.totals === 'band' || tpl.header === 'bar' ? accent : TINT, stroke: accent, sw: 0.8 });
    const fg = tpl.totals === 'band' || tpl.header === 'bar' ? onAcc : INK;
    text((bal > 0 ? L.balanceDue : bal < 0 ? L.creditBalance : L.balance).toUpperCase(), ML + CW * 0.45 + 10, y - 13, 7.4, { w: 'bold', color: fg });
    text(money(Math.abs(bal)), ML + CW - 10, y - 15, 13, { w: 'bold', color: fg, align: 'right' }); y -= 38;
  };

  /* ---------- letter ---------- */
  const letter = () => {
    if (input.subject) { for (const s of ink.wrap(input.subject, fs + 1.4, CW, 'bold')) { text(s, ML, y, fs + 1.4, { w: 'bold' }); y -= lh + 2; } y -= 4; }
    for (const para of input.body ?? []) {
      if (!para.trim()) continue;
      for (const s of ink.wrap(para, fs + 0.4, CW)) { ensure(lh + 4); text(s, ML, y, fs + 0.4); y -= lh + 1.4; }
      y -= 6;
    }
    y -= 6;
  };

  /* ---------- key facts (offer terms, patient particulars, programme details) ---------- */
  const factsBlock = () => {
    const rows = (input.facts ?? []).filter((f) => f.label.trim() && f.value.trim());
    if (!rows.length) return;
    const lw = Math.min(120, Math.max(...rows.map((r) => ink.width(r.label, fs - 0.4, 'bold'))) + 14);
    for (const r of rows) {
      const vl = ink.wrap(r.value, fs, CW - lw - 8); const rh = vl.length * lh + 4;
      ensure(rh + 4);
      text(r.label, ML, y, fs - 0.4, { w: 'bold', color: accentText });
      let vy = y; for (const l of vl) { text(l, ML + lw, vy, fs); vy -= lh; }
      y -= rh; hline(ML, ML + CW, y + 6.5, RULE, 0.4);
    }
    y -= 8;
  };

  /* ---------- transcript ---------- */
  const transcript = () => {
    const tr = input.transcript!; const st = transcriptStats(tr.terms);
    const wC = 46, wCr = 48, wG = 40, wP = 46; const xT = ML + wC + 4; const xP = ML + CW, xG = xP - wP, xCr = xG - wG, xTitleEnd = xCr - wCr - 4;   // xG and xCr are the right edges of those columns
    const head = () => {
      const hh = 16; if (tpl.table === 'filled') rect(ML, y - hh + 5, CW, hh, { fill: accent }); if (tpl.table === 'grid') rect(ML, y - hh + 5, CW, hh, { fill: TINT, stroke: accent, sw: 0.7 });
      const hc = tpl.table === 'filled' ? onAcc : tpl.table === 'plain' ? SOFT : accentText; const ty = y - 6;
      text(L.courseCode.toUpperCase(), ML + 2, ty, 6.8, { w: 'bold', color: hc }); text(L.courseTitle.toUpperCase(), xT, ty, 6.8, { w: 'bold', color: hc });
      text(L.credits.toUpperCase(), xCr - 4, ty, 6.8, { w: 'bold', color: hc, align: 'right' }); text(L.grade.toUpperCase(), xG - 4, ty, 6.8, { w: 'bold', color: hc, align: 'right' }); text(L.points.toUpperCase(), xP - 2, ty, 6.8, { w: 'bold', color: hc, align: 'right' });
      if (tpl.table === 'underline') hline(ML, ML + CW, y - hh + 5, accent, 1); if (tpl.table === 'plain') hline(ML, ML + CW, y - hh + 5, INK, 0.8);
      y -= hh + 2;
    };
    tr.terms.forEach((t, ti) => {
      if (!t.courses.length) return;
      ensure(16 + 16 + 16); text(t.name, ML, y, fs + 0.4, { w: 'bold', color: accentText }); y -= 11; head();
      t.courses.forEach((c, idx) => {
        const dl = ink.wrap(c.title, fs, xTitleEnd - xT); const rh = dl.length * lh + 3;
        if (y - rh < BOTTOM + 8) { newPage(); head(); }
        if (tpl.table === 'zebra' && idx % 2 === 0) rect(ML, y - rh + 3.2, CW, rh, { fill: TINT });
        if (tpl.table === 'grid') rect(ML, y - rh + 3.2, CW, rh, { stroke: RULE, sw: 0.5 });
        const ty = y - 6; text(c.code, ML + 2, ty, fs - 0.6, { color: SOFT }); let dy = ty; for (const l of dl) { text(l, xT, dy, fs); dy -= lh; }
        text(fmtQty(c.credits), xCr - 4, ty, fs, { align: 'right' }); text(c.grade, xG - 4, ty, fs, { w: 'bold', align: 'right' }); text(c.points.toFixed(2), xP - 2, ty, fs, { align: 'right' });
        hline(ML, ML + CW, y - rh + 3.2, RULE, 0.4); y -= rh;
      });
      ensure(18); text(`${L.totalCredits}: ${fmtQty(st.perTerm[ti].credits)}      ${L.termGpa}: ${st.perTerm[ti].gpa.toFixed(2)}`, xP - 2, y - 5, fs - 0.4, { w: 'bold', align: 'right' }); y -= 20;
    });
    ensure(40);
    rect(ML + CW * 0.45, y - 24, CW * 0.55, 30, { fill: tpl.header === 'bar' ? accent : TINT, stroke: accent, sw: 0.8 });
    const fg = tpl.header === 'bar' ? onAcc : INK;
    text(`${L.totalCredits.toUpperCase()}  ${fmtQty(st.credits)}`, ML + CW * 0.45 + 10, y - 10, 7, { w: 'bold', color: fg });
    text(L.cgpa.toUpperCase(), ML + CW * 0.45 + 10, y - 20, 7.4, { w: 'bold', color: fg }); text(st.cgpa.toFixed(2), ML + CW - 10, y - 17, 14, { w: 'bold', color: fg, align: 'right' }); y -= 38;
    if (tr.gradingKey?.trim()) {
      const wl = ink.wrap(tr.gradingKey, fs - 1, CW); ensure(wl.length * (lh - 1.4) + 14);
      text(L.gradingKey.toUpperCase(), ML, y, 6.8, { w: 'bold', color: accentText }); y -= 10; for (const l of wl) { text(l, ML, y, fs - 1, { color: SOFT }); y -= lh - 1.4; } y -= 6;
    }
  };

  /* ---------- certificate (landscape or portrait A4) ---------- */
  const certificate = () => {
    const c = input.certificate!; const fr = tpl.frame ?? 'double';
    const isPortrait = !landscape;
    addPage();
    const inset = fr === 'band' ? 30 : 20;
    if (fr === 'double') { rect(18, 18, W - 36, H - 36, { stroke: accent, sw: 2.2 }); rect(25, 25, W - 50, H - 50, { stroke: accent, sw: 0.6 }); }
    if (fr === 'thin') rect(20, 20, W - 40, H - 40, { stroke: accent, sw: 0.9 });
    if (fr === 'seal') { rect(18, 18, W - 36, H - 36, { stroke: accent, sw: 1.4 }); rect(23, 23, W - 46, H - 46, { stroke: accent, sw: 0.5 }); }
    if (fr === 'band') { rect(0, 0, 18, H, { fill: accent }); rect(24, 18, W - 42, H - 36, { stroke: accent, sw: 0.6 }); }
    if (fr === 'corners') {
      const L1 = 46, t = 2.6, m = 18; const arm = (x: number, yy: number, dx: number, dy: number) => { page.drawLine({ start: { x, y: yy }, end: { x: x + dx * L1, y: yy }, thickness: t, color: col(accent) }); page.drawLine({ start: { x, y: yy }, end: { x, y: yy + dy * L1 }, thickness: t, color: col(accent) }); };
      arm(m, m, 1, 1); arm(W - m, m, -1, 1); arm(m, H - m, 1, -1); arm(W - m, H - m, -1, -1); rect(m + 8, m + 8, W - 2 * m - 16, H - 2 * m - 16, { stroke: accent, sw: 0.4 });
    }
    const cx = (fr === 'band' ? W / 2 + 10 : W / 2); const innerW = W - inset * 2 - (isPortrait ? 44 : 60) - (fr === 'band' ? 10 : 0);
    const logoSize = isPortrait ? 46 : 34;
    let yy = H - (isPortrait ? 72 : 42); const mw = mark(cx - logoSize / 2, yy, logoSize, 'accent'); void mw; yy -= logoSize + (isPortrait ? 24 : 15);
    text(input.issuer.name, cx, yy, isPortrait ? 12.5 : 11, { w: 'bold', align: 'center' }); yy -= isPortrait ? 40 : 25;
    const title = kt.title.toUpperCase(); text(title, cx, yy, fitSize(title, isPortrait ? 24 : 25, innerW), { w: 'bold', color: accentText, align: 'center' }); yy -= isPortrait ? 28 : 19;
    text(c.lead?.trim() || L.certifies, cx, yy, isPortrait ? 10.5 : 9, { color: SOFT, align: 'center' }); yy -= isPortrait ? 38 : 25;
    const nm = input.client.name; text(nm, cx, yy, fitSize(nm, isPortrait ? 23 : 22, innerW), { w: 'bold', align: 'center' }); const nw = Math.min(innerW, ink.width(nm, fitSize(nm, isPortrait ? 23 : 22, innerW), 'bold') + 40);
    hline(cx - nw / 2, cx + nw / 2, yy - 8, accent, 0.8); yy -= isPortrait ? 36 : 26;
    for (const l of ink.wrap(c.title, isPortrait ? 13 : 12.5, innerW, 'bold')) { text(l, cx, yy, isPortrait ? 13 : 12.5, { w: 'bold', align: 'center' }); yy -= isPortrait ? 18 : 16; }
    if (c.detail?.trim()) { yy -= isPortrait ? 8 : 2; for (const l of ink.wrap(c.detail, isPortrait ? 9.5 : 9, innerW)) { text(l, cx, yy, isPortrait ? 9.5 : 9, { color: SOFT, align: 'center' }); yy -= isPortrait ? 13 : 12; } }
    /* signatories along the foot, with an optional seal between or beside them */
    const sigs = c.signatories.filter((x) => x.name?.trim() || x.title?.trim()).slice(0, 3);
    const baseY = isPortrait ? 112 : 74; const left = inset + (isPortrait ? 24 : 34) + (fr === 'band' ? 10 : 0), right = W - inset - (isPortrait ? 24 : 34); const slot = (right - left) / Math.max(sigs.length, 1);
    sigs.forEach((sg, i) => {
      const single = sigs.length === 1;   // a lone signatory sits to the right so the seal keeps the centre
      const x0 = single ? right - 170 : left + i * slot + 8, x1 = single ? right : left + (i + 1) * slot - 8; const mid = (x0 + x1) / 2;
      hline(x0, x1, baseY, INK, 0.6); text(sg.name ?? '', mid, baseY - 11, 8.6, { w: 'bold', align: 'center' });
      if (sg.title) { let ty = baseY - 21; for (const l of ink.wrap(sg.title, 7.4, x1 - x0).slice(0, 2)) { text(l, mid, ty, 7.4, { color: SOFT, align: 'center' }); ty -= 9; } }
    });
    if (fr === 'seal' || c.seal?.trim()) {
      const sx = cx, sy = isPortrait ? 176 : 92; const r = isPortrait ? 28 : 25;
      page.drawCircle({ x: sx, y: sy, size: r, borderColor: col(accent), borderWidth: 1.4 }); page.drawCircle({ x: sx, y: sy, size: r - 4.5, borderColor: col(accent), borderWidth: 0.5 });
      const st = (c.seal?.trim() || input.issuer.monogram || input.issuer.name).slice(0, 24); const sl = ink.wrap(st, 6, (r - 6) * 1.8, 'bold').slice(0, 3);
      let sy2 = sy + (sl.length - 1) * 3.6 - 2; for (const l of sl) { text(l, sx, sy2, 6, { w: 'bold', color: accentText, align: 'center' }); sy2 -= 7.2; }
    }
    text(`${kt.dateLabel}: ${day(input.issueDate)}`, inset + 28 + (fr === 'band' ? 10 : 0), 34, 7.4, { color: FAINT });
    text(`${kt.numberLabel} ${input.number}`, W - inset - 28, 34, 7.4, { color: FAINT, align: 'right' });
  };

  /* ---------- payslip: earnings and deductions side by side, with computed totals ---------- */
  const payslip = () => {
    const ps = input.payslip!; const t = payslipTotals(ps); const gap = 18; const cw = (CW - gap) / 2;
    const col2 = (title: string, items: typeof ps.earnings, x: number) => {
      let yy = y; const hh = 16;
      if (tpl.table === 'filled') rect(x, yy - hh + 5, cw, hh, { fill: accent }); if (tpl.table === 'grid') rect(x, yy - hh + 5, cw, hh, { fill: TINT, stroke: accent, sw: 0.7 });
      text(title.toUpperCase(), x + 2, yy - 6, 6.8, { w: 'bold', color: tpl.table === 'filled' ? onAcc : tpl.table === 'plain' ? SOFT : accentText });
      if (tpl.table === 'underline') hline(x, x + cw, yy - hh + 5, accent, 1); if (tpl.table === 'plain') hline(x, x + cw, yy - hh + 5, INK, 0.8);
      yy -= hh + 2;
      for (const it of items.filter((i) => i.label.trim())) {
        const dl = ink.wrap(it.label, fs, cw - 80); const rh = dl.length * lh + 3; let dy = yy - 6;
        for (const l of dl) { text(l, x + 2, dy, fs); dy -= lh; }
        text(money(it.amountMinor), x + cw - 2, yy - 6, fs, { align: 'right' }); hline(x, x + cw, yy - rh + 3.2, RULE, 0.4); yy -= rh;
      }
      return yy;
    };
    ensure(120);
    const yE = col2(L.earnings, ps.earnings, ML); const yD = col2(L.deductions, ps.deductions, ML + cw + gap); y = Math.min(yE, yD) - 4;
    const row = (label: string, amt: number, x: number) => { text(label, x + 2, y - 6, fs - 0.2, { w: 'bold' }); text(money(amt), x + cw - 2, y - 6, fs, { w: 'bold', align: 'right' }); };
    row(L.grossPay, t.gross, ML); row(L.totalDeductions, t.deductions, ML + cw + gap); y -= 22;
    ensure(40);
    rect(ML + CW * 0.45, y - 24, CW * 0.55, 30, { fill: tpl.header === 'bar' ? accent : TINT, stroke: accent, sw: 0.8 });
    const fg = tpl.header === 'bar' ? onAcc : INK;
    text(L.netPay.toUpperCase(), ML + CW * 0.45 + 10, y - 13, 7.4, { w: 'bold', color: fg }); text(money(t.net), ML + CW - 10, y - 15, 13, { w: 'bold', color: fg, align: 'right' }); y -= 38;
    const words = amountInWordsFor(t.net, cur, lang);
    if (words) { const wl = ink.wrap(words, fs, CW - 60); ensure(wl.length * lh + 6); text(L.inWords.toUpperCase(), ML, y, 6.8, { w: 'bold', color: accentText }); wl.forEach((l, i) => text(l, ML + 54, y - i * lh, fs)); y -= wl.length * lh + 8; }
  };

  /* ---------- approval lines under a form ---------- */
  const signoffsBlock = () => {
    const so = (input.signoffs ?? []).filter((x) => x.label.trim()); if (!so.length) return;
    const lw = (CW - 24) / 2; ensure(46); y -= 10;
    so.forEach((sg, i) => {
      const col = i % 2; if (col === 0 && i > 0) { y -= 50; ensure(46); }
      const x = ML + col * (lw + 24); hline(x, x + lw, y, INK, 0.6); text(sg.label, x, y - 9, 6.8, { color: FAINT }); if (sg.name?.trim()) text(sg.name, x, y - 19, 7.6, { w: 'bold' });
      if (col === 1 || i === so.length - 1) { /* row complete */ }
    });
    y -= 36;
  };

  /* ---------- electronic signature stamp: who, when, and a fingerprint of the content. Not a certified digital signature. ---------- */
  const esignStamp = async (atX: number, atTop: number) => {
    const e = input.esign; if (!e) return;
    const w = 196, h = e.image ? 62 : 40; const fp = e.fingerprint.slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
    const when = new Date(e.at); const date = Number.isNaN(when.getTime()) ? e.at : day(when.toISOString().slice(0, 10));
    rect(atX, atTop - h, w, h, { stroke: accent, sw: 0.8 });
    let ty = atTop - 10;
    text(L.signedElectronically.toUpperCase(), atX + 6, ty, 6.2, { w: 'bold', color: accentText }); ty -= 3;
    if (e.image) { try { const img = e.image.type === 'png' ? await pdf.embedPng(e.image.bytes) : await pdf.embedJpg(e.image.bytes); const k = Math.min(110 / img.width, 24 / img.height); page.drawImage(img, { x: atX + 6, y: ty - img.height * k - 1, width: img.width * k, height: img.height * k }); ty -= 25; } catch { /* the stamp still stands without the image */ } }
    ty -= 8; text([e.name, e.title].filter(Boolean).join(', '), atX + 6, ty, 7.4, { w: 'bold' }); ty -= 9;
    text(`${date}  ·  ${fp}`, atX + 6, ty, 6.4, { color: SOFT });
  };

  /* ---------- compose ---------- */
  if (info.family === 'certificate') certificate();
  else { newPage(true); partyAndMeta(); }
  if (info.family === 'certificate') { /* drawn above */ }
  else if (info.family === 'transcript') { factsBlock(); transcript(); signatureBlock(); notesBlock(); }
  else if (info.family === 'items') { itemsTable(); if (priced) totalsBlock(); paymentBlock(); notesBlock(); signatureBlock(); }
  else if (info.family === 'statement') { statement(); notesBlock(); }
  else { factsBlock(); if (input.payslip) payslip(); if (input.body?.some((b) => b.trim())) letter(); signoffsBlock(); signatureBlock(); notesBlock(); }
  if (input.esign) {
    if (info.family === 'certificate') await esignStamp(40, input.esign.image ? 172 : 150);
    else { const sh = input.esign.image ? 62 : 40; ensure(sh + 24); y -= 10; await esignStamp(ML, y); y -= sh + 6; }
  }

  /* ---------- paid stamp ---------- */
  if (tpl.stamp && priced && T.total > 0 && T.balance <= 0) {
    const p0 = pages[0]; const f = ink.faces.bold[0].font; const s = 54; const w = f.widthOfTextAtSize(L.paidStamp.toUpperCase(), s);
    p0.drawText(L.paidStamp.toUpperCase(), { x: W / 2 - w / 2 * Math.cos(0.45) + 12, y: H * 0.42, size: s, font: f, color: col('#0F5C4D'), opacity: 0.16, rotate: degrees(24) });
  }

  /* ---------- footers ---------- */
  const n = pages.length;
  pages.forEach((p, i) => {
    if (isCert) return;
    page = p; const fy = 26;
    if (tpl.footer === 'band') { rect(0, 0, W, 38, { fill: accent }); }
    else if (tpl.footer === 'rule') hline(ML, W - MR, fy + 12, RULE, 0.6);
    const fg = tpl.footer === 'band' ? onAcc : FAINT;
    const left = [input.issuer.name, input.issuer.email, input.issuer.phone].filter(Boolean).join('  |  ');
    text(left, ML, fy, 6.8, { color: fg });
    text(L.page(i + 1, n), W - MR, fy, 6.8, { color: fg, align: 'right' });
    if (input.footerNote?.trim()) text(input.footerNote.trim().slice(0, 140), W / 2, fy - 8.5, 6.3, { color: fg, align: 'center' });
  });
  if (K !== 1) for (const p of pages) p.pushOperators(popGraphicsState());

  return { bytes: await pdf.save(), pages: n };
}
