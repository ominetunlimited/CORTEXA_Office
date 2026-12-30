/* The PDF workbench: markup, signatures, images, form fields and page assembly, with undo. */
import { usePinchZoom } from '../usePinchZoom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { printPdfBytes } from '../print';
import SignaturePad from './SignaturePad';
import ExportPanel from './ExportPanel';
import { contextMenu, type MenuEntry } from '../../components/ContextMenu';
import { drawItem, loadImage, readMarkup, writeMarkup, type Item, type Tool } from './markup';
import { appendFiles, arrange } from './tools';
import { getPdfInfo, renderPdfPageToCanvas } from '../lib/pdfEngine';

interface State { base: Uint8Array; items: Item[] }
const TOOLS: [Tool, string][] = [['select', 'Select'], ['pen', 'Pen'], ['highlight', 'Highlight'], ['underline', 'Underline'], ['strike', 'Strikethrough'], ['rect', 'Box'], ['ellipse', 'Oval'], ['line', 'Line'], ['arrow', 'Arrow'], ['text', 'Text box'], ['note', 'Note'], ['image', 'Image'], ['field', 'Form field'], ['check', 'Checkbox']];
const uid = () => Math.random().toString(36).slice(2, 10);

function Thumb({ bytes, page }: { bytes: Uint8Array; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { void renderPdfPageToCanvas(bytes.slice(), page, ref.current!, 0.22).catch(() => {}); }, [bytes, page]);
  return <canvas ref={ref} className="office-pdf-page w-full h-auto bg-white" />;
}

export default function PdfStudio({ bytes, title, onSave, onClose, onEditText, onClassic }: { bytes: Uint8Array; title: string; onSave: (bytes: Uint8Array) => Promise<void>; onClose: () => void; onEditText: () => void; onClassic: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [history, setHistory] = useState<State[]>([]);
  const [future, setFuture] = useState<State[]>([]);
  const [dirty, setDirty] = useState(false);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(1);
  const [zoom, setZoom] = useState(100);
  const zoomNow = useRef(zoom); zoomNow.current = zoom;
  const pinch = usePinchZoom({
    value: () => zoomNow.current / 100,
    preview: (z) => { const el = sheet.current; if (el) { el.style.width = `${z * 100}%`; el.style.maxWidth = z <= 1 ? `${900 * z}px` : 'none'; } },
    commit: (z) => setZoom(Math.round(z * 100)),
    content: () => sheet.current,
    min: 0.4, max: 2.4,
  });
  const sheet = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState('#d11a2a');
  const [width, setWidth] = useState(2);
  const [size, setSize] = useState(14);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Item | null>(null);
  const [panel, setPanel] = useState(() => window.innerWidth >= 768);
  const [signing, setSigning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [busy, setBusy] = useState('Opening…');
  const [box, setBox] = useState({ w: 595, h: 842 });
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ mode: 'draw' | 'move' | 'size'; x: number; y: number; item: Item; before: State; raw: [number, number][] } | null>(null);
  const dragged = useRef<number | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const pressed = useRef<[number, number] | null>(null); // where on the page a menu was asked for
  const copied = useRef<Item | null>(null);
  const words = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    readMarkup(bytes).then(async (r) => {
      await Promise.all(r.items.filter((i) => i.src).map((i) => loadImage(i.src!)));
      if (live) { setState(r); setBusy(''); }
    }).catch((e) => live && setBusy(`This PDF could not be opened: ${(e as Error).message ?? e}`));
    return () => { live = false; };
  }, [bytes]);

  useEffect(() => {
    if (!state) return;
    let live = true;
    (async () => {
      const total = (await getPdfInfo(state.base.slice())).pageCount;
      const off = document.createElement('canvas');
      await renderPdfPageToCanvas(state.base.slice(), Math.min(page, total), off, 2);
      if (!live) return;
      const el = under.current!; el.width = off.width; el.height = off.height; el.getContext('2d')!.drawImage(off, 0, 0);
      setCount(total); setBox({ w: off.width / 2, h: off.height / 2 });
    })().catch(() => live && setBusy('This page could not be drawn.'));
    return () => { live = false; };
  }, [state?.base, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (state?.items ?? []).filter((i) => i.page === page), [state, page]);
  useEffect(() => {
    const el = over.current; if (!el) return;
    el.width = box.w * 2; el.height = box.h * 2;
    const ctx = el.getContext('2d')!; ctx.scale(2, 2);
    [...items, ...(draft ? [draft] : [])].forEach((i) => drawItem(ctx, i));
  }, [items, draft, box]);

  /** Every change goes through here so that it can be undone. */
  const commit = useCallback((next: State, previous?: State) => {
    const before = previous ?? state!;
    setHistory((h) => [...h.slice(-29), before]); setFuture([]); setState(next); setDirty(true);
  }, [state]);
  const undo = () => { const last = history[history.length - 1]; if (!last || !state) return; setHistory(history.slice(0, -1)); setFuture([state, ...future]); setState(last); setSelected(null); setDirty(true); };
  const redo = () => { const next = future[0]; if (!next || !state) return; setFuture(future.slice(1)); setHistory([...history, state]); setState(next); setSelected(null); setDirty(true); };
  const add = (item: Item) => { commit({ base: state!.base, items: [...state!.items, item] }); setSelected(item.id); };
  const change = (id: string, patch: Partial<Item>) => commit({ base: state!.base, items: state!.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const remove = () => { if (!selected) return; commit({ base: state!.base, items: state!.items.filter((i) => i.id !== selected) }); setSelected(null); };
  const chosen = items.find((i) => i.id === selected) ?? null;

  const point = (e: React.PointerEvent) => { const r = over.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * box.w, ((e.clientY - r.top) / r.height) * box.h] as [number, number]; };
  const blank = (type: Item['type'], x: number, y: number): Item => ({ id: uid(), page, type, x, y, w: 0, h: 0, color: type === 'highlight' ? '#ffd400' : color, width, size });

  const hitAt = (x: number, y: number) => [...items].reverse().find((i) => x >= i.x - 6 && x <= i.x + i.w + 6 && y >= i.y - 6 && y <= i.y + i.h + 6);
  const down = (e: React.PointerEvent) => {
    if (!e.isPrimary) { drag.current = null; return; } // a second finger means zooming, not drawing
    if (!state || e.button !== 0) return; // a right-click opens the menu; it never draws
    const [x, y] = point(e);
    if (tool === 'select') {
      const hit = hitAt(x, y);
      setSelected(hit?.id ?? null);
      if (hit) { const corner = Math.hypot(x - hit.x - hit.w, y - hit.y - hit.h) < 14; drag.current = { mode: corner ? 'size' : 'move', x, y, item: hit, before: state, raw: [] }; e.currentTarget.setPointerCapture(e.pointerId); }
      return;
    }
    if (tool === 'image') return;
    if (tool === 'text' || tool === 'note') { add({ ...blank(tool, x, y), w: tool === 'note' ? 160 : 220, h: tool === 'note' ? 80 : size * 1.6, text: tool === 'note' ? 'Note' : 'Text', color: tool === 'note' ? '#111111' : color }); setTool('select'); return; }
    drag.current = { mode: 'draw', x, y, item: blank(tool, x, y), before: state, raw: [[x, y]] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const [x, y] = point(e);
    if (d.mode === 'move') { setState({ base: d.before.base, items: d.before.items.map((i) => (i.id === d.item.id ? { ...i, x: d.item.x + x - d.x, y: d.item.y + y - d.y } : i)) }); return; }
    if (d.mode === 'size') { setState({ base: d.before.base, items: d.before.items.map((i) => (i.id === d.item.id ? { ...i, w: Math.max(12, d.item.w + x - d.x), h: Math.max(8, d.item.h + y - d.y) } : i)) }); return; }
    if (d.item.type === 'pen') d.raw.push([x, y]);
    const all: [number, number][] = d.item.type === 'pen' ? d.raw : [[d.x, d.y], [x, y]];
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const left = Math.min(...xs), top = Math.min(...ys), w = Math.max(1, Math.max(...xs) - left), h = Math.max(1, Math.max(...ys) - top);
    setDraft({ ...d.item, x: left, y: top, w, h, points: all.map(([px, py]) => [(px - left) / w, (py - top) / h]) });
  };
  const up = () => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    if (d.mode === 'draw') { if (draft && (draft.w > 3 || draft.h > 3)) commit({ base: d.before.base, items: [...d.before.items, draft] }, d.before); setDraft(null); }
    else if (state !== d.before) { setHistory((h) => [...h.slice(-29), d.before]); setFuture([]); setDirty(true); }
  };

  const placeImage = async (src: string, maxWidth: number) => {
    const img = await loadImage(src), w = Math.min(maxWidth, img.width, box.w * 0.8);
    add({ ...blank('image', (box.w - w) / 2, box.h * 0.6), w, h: (w * img.height) / img.width, src });
    setTool('select');
  };
  const pickImage = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const src = String(reader.result);
      if (chosen?.type === 'image') { const img = await loadImage(src); change(chosen.id, { src, h: (chosen.w * img.height) / img.width }); } // same width, new picture's own shape
      else await placeImage(src, 300);
    };
    reader.readAsDataURL(file);
  };

  /** `order` is the new sequence of old page numbers (0 for a blank page); marks travel with their pages. */
  const pages = async (order: number[], turns: Record<number, number> = {}, extra?: File[]) => {
    if (!state) return;
    setBusy('Updating pages…'); setSelected(null);
    try {
      let base = await arrange(state.base, order, turns);
      if (extra) base = await appendFiles(base, extra);
      const moved: Item[] = [];
      order.forEach((old, i) => state.items.filter((it) => it.page === old).forEach((it) => moved.push({ ...it, id: moved.some((m) => m.id === it.id) ? uid() : it.id, page: i + 1 })));
      commit({ base, items: moved });
      setPage((p) => Math.max(1, Math.min(p, order.length)));
      setBusy('');
    } catch (e) { setBusy(`Pages not changed: ${(e as Error).message ?? e}`); }
  };
  const order = Array.from({ length: count }, (_, i) => i + 1);
  const swap = (from: number, to: number) => { if (to < 0 || to >= count || from === to) return; const next = [...order]; const [p] = next.splice(from, 1); next.splice(to, 0, p); void pages(next); };

  const build = (flatten: boolean) => writeMarkup(state!.base, state!.items, flatten);
  const save = async () => {
    setBusy('Saving…');
    try { await onSave(await build(false)); setDirty(false); setBusy(''); }
    catch (e) { setBusy(`Not saved: ${(e as Error).message ?? e}`); }
  };
  const leave = (go: () => void) => { if (!dirty || window.confirm('Unsaved changes will be lost. Continue?')) go(); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (mod && k === 's') { e.preventDefault(); void save(); }
      else if (!typing && mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (!typing && mod && k === 'y') { e.preventDefault(); redo(); }
      else if (mod && k === 'p') { e.preventDefault(); void build(true).then(printPdfBytes); }
      else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom((z) => Math.min(240, z + 20)); }
      else if (mod && e.key === '-') { e.preventDefault(); setZoom((z) => Math.max(40, z - 20)); }
      else if (!typing && e.key === 'PageDown') { e.preventDefault(); setPage((p) => Math.min(count, p + 1)); setSelected(null); }
      else if (!typing && e.key === 'PageUp') { e.preventDefault(); setPage((p) => Math.max(1, p - 1)); setSelected(null); }
      else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) remove();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const deletePage = (n: number) => { if (window.confirm(`Delete page ${n}?`)) void pages(order.filter((x) => x !== n)); };
  const pageEntries = (i: number): MenuEntry[] => [
    `# Page ${i + 1}`,
    { label: 'Rotate page', onSelect: () => void pages(order, { [i]: 90 }) },
    { label: 'Insert blank page after', onSelect: () => { const n = [...order]; n.splice(i + 1, 0, 0); void pages(n); } },
    { label: 'Move page up', disabled: i === 0, onSelect: () => swap(i, i - 1) },
    { label: 'Move page down', disabled: i === count - 1, onSelect: () => swap(i, i + 1) },
    { label: 'Delete page', danger: true, disabled: count < 2, onSelect: () => deletePage(i + 1) },
  ];
  const put = (item: Item) => { add(item); setTool('select'); };
  const markEntries = (m: Item): MenuEntry[] => {
    const name = TOOLS.find(([t]) => t === m.type)?.[1] ?? 'Mark';
    const rest = state!.items.filter((i) => i.id !== m.id);
    return [
      `# ${name}`,
      (m.type === 'text' || m.type === 'note') && { label: 'Edit words', onSelect: () => window.setTimeout(() => words.current?.select()) },
      { label: 'Copy mark', onSelect: () => { copied.current = m; } },
      { label: 'Duplicate', onSelect: () => put({ ...m, id: uid(), x: Math.min(m.x + 16, box.w - m.w), y: Math.min(m.y + 16, box.h - m.h) }) },
      { label: 'Bring to front', onSelect: () => commit({ base: state!.base, items: [...rest, m] }) },
      { label: 'Send to back', onSelect: () => commit({ base: state!.base, items: [m, ...rest] }) },
      { label: 'Delete mark', hint: 'Del', danger: true, onSelect: () => { commit({ base: state!.base, items: rest }); setSelected(null); } },
    ];
  };
  const pageMenu = contextMenu(() => {
    if (!state || drag.current?.mode === 'draw') return null;
    const where = pressed.current;
    const hit = where ? hitAt(where[0], where[1]) : chosen;
    if (hit) { setSelected(hit.id); setTool('select'); drag.current = null; return markEntries(hit); }
    const [x, y] = where ?? [box.w / 3, box.h / 3];
    const inside = (m: Item): Item => ({ ...m, x: Math.max(0, Math.min(x, box.w - m.w)), y: Math.max(0, Math.min(y, box.h - m.h)) });
    return [
      { label: 'Add text box here', onSelect: () => put(inside({ ...blank('text', x, y), w: 220, h: size * 1.6, text: 'Text' })) },
      { label: 'Add note here', onSelect: () => put(inside({ ...blank('note', x, y), w: 160, h: 80, text: 'Note', color: '#111111' })) },
      !!copied.current && { label: 'Paste mark here', onSelect: () => put(inside({ ...copied.current!, id: uid(), page })) },
      '-',
      { label: 'Undo', hint: 'Ctrl+Z', disabled: !history.length, onSelect: undo },
      { label: 'Redo', hint: 'Ctrl+Y', disabled: !future.length, onSelect: redo },
      '-',
      ...pageEntries(page - 1),
    ];
  }, 'PDF actions');

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1.5 text-xs whitespace-nowrap">
        <button className="btn-primary btn-sm shrink-0" disabled={!state} onClick={() => void save()}>Save</button>
        <button className="btn-ghost btn-sm shrink-0" disabled={!history.length} onClick={undo}>Undo</button>
        <button className="btn-ghost btn-sm shrink-0" disabled={!future.length} onClick={redo}>Redo</button>
        <button className="btn-ghost btn-sm shrink-0" aria-pressed={panel} onClick={() => setPanel(!panel)}>Pages</button>
        <button className="btn-ghost btn-sm shrink-0" onClick={() => leave(onEditText)}>Edit text</button>
        <button className="btn-ghost btn-sm shrink-0" onClick={() => setSigning(true)}>Sign</button>
        <button className="btn-ghost btn-sm shrink-0" disabled={!state} onClick={() => setExporting(true)}>Protect and export</button>
        <button className="btn-ghost btn-sm shrink-0" title="Redaction, stamps, watermark, existing forms, search and compare" onClick={() => leave(onClassic)}>Redact and more</button>
        <button className="btn-ghost btn-sm shrink-0" onClick={() => leave(onClose)}>Done</button>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1.5 text-xs whitespace-nowrap" role="toolbar" aria-label="Markup tools">
        {TOOLS.map(([t, label]) => <button key={t} className={`btn-sm shrink-0 ${tool === t ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={tool === t} onClick={() => { setTool(t); setSelected(null); if (t === 'image') imageInput.current?.click(); }}>{label}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5 text-xs">
        <label>Colour <input type="color" value={chosen?.color ?? color} onChange={(e) => { setColor(e.target.value); if (chosen) change(chosen.id, { color: e.target.value }); }} /></label>
        <label>Line <input type="range" min={1} max={12} value={chosen?.width ?? width} onChange={(e) => { setWidth(+e.target.value); if (chosen) change(chosen.id, { width: +e.target.value }); }} /></label>
        <label>Text size <input type="number" min={6} max={72} className="input w-16" value={chosen?.size ?? size} onChange={(e) => { setSize(+e.target.value); if (chosen) change(chosen.id, { size: +e.target.value }); }} /></label>
        {chosen && (chosen.type === 'text' || chosen.type === 'note') && <textarea ref={words} aria-label="Words" rows={1} className="input min-w-0 flex-1" value={chosen.text ?? ''} onChange={(e) => change(chosen.id, { text: e.target.value, h: Math.max(chosen.h, chosen.size * 1.3 * e.target.value.split('\n').length + 4) })} />}
        {chosen?.type === 'image' && <button className="btn-ghost btn-sm" onClick={() => imageInput.current?.click()}>Replace image</button>}
        {chosen && <button className="btn-ghost btn-sm" onClick={remove}>Delete mark</button>}
        <span className="ml-auto" />
        <button className="btn-ghost btn-sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(40, z - 20))}>−</button><span>{zoom}%</span><button className="btn-ghost btn-sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(240, z + 20))}>+</button>
      </div>
      {busy && <p role="status" className="px-3 py-1 text-xs">{busy}</p>}
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Image file" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={addInput} type="file" accept=".pdf,image/*" multiple className="hidden" aria-label="Pages to insert" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void pages(order, {}, f); }} />
      <div className="relative flex min-h-0 flex-1">
        {panel && state && (
          <aside className="w-36 shrink-0 overflow-auto border-r border-line bg-card p-2 space-y-2 text-xs" aria-label="Pages">
            <button className="btn-ghost btn-sm w-full" onClick={() => addInput.current?.click()}>Insert file or photo</button>
            <button className="btn-ghost btn-sm w-full" onClick={() => { const n = [...order]; n.splice(page, 0, 0); void pages(n); }}>Insert blank page</button>
            {order.map((n, i) => (
              <div key={n} draggable onDragStart={() => { dragged.current = i; }} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragged.current !== null) swap(dragged.current, i); dragged.current = null; }}
                {...contextMenu(() => pageEntries(i), 'Page actions')}
                className={`rounded border p-1 ${page === n ? 'border-[#0B8CD0]' : 'border-line'}`}>
                <button className="block w-full" aria-label={`Page ${n}`} onClick={() => { setPage(n); setSelected(null); }}><Thumb bytes={state.base} page={n} /></button>
                <div className="flex items-center justify-between"><span>{n}</span>
                  <button aria-label={`Move page ${n} up`} onClick={() => swap(i, i - 1)}>↑</button>
                  <button aria-label={`Move page ${n} down`} onClick={() => swap(i, i + 1)}>↓</button>
                  <button aria-label={`Rotate page ${n}`} onClick={() => void pages(order, { [i]: 90 })}>⟳</button>
                  <button aria-label={`Delete page ${n}`} disabled={count < 2} onClick={() => deletePage(n)}>✕</button>
                </div>
              </div>
            ))}
          </aside>
        )}
        <div ref={pinch} className="min-w-0 flex-1 overflow-auto p-2">
          <div ref={sheet} {...pageMenu} tabIndex={0} aria-label={`Page ${page} of ${count}`}
            onPointerDownCapture={(e) => { pressed.current = point(e); }} onContextMenuCapture={(e) => { pressed.current = e.clientX ? point(e as unknown as React.PointerEvent) : null; }} onKeyDownCapture={() => { pressed.current = null; }}
            className="office-pdf-page relative mx-auto bg-white" style={{ WebkitTouchCallout: 'none', width: `${zoom}%`, maxWidth: zoom <= 100 ? 900 * (zoom / 100) : 'none' }}>
            <canvas ref={under} className="block h-auto w-full" />
            <canvas ref={over} data-testid="markup-layer" className="absolute inset-0 h-full w-full" style={{ cursor: tool === 'select' ? 'default' : 'crosshair', touchAction: tool === 'select' && !selected ? 'auto' : 'none' }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            {chosen && <div className="pointer-events-none absolute outline-2 outline-dashed outline-[#0B8CD0]" style={{ left: pct(chosen.x, box.w), top: pct(chosen.y, box.h), width: pct(chosen.w, box.w), height: pct(chosen.h, box.h) }}><span className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-full bg-[#0B8CD0]" /></div>}
          </div>
        </div>
      </div>
      {signing && <SignaturePad onClose={() => setSigning(false)} onDone={(png) => { setSigning(false); void placeImage(png, 200); }} />}
      {exporting && state && <ExportPanel title={title} build={build} onClose={() => setExporting(false)} />}
    </div>
  );
}
