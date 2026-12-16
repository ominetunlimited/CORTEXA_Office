import React, { useEffect, useRef, useState } from 'react';
import { fullQuad, isFullQuad, type CropState, type Pt, type Quad } from '../../scan/model';
import { isConvex } from '../../scan/geometry';

/* Manual crop. Nothing is cropped unless the person moves a handle.
   Rectangle mode: a corner moves its two sides, an edge moves one side, the box can be dragged whole.
   Straighten mode: each corner moves freely, for tilted or angled pages.
   A magnifier follows the finger or pointer while a handle is dragged. */

type Mode = 'rect' | 'straighten';
type Drag = { kind: 'corner'; i: number } | { kind: 'edge'; side: 'top' | 'right' | 'bottom' | 'left' } | { kind: 'body'; start: Pt; quad: Quad };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const MIN = 0.03;
const bbox = (q: Quad) => { const xs = q.map((p) => p.x), ys = q.map((p) => p.y); return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) }; };
const fromBox = (b: { l: number; t: number; r: number; b: number }): Quad => [{ x: b.l, y: b.t }, { x: b.r, y: b.t }, { x: b.r, y: b.b }, { x: b.l, y: b.b }];

export function CropEditor({ canvas, crop, mode, onChange }: { canvas: HTMLCanvasElement; crop: CropState | null; mode: Mode; onChange: (c: CropState | null) => void }) {
  const wrap = useRef<HTMLDivElement>(null); const view = useRef<HTMLCanvasElement>(null); const loupe = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null); const [active, setActive] = useState<Pt | null>(null);
  const quad = crop?.quad ?? fullQuad();
  const ratio = canvas.width / canvas.height;

  useEffect(() => { const c = view.current; if (!c) return; c.width = canvas.width; c.height = canvas.height; c.getContext('2d')!.drawImage(canvas, 0, 0); }, [canvas]);

  const commit = (q: Quad) => onChange(isFullQuad(q) && mode === 'rect' ? null : { mode, quad: q });
  const at = (e: React.PointerEvent): Pt => { const r = wrap.current!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }; };

  const move = (e: React.PointerEvent) => {
    if (!drag) return; const p = at(e); setActive(p);
    if (drag.kind === 'body') {
      const b = bbox(drag.quad); const dx = clamp(p.x - drag.start.x, -b.l, 1 - b.r), dy = clamp(p.y - drag.start.y, -b.t, 1 - b.b);
      commit(drag.quad.map((q) => ({ x: q.x + dx, y: q.y + dy })) as Quad); return;
    }
    if (mode === 'straighten') {
      if (drag.kind !== 'corner') return;
      const q = quad.map((x) => ({ ...x })) as Quad; q[drag.i] = p; if (isConvex(q)) commit(q); return;
    }
    const b = bbox(quad);
    if (drag.kind === 'corner') {
      if (drag.i === 0 || drag.i === 3) b.l = Math.min(p.x, b.r - MIN); else b.r = Math.max(p.x, b.l + MIN);
      if (drag.i === 0 || drag.i === 1) b.t = Math.min(p.y, b.b - MIN); else b.b = Math.max(p.y, b.t + MIN);
    } else if (drag.kind === 'edge') {
      if (drag.side === 'left') b.l = Math.min(p.x, b.r - MIN); if (drag.side === 'right') b.r = Math.max(p.x, b.l + MIN);
      if (drag.side === 'top') b.t = Math.min(p.y, b.b - MIN); if (drag.side === 'bottom') b.b = Math.max(p.y, b.t + MIN);
    }
    commit(fromBox(b));
  };

  /* magnifier */
  useEffect(() => {
    const c = loupe.current; if (!c || !active) return; const ctx = c.getContext('2d')!;
    const span = 0.07; const sw = span * canvas.width, sh = sw; const sx = active.x * canvas.width - sw / 2, sy = active.y * canvas.height - sh / 2;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(220,30,30,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(c.width / 2, 0); ctx.lineTo(c.width / 2, c.height); ctx.moveTo(0, c.height / 2); ctx.lineTo(c.width, c.height / 2); ctx.stroke();
  }, [active, canvas]);

  const nudge = (apply: (q: Quad, dx: number, dy: number) => Quad) => (e: React.KeyboardEvent) => {
    const k: Record<string, [number, number]> = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] };
    const d = k[e.key]; if (!d) return; e.preventDefault(); commit(apply(quad, d[0], d[1]));
  };
  const cornerNudge = (i: number) => nudge((q, dx, dy) => {
    if (mode === 'straighten') { const n = q.map((x) => ({ ...x })) as Quad; n[i] = { x: clamp(n[i].x + dx), y: clamp(n[i].y + dy) }; return isConvex(n) ? n : q; }
    const b = bbox(q); if (i === 0 || i === 3) b.l = clamp(Math.min(b.l + dx, b.r - MIN)); else b.r = clamp(Math.max(b.r + dx, b.l + MIN));
    if (i === 0 || i === 1) b.t = clamp(Math.min(b.t + dy, b.b - MIN)); else b.b = clamp(Math.max(b.b + dy, b.t + MIN)); return fromBox(b);
  });
  const edgeNudge = (side: 'top' | 'right' | 'bottom' | 'left') => nudge((q, dx, dy) => {
    const b = bbox(q);
    if (side === 'left') b.l = clamp(Math.min(b.l + dx, b.r - MIN)); if (side === 'right') b.r = clamp(Math.max(b.r + dx, b.l + MIN));
    if (side === 'top') b.t = clamp(Math.min(b.t + dy, b.b - MIN)); if (side === 'bottom') b.b = clamp(Math.max(b.b + dy, b.t + MIN)); return fromBox(b);
  });

  const b = bbox(quad);
  const edges: { side: 'top' | 'right' | 'bottom' | 'left'; x: number; y: number }[] = [
    { side: 'top', x: (b.l + b.r) / 2, y: b.t }, { side: 'right', x: b.r, y: (b.t + b.b) / 2 }, { side: 'bottom', x: (b.l + b.r) / 2, y: b.b }, { side: 'left', x: b.l, y: (b.t + b.b) / 2 },
  ];
  const poly = quad.map((p) => `${p.x},${p.y}`).join(' ');
  const loupeLeft = active ? active.x < 0.5 : false;
  const handle = 'absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center touch-none cursor-pointer';

  return (
    <div className="relative mx-auto select-none" style={{ width: '100%', maxWidth: `calc(min(62vh, 580px) * ${ratio})`, aspectRatio: String(ratio) }}>
      <div ref={wrap} className="absolute inset-0 touch-none" onPointerMove={move}
        onPointerUp={() => { setDrag(null); setActive(null); }} onPointerCancel={() => { setDrag(null); setActive(null); }}>
        <canvas ref={view} className="absolute inset-0 w-full h-full" aria-label="The whole captured page. Drag the handles to crop." role="img" />
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <path d={`M0 0H1V1H0Z M${quad[0].x} ${quad[0].y}L${quad[1].x} ${quad[1].y}L${quad[2].x} ${quad[2].y}L${quad[3].x} ${quad[3].y}Z`} fillRule="evenodd" fill="rgba(0,0,0,.45)" />
          <polygon points={poly} fill="none" stroke="#fff" strokeWidth="0.004" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
        </svg>
        {/* drag the whole box */}
        <div className="absolute cursor-move touch-none" style={{ left: `${b.l * 100}%`, top: `${b.t * 100}%`, width: `${(b.r - b.l) * 100}%`, height: `${(b.b - b.t) * 100}%` }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ kind: 'body', start: at(e), quad }); setActive(at(e)); }} />
        {mode === 'rect' && edges.map((h) => (
          <button key={h.side} type="button" aria-label={`Move the ${h.side} edge`} onKeyDown={edgeNudge(h.side)}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ kind: 'edge', side: h.side }); setActive(at(e)); }}
            className={handle} style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: 44, height: 44 }}>
            <span className="block rounded-full bg-white border-2 border-pine-700 shadow" style={{ width: h.side === 'top' || h.side === 'bottom' ? 26 : 10, height: h.side === 'top' || h.side === 'bottom' ? 10 : 26 }} />
          </button>
        ))}
        {quad.map((p, i) => (
          <button key={i} type="button" aria-label={`Move the ${['top left', 'top right', 'bottom right', 'bottom left'][i]} corner`} onKeyDown={cornerNudge(i)}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ kind: 'corner', i }); setActive(at(e)); }}
            className={handle} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: 48, height: 48 }}>
            <span className="block rounded-full bg-white border-[3px] border-pine-700 shadow" style={{ width: 24, height: 24 }} />
          </button>
        ))}
      </div>
      {active && (
        <canvas ref={loupe} width={120} height={120} aria-hidden="true"
          className="absolute top-2 rounded-full border-2 border-white shadow-lg pointer-events-none bg-white" style={{ width: 96, height: 96, [loupeLeft ? 'right' : 'left']: 8 }} />
      )}
    </div>
  );
}
