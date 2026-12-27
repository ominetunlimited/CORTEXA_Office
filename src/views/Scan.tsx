import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../lib/store';
import { PageHead, Modal, Field, Seg, Confirm } from '../components/ui';
import { SECURITY_LEVELS, type SecurityLevel } from '../lib/types';
import { cx } from '../lib/utils';
import { IcCamera, IcCrop, IcRotateCw, IcRotateCcw, IcPageSize, IcFilters, IcTrash, IcRetake, IcFlipH, IcFlipV, IcUpload, IcDownload, IcChevL, IcChevR, IcScan, IcPlus, IcFile, IcPrinter, IcAlert } from '../components/icons';
import { FILTERS, NO_ADJUST, NO_ORIENT, type Adjust, type CropState, type FilterId, type Pt, type Quad, type ScanPage } from '../scan/model';
import { SIZES, fitInSheet, sheetFor, type Orientation, type SizeId } from '../scan/sizes';
import { exportJpeg, exportPdf, pageFromBlob, renderOriented, renderPage } from '../scan/pipeline';
import { CropEditor } from './scan/CropEditor';
import { CameraOverlay } from './scan/CameraOverlay';
import { ScannerPanel } from './scan/ScannerPanel';

type Tool = 'filter' | 'crop' | 'size' | 'rotate' | null;
/** Phones and tablets are camera devices. Everything else is a desktop, where a scanner is the right tool and the camera stays out of the way. */
const isMobileDevice = () => {
  if (typeof navigator === 'undefined') return false;
  const uaMobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true;
  const ipad = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;                 // iPadOS reports itself as a Mac
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  return uaMobile || ipad || coarse;
};
const safeName = (s: string) => (s.trim().replace(/[^\w\- .()]+/g, '_').replace(/\s+/g, ' ').slice(0, 80) || 'Scan');

/* corner helpers for keeping a crop correct when the image is turned or flipped */
const sortCorners = (pts: Pt[]): Quad => {
  const tl = pts.reduce((a, b) => (b.x + b.y < a.x + a.y ? b : a)), br = pts.reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a));
  const tr = pts.reduce((a, b) => (b.x - b.y > a.x - a.y ? b : a)), bl = pts.reduce((a, b) => (b.x - b.y < a.x - a.y ? b : a));
  return [tl, tr, br, bl];
};
const mapCrop = (c: CropState | null, f: (p: Pt) => Pt): CropState | null => (c ? { mode: c.mode, quad: sortCorners(c.quad.map(f)) } : null);

/* ── a row that swipes by touch and also has visible arrow buttons ───────────────────────── */
function ScrollRow({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const by = (d: number) => ref.current?.scrollBy({ left: d * Math.max(160, (ref.current?.clientWidth ?? 300) * 0.7), behavior: 'smooth' });
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => by(-1)} aria-label={`Scroll ${label} left`} className="shrink-0 min-h-[44px] min-w-[44px] rounded-lg border border-line flex items-center justify-center cursor-pointer"><IcChevL size={18} /></button>
      <div ref={ref} className="flex-1 min-w-0 overflow-x-auto flex gap-2 py-1 snap-x" style={{ touchAction: 'pan-x', scrollbarWidth: 'none' }} role="group" aria-label={label}>{children}</div>
      <button type="button" onClick={() => by(1)} aria-label={`Scroll ${label} right`} className="shrink-0 min-h-[44px] min-w-[44px] rounded-lg border border-line flex items-center justify-center cursor-pointer"><IcChevR size={18} /></button>
    </div>
  );
}

/* ── page strip ───────────────────────────────────────────────────────────────────────────── */
function Thumb({ page, index, url, selected, onSelect, multi, onToggle }: { page: ScanPage; index: number; url?: string; selected: boolean; multi: boolean; onSelect: () => void; onToggle: () => void }) {
  const s = useSortable({ id: page.id });
  return (
    <div ref={s.setNodeRef} style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition, opacity: s.isDragging ? 0.6 : 1 }} className="shrink-0 snap-start">
      <div className="relative">
        <button type="button" {...s.attributes} {...s.listeners} onClick={onSelect} aria-label={`Page ${index + 1}${selected ? ', selected' : ''}. Drag to reorder.`} aria-current={selected ? 'true' : undefined}
          className={cx('block rounded-lg border-2 bg-white overflow-hidden cursor-pointer', selected ? 'border-pine-700' : 'border-line')} style={{ width: 72, height: 96, touchAction: 'manipulation' }}>
          {url ? <img src={url} alt="" className="w-full h-full object-contain" draggable={false} /> : <span className="block w-full h-full bg-sunken animate-pulse" />}
        </button>
        <label className="absolute -top-1.5 -left-1.5 min-h-[28px] min-w-[28px] flex items-center justify-center bg-card rounded-full border border-line cursor-pointer">
          <input type="checkbox" checked={multi} onChange={onToggle} aria-label={`Select page ${index + 1}`} className="w-4 h-4" />
        </label>
        {page.warnings.length > 0 && <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-amber-400 text-black text-[11px] font-bold flex items-center justify-center" title={page.warnings.join(' ')} aria-label="Quality warning">!</span>}
      </div>
      <div className="text-center text-[11px] mt-0.5 font-semibold text-ink-soft">{index + 1}</div>
    </div>
  );
}

/* ── main view ────────────────────────────────────────────────────────────────────────────── */
export function ScanView() {
  const { toast, canUser, addDocument } = useStore();
  const mobile = useMemo(isMobileDevice, []);
  const [webcam, setWebcam] = useState(() => { try { return sessionStorage.getItem('cortexa.scan.webcam') === '1'; } catch { return false; } });
  const cameraMode = mobile || webcam;                                  // desktops only use a camera when the person asks for it
  const chooseWebcam = (on: boolean) => { setWebcam(on); try { sessionStorage.setItem('cortexa.scan.webcam', on ? '1' : '0'); } catch { /* not remembered */ } };
  const [pages, setPages] = useState<ScanPage[]>([]); const [selId, setSelId] = useState<string | null>(null); const [multi, setMulti] = useState<Set<string>>(new Set());
  const [tool, setTool] = useState<Tool>(null); const [cropMode, setCropMode] = useState<'rect' | 'straighten'>('rect');
  const [cam, setCam] = useState<'add' | 'retake' | null>(null); const [busy, setBusy] = useState(''); const [progress, setProgress] = useState<[number, number] | null>(null);
  const [confirmDel, setConfirmDel] = useState(false); const [saveOpen, setSaveOpen] = useState(false); const [title, setTitle] = useState(''); const [security, setSecurity] = useState<SecurityLevel>('Internal');
  const [scannerOpen, setScannerOpen] = useState(false); const [more, setMore] = useState(false); const [dragOver, setDragOver] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null); const retakeIn = useRef<HTMLInputElement>(null); const cancelRef = useRef(false);

  const sel = pages.find((p) => p.id === selId) ?? null; const selIdx = sel ? pages.indexOf(sel) : -1;
  const patch = useCallback((id: string, p: Partial<ScanPage>) => setPages((ps) => ps.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const patchAll = (p: Partial<ScanPage>) => setPages((ps) => ps.map((x) => ({ ...x, ...p })));

  /* leaving the page with unsaved scans asks first */
  useEffect(() => {
    if (!pages.length) return; const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h);
  }, [pages.length]);

  /* adding pages */
  const addBlobs = useCallback(async (items: { blob: Blob; name: string }[], source: ScanPage['source']) => {
    if (!items.length) return; setBusy(`Reading ${items.length} ${items.length === 1 ? 'image' : 'images'}…`);
    const made: ScanPage[] = []; const failed: string[] = [];
    for (const it of items) { try { made.push(await pageFromBlob(it.blob, it.name, source)); } catch (e) { failed.push(`${it.name}: ${(e as Error).message}`); } }
    setBusy('');
    if (made.length) { setPages((ps) => [...ps, ...made]); setSelId((cur) => cur ?? made[0].id); }
    if (failed.length) toast(failed[0] + (failed.length > 1 ? ` (and ${failed.length - 1} more)` : ''), 'error');
  }, [toast]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files); const imgs = list.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|tiff?)$/i.test(f.name));
    const rest = list.length - imgs.length;
    if (rest > 0) toast(`${rest} ${rest === 1 ? 'file was' : 'files were'} skipped. PDF import arrives in the next step. For now, add scans as images.`, 'error');
    await addBlobs(imgs.map((f) => ({ blob: f, name: f.name })), 'import');
  }, [addBlobs, toast]);

  useEffect(() => {
    const h = (e: ClipboardEvent) => { const f = e.clipboardData?.files; if (f?.length) { e.preventDefault(); void addFiles(f); } };
    window.addEventListener('paste', h); return () => window.removeEventListener('paste', h);
  }, [addFiles]);

  const camShot = async (b: Blob) => {
    if (cam === 'retake' && sel) {
      const np = await pageFromBlob(b, `Page ${selIdx + 1} retake`, 'camera');
      setPages((ps) => ps.map((x) => (x.id === sel.id ? { ...x, blob: np.blob, width: np.width, height: np.height, warnings: np.warnings, orient: { ...NO_ORIENT }, crop: null, source: 'camera' } : x)));
    } else await addBlobs([{ blob: b, name: `Camera ${new Date().toLocaleTimeString()}` }], 'camera');
  };

  /* preview and thumbnails */
  const sig = (p: ScanPage) => JSON.stringify([p.orient, p.crop, p.filter, p.adjust]) + p.blob.size;
  const [thumbs, setThumbs] = useState<Record<string, { sig: string; url: string }>>({});
  const thumbsRef = useRef(thumbs); thumbsRef.current = thumbs;
  useEffect(() => {
    let dead = false;
    (async () => {
      for (const p of pages) {
        if (dead) return; const s = sig(p); if (thumbsRef.current[p.id]?.sig === s) continue;
        try { const r = await renderPage(p, 160); const url = r.canvas.toDataURL('image/jpeg', 0.7); if (dead) return; setThumbs((t) => ({ ...t, [p.id]: { sig: s, url } })); } catch { /* shown as blank */ }
      }
    })();
    return () => { dead = true; };
  }, [pages]);

  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null); const [previewErr, setPreviewErr] = useState('');
  const [oriented, setOriented] = useState<HTMLCanvasElement | null>(null);
  const previewSig = sel ? sig(sel) : '';
  useEffect(() => {
    if (!sel || tool === 'crop') return; let dead = false;
    const t = setTimeout(async () => {
      try { const r = await renderPage(sel, 1500); if (!dead) { setPreview(r.canvas); setPreviewErr(''); } }
      catch (e) { if (!dead) setPreviewErr((e as Error).message); }
    }, 60);
    return () => { dead = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSig, tool, selId]);
  const orientSig = sel ? JSON.stringify(sel.orient) + sel.blob.size : '';
  useEffect(() => {
    if (!sel || tool !== 'crop') return; let dead = false;
    renderOriented(sel, 1500).then((c) => { if (!dead) setOriented(c); }).catch((e) => !dead && setPreviewErr((e as Error).message));
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orientSig, tool, selId]);

  /* live filter thumbnails */
  const [ft, setFt] = useState<Record<string, string>>({});
  const geoSig = sel ? JSON.stringify([sel.orient, sel.crop]) + sel.blob.size + sel.id : '';
  useEffect(() => {
    if (!sel || tool !== 'filter') return; let dead = false; setFt({});
    (async () => {
      for (const f of FILTERS) {
        if (dead) return;
        try { const r = await renderPage(sel, 130, { filter: f.id, adjust: NO_ADJUST }); if (dead) return; const url = r.canvas.toDataURL('image/jpeg', 0.7); setFt((m) => ({ ...m, [f.id]: url })); } catch { /* skip */ }
      }
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoSig, tool]);

  /* editing actions */
  const rotate = (dir: 1 | -1) => {
    if (!sel) return;
    const rot = ((sel.orient.rot + dir * 90 + 360) % 360) as 0 | 90 | 180 | 270;
    const crop = sel.orient.fine === 0 ? mapCrop(sel.crop, (p) => (dir === 1 ? { x: 1 - p.y, y: p.x } : { x: p.y, y: 1 - p.x })) : null;
    patch(sel.id, { orient: { ...sel.orient, rot }, crop });
  };
  const flip = (axis: 'h' | 'v') => {
    if (!sel) return; const o = sel.orient; const sideways = o.rot === 90 || o.rot === 270;
    const imgAxisH = axis === 'h' ? !sideways : sideways; // a screen flip on a quarter-turned page is the other axis of the image
    const crop = o.fine === 0 ? mapCrop(sel.crop, (p) => (axis === 'h' ? { x: 1 - p.x, y: p.y } : { x: p.x, y: 1 - p.y })) : null;
    patch(sel.id, { orient: imgAxisH ? { ...o, flipH: !o.flipH } : { ...o, flipV: !o.flipV }, crop });
  };
  const setFine = (v: number) => sel && patch(sel.id, { orient: { ...sel.orient, fine: v }, crop: null });
  const setAdj = (k: keyof Adjust, v: number) => sel && patch(sel.id, { adjust: { ...sel.adjust, [k]: v } });
  const switchCropMode = (m: 'rect' | 'straighten') => {
    setCropMode(m); if (!sel?.crop) return;
    if (m === 'rect') { const xs = sel.crop.quad.map((p) => p.x), ys = sel.crop.quad.map((p) => p.y); const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys); patch(sel.id, { crop: { mode: 'rect', quad: [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }] } }); }
    else patch(sel.id, { crop: { mode: 'straighten', quad: sel.crop.quad } });
  };
  const resetAll = () => sel && patch(sel.id, { orient: { ...NO_ORIENT }, crop: null, filter: 'original', adjust: { ...NO_ADJUST } });

  const removeSelected = () => {
    const ids = multi.size ? multi : new Set(sel ? [sel.id] : []); if (!ids.size) return;
    const next = pages.filter((p) => !ids.has(p.id)); setPages(next); setMulti(new Set()); setSelId(next[Math.min(selIdx, next.length - 1)]?.id ?? null); setTool(null); setConfirmDel(false);
  };
  const duplicate = () => { if (!sel) return; const copy: ScanPage = { ...sel, id: crypto.randomUUID(), name: sel.name + ' copy' }; setPages((ps) => { const i = ps.findIndex((p) => p.id === sel.id); return [...ps.slice(0, i + 1), copy, ...ps.slice(i + 1)]; }); setSelId(copy.id); };
  const moveSel = (d: number) => setPages((ps) => { const i = ps.findIndex((p) => p.id === selId); const j = i + d; return j < 0 || j >= ps.length ? ps : arrayMove(ps, i, j); });
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => { if (!e.over || e.active.id === e.over.id) return; setPages((ps) => arrayMove(ps, ps.findIndex((p) => p.id === e.active.id), ps.findIndex((p) => p.id === e.over!.id))); };

  /* export */
  const download = (blob: Blob, name: string) => { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const scope = () => (multi.size ? pages.filter((p) => multi.has(p.id)) : pages);
  const runPdf = async (after: (b: Blob) => Promise<void> | void, name: string) => {
    cancelRef.current = false; setBusy('Building the PDF…'); setProgress([0, scope().length]);
    try { const b = await exportPdf(scope(), name, (d, t) => setProgress([d, t]), () => cancelRef.current); await after(b); }
    catch (e) { toast((e as Error).message || 'The export failed. Try again with fewer pages.', (e as Error).message === 'Export cancelled.' ? 'info' : 'error'); }
    finally { setBusy(''); setProgress(null); }
  };
  const savePdf = () => runPdf((b) => download(b, safeName(title || 'Scan') + '.pdf'), safeName(title || 'Scan'));
  const saveJpeg = async () => { if (!sel) return; setBusy('Preparing the image…'); try { download(await exportJpeg(sel), safeName(title || sel.name) + '.jpg'); } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(''); } };
  const [searchable, setSearchable] = useState(true);
  const toVault = () => runPdf(async (scan) => {
    let b: Blob = scan, text = '';
    if (searchable) {
      try {
        const { ocrPdf } = await import('../office/ocr');
        const r = await ocrPdf(new Uint8Array(await scan.arrayBuffer()), setBusy);
        b = new Blob([r.bytes as BlobPart], { type: 'application/pdf' }); text = r.text.slice(0, 100000);
      } catch { toast('The text could not be read, so the scan is being saved as pictures only.', 'info'); }
    }
    const name = safeName(title) + '.pdf'; const file = new File([b], name, { type: 'application/pdf' });
    const r = await addDocument({ title: title.trim(), category: 'Scan', fileName: name, file, security, body: text || undefined, sizeKb: Math.ceil(b.size / 1024) });
    if (r) { setSaveOpen(false); setPages([]); setSelId(null); setMulti(new Set()); setTool(null); }
  }, safeName(title));
  const printPdf = () => runPdf((b) => { const u = URL.createObjectURL(b); const w = window.open(u); if (!w) { toast('Your browser blocked the print window. Allow pop-ups for this site, or download the PDF and print it.', 'error'); return; } setTimeout(() => URL.revokeObjectURL(u), 60000); }, 'Scan');

  /* sheet preview geometry */
  const sheet = sel && preview ? sheetFor(sel.size, sel.orientation, { w: preview.width, h: preview.height }, sel.custom) : null;
  const placed = sheet && preview ? fitInSheet({ w: preview.width, h: preview.height }, sheet) : null;

  /* ── empty state ──────────────────────────────────────────────────────────────────────── */
  const importCard = (
    <button onClick={() => fileIn.current?.click()} className="card p-5 text-left min-h-[132px] cursor-pointer"><IcUpload size={26} /><div className="font-bold mt-2">{mobile ? 'Choose photos or files' : 'Import images'}</div><p className="text-xs text-ink-soft mt-1">{mobile ? 'Pick photos from your gallery or files.' : 'Choose files, drop them here or paste from the clipboard. Useful for scans your scanner software saved to a folder.'} JPEG, PNG and WebP work everywhere.</p></button>
  );
  const sources = cameraMode ? (
    <div className="grid gap-3 sm:grid-cols-2">
      <button onClick={() => setCam('add')} className="card p-5 text-left min-h-[132px] cursor-pointer ring-2 ring-pine-700"><IcCamera size={26} /><div className="font-bold mt-2">Scan with the camera</div><p className="text-xs text-ink-soft mt-1">Photograph pages one after another. Nothing is cropped for you.</p></button>
      {importCard}
      {!mobile && <div className="sm:col-span-2"><button className="btn-ghost min-h-[44px]" onClick={() => chooseWebcam(false)}>Back to scanner</button></div>}
    </div>
  ) : (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="card p-5"><ScannerPanel onPages={(items) => addBlobs(items, 'scanner')} /></div>
      <div className="grid gap-3 content-start">
        {importCard}
        <button className="btn-ghost min-h-[44px] text-xs" onClick={() => chooseWebcam(true)}>Use a webcam or document camera instead</button>
      </div>
    </div>
  );

  return (
    <div onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={(e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
      className={cx(dragOver && 'outline-2 outline-dashed outline-pine-700 rounded-xl')}>
      <PageHead kicker="Records vault" title="CORTEXA Scan" sub={cameraMode ? 'Photograph paper documents, tidy them by hand, and file them into the office record. Available to everyone. Filing follows your role.' : 'Scan paper documents with a scanner or printer, tidy them by hand, and file them into the office record. Available to everyone. Filing follows your role.'} />
      <input ref={fileIn} type="file" accept="image/*,.heic,.heif,.tif,.tiff" multiple className="hidden" onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
      <input ref={retakeIn} type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setCam('retake'); await camShot(f); setCam(null); } }} />
      {busy && <div role="status" className="card p-3 mb-3 text-sm flex items-center gap-3"><span className="w-4 h-4 rounded-full border-2 border-pine-700 border-t-transparent animate-spin" /> <span className="flex-1">{busy}{progress ? ` ${progress[0]} of ${progress[1]}` : ''}</span>{progress && <button className="btn-ghost" onClick={() => { cancelRef.current = true; }}>Cancel</button>}</div>}

      {!pages.length ? sources : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {/* page strip */}
          <div className="card p-3">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="text-xs font-semibold text-ink-soft">{pages.length} {pages.length === 1 ? 'page' : 'pages'}{multi.size ? ` · ${multi.size} selected` : ''}</span>
              <span className="ml-auto flex gap-2">
                {cameraMode && <button className="btn-ghost min-h-[44px]" onClick={() => setCam('add')}><IcCamera size={15} /> Camera</button>}
                {!cameraMode && <button className="btn-ghost min-h-[44px]" onClick={() => setScannerOpen(true)}><IcScan size={15} /> Scanner</button>}
                <button className="btn-ghost min-h-[44px]" onClick={() => fileIn.current?.click()}><IcPlus size={15} /> Import</button>
              </span>
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={pages.map((p) => p.id)} strategy={horizontalListSortingStrategy}>
                <ScrollRow label="pages">
                  {pages.map((p, i) => <Thumb key={p.id} page={p} index={i} url={thumbs[p.id]?.url} selected={p.id === selId} multi={multi.has(p.id)} onSelect={() => { setSelId(p.id); }} onToggle={() => setMulti((m) => { const n = new Set(m); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />)}
                </ScrollRow>
              </SortableContext>
            </DndContext>
            <div className="flex flex-wrap gap-2 mt-2">
              <button className="btn-ghost min-h-[44px]" onClick={() => moveSel(-1)} disabled={selIdx <= 0} aria-label="Move page earlier"><IcChevL size={15} /> Earlier</button>
              <button className="btn-ghost min-h-[44px]" onClick={() => moveSel(1)} disabled={selIdx < 0 || selIdx >= pages.length - 1} aria-label="Move page later">Later <IcChevR size={15} /></button>
              <button className="btn-ghost min-h-[44px]" onClick={duplicate} disabled={!sel}>Duplicate</button>
              <button className="btn-ghost min-h-[44px]" onClick={() => setMulti(multi.size === pages.length ? new Set() : new Set(pages.map((p) => p.id)))}>{multi.size === pages.length ? 'Clear selection' : 'Select all'}</button>
            </div>
          </div>

          {/* preview */}
          {sel && (
            <div className="card p-3">
              {sel.warnings.length > 0 && (
                <ul className="mb-3 grid gap-1.5" aria-label="Quality warnings">
                  {sel.warnings.map((w) => <li key={w} className="flex gap-2 text-xs rounded-lg bg-amber-50 text-amber-900 border border-amber-200 p-2"><IcAlert size={14} /> <span>{w} The image has not been changed.</span></li>)}
                </ul>
              )}
              <div className="flex items-stretch justify-center gap-2">
                <div className="flex flex-col items-center justify-center shrink-0 w-11" style={{ height: 'min(62vh, 580px)' }}>
                  <input type="range" min={-100} max={100} value={sel.adjust.contrast} onChange={(e) => setAdj('contrast', +e.target.value)} aria-label="Contrast" style={{ writingMode: 'vertical-lr', direction: 'rtl', height: '80%', width: 44 }} />
                  <span className="text-[10px] font-semibold mt-1">Contrast</span>
                </div>
                <div className="flex-1 min-w-0 flex items-center justify-center" style={{ minHeight: 'min(62vh, 580px)' }}>
                  {tool === 'crop' ? (oriented ? <CropEditor canvas={oriented} crop={sel.crop} mode={cropMode} onChange={(c) => patch(sel.id, { crop: c })} /> : <div className="text-sm text-ink-soft">Loading…</div>)
                    : previewErr ? <div role="alert" className="text-sm text-red-700 p-4">{previewErr}</div>
                    : sheet && placed && preview ? (
                      <div className="bg-white border border-line shadow-sm relative" style={{ width: '100%', maxWidth: `calc(min(62vh, 580px) * ${sheet.wmm / sheet.hmm})`, aspectRatio: String(sheet.wmm / sheet.hmm) }}>
                        <canvas ref={(c) => { if (c && preview) { c.width = preview.width; c.height = preview.height; c.getContext('2d')!.drawImage(preview, 0, 0); } }}
                          className="absolute" style={{ left: `${(placed.x / sheet.wmm) * 100}%`, top: `${(placed.y / sheet.hmm) * 100}%`, width: `${(placed.w / sheet.wmm) * 100}%`, height: `${(placed.h / sheet.hmm) * 100}%`, objectFit: 'contain' }} aria-label={`Page ${selIdx + 1} preview`} role="img" />
                      </div>
                    ) : <div className="text-sm text-ink-soft">Preparing preview…</div>}
                </div>
                <div className="flex flex-col items-center justify-center shrink-0 w-11" style={{ height: 'min(62vh, 580px)' }}>
                  <span className="text-lg leading-none mb-1" aria-hidden="true">🔆</span>
                  <input type="range" min={-100} max={100} value={sel.adjust.brightness} onChange={(e) => setAdj('brightness', +e.target.value)} aria-label="Brightness" style={{ writingMode: 'vertical-lr', direction: 'rtl', height: '75%', width: 44 }} />
                </div>
              </div>

              {/* toolbar: a wrapping grid, so no tool is ever hidden off-screen */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-3" role="toolbar" aria-label="Page tools">
                {([
                  { id: 'filter', label: 'Filter', icon: IcFilters }, { id: 'crop', label: 'Crop', icon: IcCrop }, { id: 'size', label: 'Size', icon: IcPageSize }, { id: 'rotate', label: 'Rotate', icon: IcRotateCw },
                ] as { id: Exclude<Tool, null>; label: string; icon: (p: { size?: number }) => React.ReactElement }[]).map((t) => (
                  <button key={t.id} onClick={() => setTool(tool === t.id ? null : t.id)} aria-pressed={tool === t.id} className={cx('min-h-[56px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer', tool === t.id ? 'bg-pine-700 text-white border-pine-700' : 'border-line')}><t.icon size={20} />{t.label}</button>
                ))}
                <button onClick={() => (cameraMode ? setCam('retake') : retakeIn.current?.click())} className="min-h-[56px] rounded-xl border border-line flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer"><IcRetake size={20} />Retake</button>
                <button onClick={() => setConfirmDel(true)} className="min-h-[56px] rounded-xl border border-line flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-red-700 cursor-pointer"><IcTrash size={20} />Delete</button>
              </div>

              {/* tool panels */}
              {tool === 'filter' && (
                <div className="mt-3">
                  <ScrollRow label="filters">
                    {FILTERS.map((f) => (
                      <button key={f.id} onClick={() => patch(sel.id, { filter: f.id as FilterId })} aria-pressed={sel.filter === f.id} title={f.hint} className={cx('shrink-0 snap-start w-[84px] rounded-lg border-2 p-1 text-center cursor-pointer', sel.filter === f.id ? 'border-pine-700' : 'border-line')}>
                        <span className="block bg-white rounded" style={{ height: 88 }}>{ft[f.id] ? <img src={ft[f.id]} alt="" className="w-full h-full object-contain" /> : <span className="block w-full h-full bg-sunken animate-pulse rounded" />}</span>
                        <span className="text-[11px] font-semibold">{f.label}</span>
                      </button>
                    ))}
                  </ScrollRow>
                  <p className="text-xs text-ink-soft mt-1">{FILTERS.find((f) => f.id === sel.filter)?.hint}</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button className="btn-ghost min-h-[44px]" onClick={() => patchAll({ filter: sel.filter })}>Apply this filter to all pages</button>
                    <button className="btn-ghost min-h-[44px]" onClick={() => setMore((m) => !m)} aria-expanded={more}>More</button>
                  </div>
                  {more && (
                    <div className="grid sm:grid-cols-3 gap-3 mt-2">
                      {([['saturation', 'Saturation', -100], ['sharpness', 'Sharpness', 0], ['shadow', 'Shadow removal', 0]] as [keyof Adjust, string, number][]).map(([k, l, min]) => (
                        <label key={k} className="text-xs font-semibold block">{l}<input type="range" min={min} max={100} value={sel.adjust[k]} onChange={(e) => setAdj(k, +e.target.value)} className="w-full min-h-[44px]" /></label>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {tool === 'crop' && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Seg value={cropMode} onChange={switchCropMode} options={[{ v: 'rect', label: 'Rectangle' }, { v: 'straighten', label: 'Straighten' }]} />
                  <button className="btn-ghost min-h-[44px]" onClick={() => patch(sel.id, { crop: null })}>Reset</button>
                  <button className="btn-primary min-h-[44px]" onClick={() => setTool(null)}>Done</button>
                  <p className="text-xs text-ink-soft basis-full">{cropMode === 'rect' ? 'The whole capture is kept until you trim it. A corner moves two sides, an edge moves one, and you can drag the box.' : 'Move each corner onto a corner of the page to correct a tilted or angled photo.'}</p>
                </div>
              )}
              {tool === 'size' && (
                <div className="mt-3">
                  <ScrollRow label="sizes">
                    {SIZES.map((s) => <button key={s.id} onClick={() => patch(sel.id, { size: s.id as SizeId })} aria-pressed={sel.size === s.id} className={cx('shrink-0 snap-start min-h-[44px] px-3 rounded-lg border text-sm font-semibold cursor-pointer', sel.size === s.id ? 'bg-pine-700 text-white border-pine-700' : 'border-line')}>{s.label}</button>)}
                  </ScrollRow>
                  <div className="flex flex-wrap items-end gap-3 mt-2">
                    <Seg<Orientation> value={sel.orientation} onChange={(v) => patch(sel.id, { orientation: v })} options={[{ v: 'portrait', label: 'Portrait' }, { v: 'landscape', label: 'Landscape' }]} />
                    {sel.size === 'custom' && (<>
                      <label className="text-xs font-semibold">Width (mm)<input type="number" min={10} className="input block min-h-[44px] w-24" value={sel.custom?.wmm ?? 210} onChange={(e) => patch(sel.id, { custom: { wmm: +e.target.value || 210, hmm: sel.custom?.hmm ?? 297 } })} /></label>
                      <label className="text-xs font-semibold">Height (mm)<input type="number" min={10} className="input block min-h-[44px] w-24" value={sel.custom?.hmm ?? 297} onChange={(e) => patch(sel.id, { custom: { wmm: sel.custom?.wmm ?? 210, hmm: +e.target.value || 297 } })} /></label>
                    </>)}
                    <button className="btn-ghost min-h-[44px]" onClick={() => patchAll({ size: sel.size, orientation: sel.orientation, custom: sel.custom })}>Apply to all pages</button>
                  </div>
                  <p className="text-xs text-ink-soft mt-1">The page is fitted whole inside the sheet with white margins. It is never cut or stretched. The size is kept in the PDF.</p>
                </div>
              )}
              {tool === 'rotate' && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button className="btn-ghost min-h-[44px]" onClick={() => rotate(-1)} aria-label="Rotate 90 degrees anticlockwise"><IcRotateCcw size={18} /> 90°</button>
                  <button className="btn-ghost min-h-[44px]" onClick={() => rotate(1)} aria-label="Rotate 90 degrees clockwise"><IcRotateCw size={18} /> 90°</button>
                  <button className="btn-ghost min-h-[44px]" onClick={() => flip('h')} aria-label="Flip horizontally"><IcFlipH size={18} /> Flip</button>
                  <button className="btn-ghost min-h-[44px]" onClick={() => flip('v')} aria-label="Flip vertically"><IcFlipV size={18} /> Flip</button>
                  <label className="text-xs font-semibold flex-1 min-w-[200px]">Fine angle: {sel.orient.fine.toFixed(1)}°
                    <input type="range" min={-15} max={15} step={0.1} value={sel.orient.fine} onChange={(e) => setFine(+e.target.value)} className="w-full min-h-[44px]" />
                    <span className="font-normal text-ink-soft">Changing the fine angle resets the crop.</span>
                  </label>
                  <button className="btn-ghost min-h-[44px]" onClick={resetAll}>Reset all edits</button>
                </div>
              )}
            </div>
          )}

          {/* export */}
          <div className="card p-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold flex-1 min-w-[180px]">File name<input className="input block min-h-[44px] w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Scan" /></label>
            <button className="btn-ghost min-h-[44px]" onClick={savePdf} disabled={!!busy}><IcDownload size={15} /> PDF</button>
            <button className="btn-ghost min-h-[44px]" onClick={saveJpeg} disabled={!!busy || !sel}><IcDownload size={15} /> JPEG (this page)</button>
            <button className="btn-ghost min-h-[44px]" onClick={printPdf} disabled={!!busy}><IcPrinter size={15} /> Print</button>
            <button className="btn-primary min-h-[44px]" onClick={() => { setTitle((t) => t || `Scan ${new Date().toLocaleDateString('en-GB')}`); setSaveOpen(true); }} disabled={!!busy || !canUser('create')} title={canUser('create') ? undefined : 'Your role is read-only, so you can scan and download but not file.'}><IcFile size={15} /> Save to records vault</button>
            {multi.size > 0 && <p className="basis-full text-xs text-ink-soft">Exporting the {multi.size} selected {multi.size === 1 ? 'page' : 'pages'}. Clear the selection to export all.</p>}
          </div>
        </div>
      )}

      {/* rendered on the document body so no part of the app, such as the phone navigation bar, can sit on top of the shutter */}
      {cam && createPortal(<CameraOverlay single={cam === 'retake'} onShot={camShot} onClose={() => setCam(null)} />, document.body)}

      <Modal open={scannerOpen} onClose={() => setScannerOpen(false)} title="Scan from a scanner" subtitle="Pages are added after the pages you already have."><ScannerPanel onPages={(items) => addBlobs(items, 'scanner')} /></Modal>
      <Confirm open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={removeSelected} title={multi.size > 1 ? `Delete ${multi.size} pages?` : 'Delete this page?'} body="The page is removed from this scan. The original photo on your device is not touched." confirmLabel="Delete" />
      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Save to the records vault" subtitle="The scan is filed as a PDF in the Scan category. Its fingerprint and history are recorded by the vault."
        footer={<><button className="btn-ghost" onClick={() => setSaveOpen(false)}>Cancel</button><button className="btn-primary" disabled={!title.trim() || !!busy} onClick={toVault}>Save</button></>}>
        <Field label="Title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Security classification" hint="Choose the level that matches the content of the pages.">
          <select className="input" value={security} onChange={(e) => setSecurity(e.target.value as SecurityLevel)}>{SECURITY_LEVELS.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <label className="flex items-start gap-2 text-sm mt-2"><input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} /> <span>Make the text searchable (OCR, English). Takes a few seconds a page.</span></label>
        <p className="text-xs text-ink-soft mt-2">This is an unofficial copy. It is not a certified true copy unless an authorised officer certifies it.</p>
      </Modal>
    </div>
  );
}
