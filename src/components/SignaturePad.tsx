import { useEffect, useRef, useState } from 'react';

/** Draw a signature with a finger, stylus or mouse. Returns a transparent PNG data URL, or null when cleared. */
export function SignaturePad({ value, onChange }: { value: string | null; onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const c = ref.current; if (!c) return; const g = c.getContext('2d'); if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    if (value) { const img = new Image(); img.onload = () => { const k = Math.min(c.width / img.width, c.height / img.height); g.drawImage(img, 0, 0, img.width * k, img.height * k); }; img.src = value; }
  }, [value]);
  const pos = (e: React.PointerEvent) => { const c = ref.current!; const r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height }; };
  const down = (e: React.PointerEvent) => { const g = ref.current?.getContext('2d'); if (!g) return; drawing.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); const p = pos(e); g.beginPath(); g.moveTo(p.x, p.y); g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0B2A5B'; };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const g = ref.current?.getContext('2d'); if (!g) return; const p = pos(e); g.lineTo(p.x, p.y); g.stroke(); setDirty(true); };
  const up = () => { if (!drawing.current) return; drawing.current = false; if (dirty && ref.current) onChange(ref.current.toDataURL('image/png')); };
  const clear = () => { const c = ref.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); setDirty(false); onChange(null); };
  return (
    <div>
      <canvas ref={ref} width={600} height={180} aria-label="Signature drawing area" className="w-full max-w-md h-[110px] rounded-lg border border-line bg-white touch-none cursor-crosshair"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <button type="button" className="btn-ghost mt-1" onClick={clear}>Clear signature</button>
    </div>
  );
}
