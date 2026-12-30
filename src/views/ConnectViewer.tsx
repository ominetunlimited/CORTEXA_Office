/* A shared file, shown inside Connect. The stored bytes are never changed: marks are records laid over the page,
   each tied to the exact version it was made on. */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import DocxView from '../office/DocxView';
import { openPdf, type PdfDoc } from '../office/lib/pdfEngine';
import { cx } from '../lib/utils';
import * as cn from '../lib/connect-service';
import type { Box, Entry, Marks, Version } from '../lib/connect-service';
import { CommentForm, Thread, when, type ViewProps } from './ConnectThread';
import { useWords, type WordMark, type Words } from './ConnectWords';

type Kind = 'pdf' | 'docx' | 'image' | 'text' | 'other';
const kindOf = (v: Version): Kind => v.mime === 'application/pdf' ? 'pdf'
  : v.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? 'docx'
  : /^image\/(png|jpe?g|gif|webp)$/.test(v.mime) ? 'image'
  : v.mime === 'text/plain' || v.mime === 'text/csv' ? 'text' : 'other';
const TEXT_LIMIT = 500_000;

interface Placed extends Box { id: string; n: number; page: number; resolved: boolean }
interface Draft { page: number; box: Box; quote: string }

export default function ConnectViewer({ ws, busy, act, marks, versionId, focus, onClose, onVersion }: ViewProps & {
  marks: Marks; versionId: string; focus: string | null; onClose: () => void; onVersion: (id: string, focus?: string) => void;
}) {
  const item = ws.items.find((i) => i.versions.some((v) => v.id === versionId));
  const version = item?.versions.find((v) => v.id === versionId);
  const path = version?.path;
  const kind = version ? kindOf(version) : 'other';
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [marking, setMarking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picked, setPicked] = useState<string | null>(focus);
  const panel = useRef<HTMLElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [passage, setPassage] = useState<Words | null>(null);

  useEffect(() => {
    let live = true;
    setBlob(null); setError(''); setDraft(null); setMarking(false); setHost(null); setPassage(null);
    if (path) void cn.fetchFile(path).then((r) => { if (!live) return; if (r.ok && r.data) setBlob(r.data); else setError(r.error ?? 'The file could not be opened.'); });
    return () => { live = false; };
  }, [path]);
  useEffect(() => { setPicked(focus); }, [focus, versionId]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = before; };
  }, [onClose]);

  const roots = item ? ws.entries.filter((e) => !e.parent && e.item === item.id) : [];
  const where = (id: string) => marks.anchors[id]?.page ?? marks.texts[id]?.start ?? 1e9;
  const here = roots.filter((e) => e.version_no === version?.no).sort((a, b) => where(a.id) - where(b.id) || a.at.localeCompare(b.at));
  const general = roots.filter((e) => e.version_no == null);
  const elsewhere = roots.filter((e) => e.version_no != null && e.version_no !== version?.no);
  const marked = here.filter((e) => marks.anchors[e.id] || marks.texts[e.id]);
  const numberOf = (id: string) => marked.findIndex((e) => e.id === id) + 1;
  const placed: Placed[] = marked.flatMap((e) => {
    const a = marks.anchors[e.id];
    return a && a.version === version?.id ? [{ id: e.id, n: numberOf(e.id), page: a.page, x: a.x, y: a.y, w: a.w, h: a.h, resolved: !!marks.resolved[e.id] }] : [];
  });
  const worded: WordMark[] = marked.flatMap((e) => {
    const t = marks.texts[e.id];
    return t && t.version === version?.id ? [{ ...t, id: e.id, n: numberOf(e.id), resolved: !!marks.resolved[e.id] }] : [];
  });
  const pick = (id: string) => {
    setPicked(id);
    requestAnimationFrame(() => panel.current?.querySelector(`[data-thread="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  const words = useWords(host, worded, picked, focus, pick);

  if (!item || !version) return null;

  const submitWords = async (e: Parameters<Parameters<typeof CommentForm>[0]['onSubmit']>[0]) => {
    if (!passage) return false;
    /* take the highlight off before the screen re-reads, so it is painted afresh */
    const ok = await act(() => cn.annotateText(ws.me.seat, version.id, passage, e), 'Comment added to those words.');
    if (ok) { setPassage(null); words.clear(); }
    return ok;
  };
  const wordable = kind === 'docx' || kind === 'text';

  const download = () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = version.file_name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const show = (e: Entry) => {
    setPicked(e.id);
    requestAnimationFrame(() => document.getElementById(`mark-${e.id}`)?.scrollIntoView({ block: 'center' }));
  };
  const submit = async (e: Parameters<Parameters<typeof CommentForm>[0]['onSubmit']>[0]) => {
    const ok = draft
      ? await act(() => cn.annotate(ws.me.seat, version.id, draft.page, draft.box, draft.quote, e), 'Comment added to the page.')
      : await act(() => cn.post(ws.me.seat, { ...e, version: version.id }), 'Comment added.');
    if (ok) { setDraft(null); setMarking(false); }
    return ok;
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${item.title}, version ${version.no}`} className="fixed inset-0 z-40 bg-paper flex flex-col pt-[env(safe-area-inset-top)]">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <button className="btn-ghost btn-sm" onClick={onClose}>← Back</button>
        <div className="flex-1 min-w-[140px]">
          <p className="text-[13.5px] font-semibold text-ink truncate">{item.title}</p>
          <p className="text-[11.5px] text-ink-faint truncate">{version.file_name} · {version.by} · {when(version.at)}</p>
        </div>
        {item.versions.length > 1 && (
          <select aria-label="Version shown" className="input !w-auto !h-8 text-[12.5px]" value={version.id} onChange={(e) => onVersion(e.target.value)}>
            {item.versions.map((v, i) => <option key={v.id} value={v.id}>Version {v.no}{i === 0 ? ' (latest)' : ''}</option>)}
          </select>
        )}
        {kind === 'pdf' && ws.me.can_write && (
          <button className={marking ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} aria-pressed={marking} onClick={() => { setMarking(!marking); setDraft(null); }}>{marking ? 'Stop marking' : 'Mark an area'}</button>
        )}
        <button className="btn-ghost btn-sm" disabled={!blob} onClick={download}>Download</button>
      </header>
      {wordable && ws.me.can_write && !passage && (
        <div role="status" className="px-3 py-1.5 flex flex-wrap items-center gap-2 bg-pine-50">
          <p className="text-[12px] text-ink-soft flex-1 min-w-[180px]">{words.selected ? <>Selected: &ldquo;{words.selected.quote.slice(0, 70)}{words.selected.quote.length > 70 ? '…' : ''}&rdquo;</> : 'To comment on particular words, select them in the document.'}</p>
          {words.selected && (words.selected.quote.length > 1000
            ? <p className="text-[12px] text-brass-600">Select a shorter passage.</p>
            : <button className="btn-primary btn-sm" onClick={() => setPassage(words.selected)}>Comment on these words</button>)}
        </div>
      )}
      {marking && !draft && <p role="status" className="px-3 py-1.5 text-[12px] text-ink-soft bg-pine-50">Drag over the words or area you mean, or tap a single spot.</p>}
      {item.versions[0].id !== version.id && <p role="note" className="px-3 py-1.5 text-[12px] text-brass-600">This is an earlier version. Version {item.versions[0].no} is the latest.</p>}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className="flex-1 min-h-0 overflow-auto">
          {error && <p role="alert" className="p-4 text-[13px] text-clay-700">{error}</p>}
          {!blob && !error && <p role="status" className="p-4 text-[13px] text-ink-faint">Opening…</p>}
          {blob && kind === 'pdf' && <PdfPages blob={blob} marks={placed} draft={draft} picked={picked} marking={marking} onPick={pick} onDraw={setDraft} />}
          {blob && kind === 'docx' && <DocxBlob blob={blob} onReady={setHost} />}
          {blob && kind === 'image' && <ImageBlob blob={blob} alt={version.file_name} />}
          {blob && kind === 'text' && <TextBlob blob={blob} onReady={setHost} />}
          {blob && kind === 'other' && <p className="p-4 text-[13px] text-ink-soft">This kind of file cannot be shown here. Download it to open it on your device.</p>}
        </div>
        <aside ref={panel} aria-label="Comments on this version" className="max-h-[45%] lg:max-h-none lg:w-96 shrink-0 overflow-y-auto border-t lg:border-t-0 lg:border-l border-line p-3 space-y-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {draft && (
            <section className="card p-3" aria-label="New page comment">
              <p className="text-[13px] font-semibold text-ink mb-1">Comment on page {draft.page}</p>
              {draft.quote && <blockquote className="text-[12px] text-ink-faint border-l-2 border-brass-400 pl-2 mb-2 break-words">&ldquo;{draft.quote}&rdquo;</blockquote>}
              <CommentForm ws={ws} busy={busy} label="Comment on the marked place" onSubmit={submit} onCancel={() => setDraft(null)} />
            </section>
          )}
          {passage && (
            <section className="card p-3" aria-label="New comment on selected words">
              <p className="text-[13px] font-semibold text-ink mb-1">Comment on the selected words</p>
              <blockquote className="text-[12px] text-ink-faint border-l-2 border-brass-400 pl-2 mb-2 break-words">&ldquo;{passage.quote}&rdquo;</blockquote>
              <CommentForm ws={ws} busy={busy} label="Comment on the selected words" onSubmit={submitWords} onCancel={() => { setPassage(null); words.clear(); }} />
            </section>
          )}
          <p className="text-[12px] font-semibold text-ink">Version {version.no}: {here.length} comment{here.length === 1 ? '' : 's'}</p>
          {here.map((e) => (
            <div key={e.id} data-thread={e.id}>
              {numberOf(e.id) > 0 && <p className="text-[11.5px] text-ink-faint mb-0.5">Mark {numberOf(e.id)}</p>}
              <Thread ws={ws} busy={busy} act={act} marks={marks} e={e} active={picked === e.id} onShow={numberOf(e.id) > 0 ? () => show(e) : undefined} />
            </div>
          ))}
          {general.length > 0 && <p className="text-[12px] font-semibold text-ink">About the document, not one version</p>}
          {general.map((e) => <Thread key={e.id} ws={ws} busy={busy} act={act} marks={marks} e={e} />)}
          {ws.me.can_write && !draft && (
            <details className="card p-3">
              <summary className="text-[13px] font-semibold text-ink cursor-pointer">Comment on the whole document</summary>
              <div className="mt-2"><CommentForm ws={ws} busy={busy} label="Comment on this version" onSubmit={submit} /></div>
            </details>
          )}
          {elsewhere.length > 0 && (
            <div className="text-[12px] text-ink-faint">
              <p>Comments made on other versions stay with those versions:</p>
              <div className="flex flex-wrap gap-2 mt-1">
                {item.versions.filter((v) => v.id !== version.id).map((v) => {
                  const n = elsewhere.filter((e) => e.version_no === v.no).length;
                  return n ? <button key={v.id} className="btn-ghost btn-sm" onClick={() => onVersion(v.id)}>Version {v.no} ({n})</button> : null;
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>,
    document.body,
  );
}

interface PageProps { marks: Placed[]; draft: Draft | null; picked: string | null; marking: boolean; onPick: (id: string) => void; onDraw: (d: Draft) => void }

function PdfPages({ blob, ...p }: PageProps & { blob: Blob }) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let opened: PdfDoc | null = null;
    setDoc(null); setError('');
    blob.arrayBuffer().then((b) => openPdf(new Uint8Array(b))).then((d) => { opened = d; if (live) setDoc(d); else void (d as { destroy?: () => Promise<void> }).destroy?.(); })
      .catch(() => { if (live) setError('This PDF could not be displayed. It may be damaged or password protected.'); });
    return () => { live = false; void (opened as { destroy?: () => Promise<void> } | null)?.destroy?.(); };
  }, [blob]);
  /* Opened from a comment: bring its mark into view once the pages exist. */
  const first = useRef(p.picked);
  useEffect(() => { if (doc && first.current) requestAnimationFrame(() => document.getElementById(`mark-${first.current}`)?.scrollIntoView({ block: 'center' })); }, [doc]);
  if (error) return <p role="alert" className="p-4 text-[13px] text-clay-700">{error}</p>;
  if (!doc) return <p role="status" className="p-4 text-[13px] text-ink-faint">Reading the pages…</p>;
  return <div className="p-2 md:p-4 space-y-3">{Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} {...p} />)}</div>;
}

const round = (v: number) => Math.round(v * 10000) / 10000;
function boxFrom(a: [number, number], b: [number, number]): Box {
  let x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]);
  /* a tap, not a drag: a small box where they touched */
  if (w < 0.012 && h < 0.008) { x = a[0] - 0.02; y = a[1] - 0.01; w = 0.04; h = 0.02; }
  w = Math.min(1, Math.max(w, 0.01)); h = Math.min(1, Math.max(h, 0.008));
  x = Math.min(Math.max(x, 0), 1 - w); y = Math.min(Math.max(y, 0), 1 - h);
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}
const pct = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });

/** The words under the box, so a comment still reads sensibly away from the page. Scans have none. */
async function wordsIn(doc: PdfDoc, n: number, b: Box) {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const text = await page.getTextContent();
  const found: string[] = [];
  for (const it of text.items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [x, y] = view.convertToViewportPoint(it.transform[4], it.transform[5]);
    const left = x / view.width, right = (x + it.width) / view.width, middle = (y - it.height / 2) / view.height;
    if (middle >= b.y && middle <= b.y + b.h && right > b.x && left < b.x + b.w) found.push(it.str);
  }
  return found.join(' ').replace(/\s+/g, ' ').trim().slice(0, 1000);
}

function PdfPage({ doc, n, marks, draft, picked, marking, onPick, onDraw }: PageProps & { doc: PdfDoc; n: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<[number, number] | null>(null);
  const [drag, setDrag] = useState<Box | null>(null);
  const [ratio, setRatio] = useState(1 / Math.SQRT2);
  const [near, setNear] = useState(n <= 2);

  useEffect(() => {
    if (near) return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: '800px' });
    o.observe(holder.current!);
    return () => o.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let live = true;
    void doc.getPage(n).then((page) => {
      const c = canvas.current;
      if (!live || !c) return;
      const view = page.getViewport({ scale: 1.5 });
      c.width = view.width; c.height = view.height;
      setRatio(view.width / view.height);
      task = page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: view });
      task.promise.catch(() => {});
    }).catch(() => {});
    return () => { live = false; task?.cancel(); };
  }, [near, doc, n]);

  const at = (e: ReactPointerEvent): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const finish = async (box: Box) => {
    const quote = await wordsIn(doc, n, box).catch(() => '');
    onDraw({ page: n, box, quote });
  };

  return (
    <div ref={holder} role="group" aria-label={`Page ${n}`} className="relative mx-auto w-full max-w-[900px] bg-white shadow" style={{ aspectRatio: ratio }}>
      <canvas ref={canvas} className="office-pdf-page absolute inset-0 w-full h-full" />
      {marks.filter((m) => m.page === n).map((m) => (
        <button key={m.id} id={`mark-${m.id}`} onClick={() => onPick(m.id)} aria-label={`Mark ${m.n} on page ${n}${m.resolved ? ', resolved' : ''}`} style={pct(m)}
          className={cx('absolute rounded-sm border-2 cursor-pointer', m.resolved ? 'border-emerald-600/50 bg-emerald-400/10' : 'border-amber-500 bg-amber-300/25', picked === m.id && 'ring-4 ring-sky-500/60')}>
          <span className="absolute -top-2.5 -left-2.5 grid place-items-center w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-bold">{m.n}</span>
        </button>
      ))}
      {draft?.page === n && <div className="absolute rounded-sm border-2 border-dashed border-sky-600 bg-sky-400/20" style={pct(draft.box)} />}
      {marking && (
        <div data-testid={`draw-${n}`} className="absolute inset-0 cursor-crosshair touch-none"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e); setDrag(null); }}
          onPointerMove={(e) => { if (start.current) setDrag(boxFrom(start.current, at(e))); }}
          onPointerUp={(e) => { const from = start.current; if (!from) return; start.current = null; setDrag(null); void finish(boxFrom(from, at(e))); }}
          onPointerCancel={() => { start.current = null; setDrag(null); }}>
          {drag && <div className="absolute border-2 border-sky-600 bg-sky-400/20" style={pct(drag)} />}
          <button type="button" className="btn-ghost btn-sm absolute top-1 right-1 !bg-white !text-slate-900" onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onDraw({ page: n, box: { x: 0, y: 0, w: 1, h: 1 }, quote: '' })}>Comment on page {n}</button>
        </div>
      )}
    </div>
  );
}

function DocxBlob({ blob, onReady }: { blob: Blob; onReady: (host: HTMLElement) => void }) {
  const [data, setData] = useState<ArrayBuffer | null>(null);
  useEffect(() => { let live = true; void blob.arrayBuffer().then((b) => { if (live) setData(b); }); return () => { live = false; }; }, [blob]);
  return data ? <DocxView data={data} onReady={onReady} /> : null;
}
function ImageBlob({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url ? <img src={url} alt={alt} className="block mx-auto max-w-full h-auto p-2" /> : null;
}
function TextBlob({ blob, onReady }: { blob: Blob; onReady: (host: HTMLElement) => void }) {
  const [text, setText] = useState('');
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => { if (text && pre.current) onReady(pre.current); }, [text, onReady]);
  useEffect(() => { let live = true; void blob.slice(0, TEXT_LIMIT).text().then((t) => { if (live) setText(t); }); return () => { live = false; }; }, [blob]);
  return (
    <>
      {blob.size > TEXT_LIMIT && <p className="px-4 pt-3 text-[12px] text-brass-600">Only the first part of this file is shown. Download it to read the rest.</p>}
      <pre ref={pre} className="p-4 text-[12.5px] text-ink whitespace-pre-wrap break-words">{text}</pre>
    </>
  );
}
