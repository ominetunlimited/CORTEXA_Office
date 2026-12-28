/* Draw, type or upload a signature. It is used on the page and not kept anywhere else. */
import { useRef, useState } from 'react';

export default function SignaturePad({ onDone, onClose }: { onDone: (png: string, ratio: number) => void; onClose: () => void }) {
  const pad = useRef<HTMLCanvasElement>(null);
  const [name, setName] = useState('');
  const [drawn, setDrawn] = useState(false);
  const ctx = () => pad.current!.getContext('2d')!;
  const at = (e: React.PointerEvent) => { const b = pad.current!.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * 600, ((e.clientY - b.top) / b.height) * 200] as const; };
  const clear = () => { ctx().clearRect(0, 0, 600, 200); setDrawn(false); setName(''); };
  const type = (v: string) => {
    setName(v); ctx().clearRect(0, 0, 600, 200);
    ctx().font = "italic 64px 'Segoe Script', 'Snell Roundhand', 'Dancing Script', cursive"; ctx().fillStyle = '#10206b'; ctx().textBaseline = 'middle'; ctx().fillText(v, 16, 100, 568);
    setDrawn(!!v.trim());
  };
  const upload = async (file?: File) => {
    if (!file) return;
    const bitmap = await createImageBitmap(file), k = Math.min(600 / bitmap.width, 200 / bitmap.height);
    ctx().clearRect(0, 0, 600, 200); ctx().drawImage(bitmap, 0, 0, bitmap.width * k, bitmap.height * k);
    // White paper becomes transparent, leaving the ink.
    const img = ctx().getImageData(0, 0, 600, 200);
    for (let i = 0; i < img.data.length; i += 4) if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 600) img.data[i + 3] = 0;
    ctx().putImageData(img, 0, 0); setDrawn(true);
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" aria-label="Signature">
      <div className="card w-full max-w-xl p-4 space-y-2">
        <h2 className="font-bold">Your signature</h2>
        <canvas ref={pad} width={600} height={200} aria-label="Draw your signature" className="w-full rounded border border-line bg-white touch-none cursor-crosshair"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const c = ctx(); c.strokeStyle = '#10206b'; c.lineWidth = 3; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(...at(e)); }}
          onPointerMove={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; ctx().lineTo(...at(e)); ctx().stroke(); setDrawn(true); }} />
        <input className="input w-full" placeholder="Or type your name" aria-label="Type your name" value={name} onChange={(e) => type(e.target.value)} />
        <label className="block text-xs">Or upload a picture of it <input type="file" accept="image/*" onChange={(e) => void upload(e.target.files?.[0])} /></label>
        <p className="text-xs text-ink-soft">This places a picture of a signature. For a signature that can be verified, use Protect and export, then Sign with certificate.</p>
        <div className="flex justify-end gap-2"><button className="btn-ghost btn-sm" onClick={clear}>Clear</button><button className="btn-ghost btn-sm" onClick={onClose}>Cancel</button><button className="btn-primary btn-sm" disabled={!drawn} onClick={() => onDone(pad.current!.toDataURL('image/png'), 3)}>Place on page</button></div>
      </div>
    </div>
  );
}
