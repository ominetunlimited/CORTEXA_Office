/* Real pages in CORTEXA Word. The document stays one piece of text; where a line, table row or block would run past
   the foot of a page, a spacer is drawn (never saved) holding that page's footer, the space between sheets and the
   next page's header. Nothing here changes the document. */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';

export interface PageSpec {
  /** off in web layout and with more than one column */
  on: boolean;
  pageHeight: number; top: number; bottom: number; left: number; right: number;
  header: string; footer: string; pageNumbers: boolean;
}
export interface PageState { pages: number; breaks: number[]; bodyHeight: number; lastFill: number }
export const PAGE_GAP = 24;

const key = new PluginKey<DecorationSet>('cortexaPages');
interface Break { pos: number; fill: number; row: boolean; cells: number; page: number }

/** header and footer heights as the editable bands really are, so the copies match them */
function bandHeight(sheet: HTMLElement, label: 'Header' | 'Footer') {
  const el = sheet.querySelector<HTMLElement>(`:scope > .cortexa-band[aria-label="${label}"]`);
  if (!el) return 0;
  const s = getComputedStyle(el);
  return el.offsetHeight + parseFloat(s.marginTop) + parseFloat(s.marginBottom);
}

function spacer(b: Break, spec: PageSpec, head: number, foot: number) {
  const gap = document.createElement('div');
  gap.className = 'cx-gap'; gap.contentEditable = 'false'; gap.setAttribute('aria-hidden', 'true');
  const part = (cls: string, height: number, html = '') => {
    const el = document.createElement('div'); el.className = cls; el.style.height = `${Math.max(0, height)}px`;
    if (html) el.innerHTML = html; gap.appendChild(el); return el;
  };
  part('cx-fill', b.fill);
  const f = part('cx-foot cortexa-band', foot + spec.bottom, spec.footer);
  if (spec.pageNumbers) { const n = document.createElement('span'); n.className = 'cx-num'; n.textContent = `Page ${b.page}`; n.style.bottom = `${Math.max(4, spec.bottom / 2 - 8)}px`; f.appendChild(n); }
  part('cx-between', PAGE_GAP);
  part('cx-head cortexa-band', spec.top + head, spec.header).style.paddingTop = `${spec.top}px`;
  if (!b.row) return gap;
  const tr = document.createElement('tr'); tr.className = 'cx-gap-row'; tr.contentEditable = 'false';
  const td = document.createElement('td'); td.colSpan = b.cells; td.appendChild(gap); tr.appendChild(td);
  return tr;
}

function measure(view: EditorView, spec: PageSpec, H: number) {
  const dom = view.dom as HTMLElement;
  const scale = dom.getBoundingClientRect().width / dom.offsetWidth || 1;
  const gaps = Array.from(dom.querySelectorAll<HTMLElement>('.cx-gap-row, .cx-gap:not(.cx-gap-row .cx-gap)')).map((g) => { const r = g.getBoundingClientRect(); return { top: r.top, h: r.height }; });
  const origin = dom.getBoundingClientRect().top;
  /* where something would be if no spacer had been drawn above it */
  const natural = (y: number) => (y - origin - gaps.reduce((sum, g) => (g.top < y - 1 ? sum + g.h : sum), 0)) / scale;
  const breaks: Break[] = [];
  let start = 0, lastBottom = 0;
  const cut = (pos: number, at: number, row = false, cells = 1) => {
    breaks.push({ pos, fill: Math.max(0, Math.round(H - (at - start))), row, cells, page: breaks.length + 1 });
    start = at;
  };
  let forced = false; // a page break was just passed

  const lines = (el: HTMLElement) => {
    const range = document.createRange(); range.selectNodeContents(el);
    const out: { top: number; bottom: number; rawTop: number }[] = [];
    for (const r of Array.from(range.getClientRects())) {
      if (!r.height || !r.width) continue;
      const top = natural(r.top), bottom = natural(r.bottom), prev = out[out.length - 1];
      if (prev && top < prev.bottom - 2) { prev.bottom = Math.max(prev.bottom, bottom); continue; }
      out.push({ top, bottom, rawTop: r.top });
    }
    return out;
  };
  /* first position on the line that starts at this height */
  const lineStart = (from: number, to: number, rawTop: number, height: number) => {
    let lo = from, hi = to;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (view.coordsAtPos(mid, 1).top >= rawTop - height / 2) hi = mid; else lo = mid + 1; }
    return lo;
  };

  const walk = (node: PmNode, pos: number) => {
    const el = view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return;
    const rect = el.getBoundingClientRect();
    let top = natural(rect.top), bottom = natural(rect.bottom);
    if (node.type.name === 'pageBreak') { lastBottom = bottom; forced = true; return; }
    if (forced) { cut(pos, Math.min(top, start + H)); forced = false; }
    if (bottom - start <= H + 1) { lastBottom = Math.max(lastBottom, bottom); return; }
    if (node.isTextblock) {
      const all = lines(el);
      all.forEach((line, i) => {
        if (line.bottom - start <= H + 1) return;
        if (i === 0) { if (top > start + 1) cut(pos, top); return; }
        if (line.top > start + 1) cut(lineStart(pos + 1, pos + node.nodeSize - 1, line.rawTop, (line.bottom - line.top) * scale), line.top);
      });
      lastBottom = Math.max(lastBottom, bottom); return;
    }
    if (node.type.name === 'table') {
      node.forEach((row, offset) => {
        const rowPos = pos + 1 + offset, tr = view.nodeDOM(rowPos);
        if (!(tr instanceof HTMLElement)) return;
        const r = tr.getBoundingClientRect(), t = natural(r.top), b = natural(r.bottom);
        if (b - start > H + 1 && t > start + 1) { if (offset === 0) cut(pos, top); else cut(rowPos, t, true, row.childCount); }
        lastBottom = Math.max(lastBottom, b);
      });
      return;
    }
    if (node.childCount && !node.isLeaf) { node.forEach((child, offset) => walk(child, pos + 1 + offset)); return; }
    if (top > start + 1) cut(pos, top);
    lastBottom = Math.max(lastBottom, bottom);
    /* taller than a page: it runs on, and counting starts again below it */
    if (bottom - start > H) { start = bottom; top = bottom; bottom = top; }
  };
  view.state.doc.forEach((node, offset) => walk(node, offset));
  if (forced) cut(view.state.doc.content.size, Math.min(lastBottom, start + H));
  /* the room left is measured from the foot of everything, margins included, so the last sheet is exact */
  const end = Math.max(lastBottom, natural(dom.getBoundingClientRect().bottom));
  return { breaks, lastFill: Math.max(0, Math.floor(H - (end - start))) };
}

export const Pagination = Extension.create<{ spec: () => PageSpec; onPages: (s: PageState) => void }>({
  name: 'cortexaPages',
  addOptions: () => ({ spec: () => ({ on: false, pageHeight: 0, top: 0, bottom: 0, left: 0, right: 0, header: '', footer: '', pageNumbers: false }), onPages: () => {} }),
  addProseMirrorPlugins() {
    const { spec, onPages } = this.options;
    return [new Plugin<DecorationSet>({
      key,
      state: { init: () => DecorationSet.empty, apply: (tr, set) => tr.getMeta(key) ?? set.map(tr.mapping, tr.doc) },
      props: { decorations: (state) => key.getState(state) },
      view: (view) => {
        let frame = 0, last = '', told = '', runs = 0;
        const run = () => {
          frame = 0;
          if (view.isDestroyed || !view.dom.offsetWidth) return;
          const s = spec();
          const sheet = view.dom.closest<HTMLElement>('.cortexa-word-shell');
          if (!sheet) return;
          const head = s.on ? bandHeight(sheet, 'Header') : 0, foot = s.on ? bandHeight(sheet, 'Footer') : 0;
          const H = s.pageHeight - s.top - s.bottom - head - foot;
          const { breaks, lastFill } = s.on && H > 80 ? measure(view, s, H) : { breaks: [] as Break[], lastFill: 0 };
          const sign = JSON.stringify([breaks, s, head, foot]);
          const state: PageState = { pages: breaks.length + 1, breaks: breaks.map((b) => b.pos), bodyHeight: H, lastFill };
          const report = JSON.stringify(state);
          if (report !== told) { told = report; onPages(state); }
          if (sign === last) return;
          last = sign;
          view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, breaks.map((b) =>
            Decoration.widget(b.pos, () => spacer(b, s, head, foot), { side: -1, key: `${b.pos}:${b.fill}:${b.row}:${b.page}:${s.header.length}:${s.footer.length}:${s.pageNumbers}:${head}:${foot}:${s.top}:${s.bottom}` }))))
            .setMeta('addToHistory', false));
          /* drawing the spacers can move what was measured: look again, but never chase it forever */
          if (runs++ < 4) later(); else runs = 0;
        };
        const later = () => { if (!frame) frame = requestAnimationFrame(run); };
        const changed = () => { runs = 0; later(); };
        const sizes = new ResizeObserver(changed); sizes.observe(view.dom);
        window.addEventListener('cortexa:repaginate', changed);
        void document.fonts?.ready.then(changed);
        changed();
        return {
          update: (v, before) => { if (!v.state.doc.eq(before.doc)) changed(); },
          destroy: () => { cancelAnimationFrame(frame); sizes.disconnect(); window.removeEventListener('cortexa:repaginate', changed); },
        };
      },
    })];
  },
});
