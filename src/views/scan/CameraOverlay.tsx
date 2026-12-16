import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IcBolt, IcGrid, IcUpload } from '../../components/icons';

/* Full-screen camera. Manual shutter only. Nothing is cropped or straightened at capture.
   Torch and focus use the camera controls where the browser exposes them (Android Chrome does,
   iPhone Safari does not). The phone's own camera app is always offered as a fallback. */

type Caps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };

export function CameraOverlay({ onShot, onClose, single }: { onShot: (b: Blob) => void | Promise<void>; onClose: () => void; single?: boolean }) {
  const video = useRef<HTMLVideoElement>(null); const stream = useRef<MediaStream | null>(null); const fileIn = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState(''); const [torch, setTorch] = useState(false); const [canTorch, setCanTorch] = useState(false);
  const [grid, setGrid] = useState(true); const [level, setLevel] = useState(false); const [tilt, setTilt] = useState<{ x: number; y: number } | null>(null);
  const [count, setCount] = useState(0); const [busy, setBusy] = useState(false); const [flash, setFlash] = useState(false);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => {
    let dead = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setErr('The camera needs a secure (HTTPS) connection and a browser that allows it. You can still use your phone camera app below.'); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 2160 } }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s; if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        const caps = (s.getVideoTracks()[0]?.getCapabilities?.() ?? {}) as Caps; setCanTorch(!!caps.torch);
      } catch (e) {
        const n = (e as DOMException).name;
        setErr(n === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again. You can also use your phone camera app below.'
          : n === 'NotFoundError' ? 'No camera was found on this device. Import a photo or a scanned file instead.'
          : 'The camera could not be started. Close other apps that use it and try again, or use your phone camera app below.');
      }
    })();
    return () => { dead = true; stop(); };
  }, []);

  useEffect(() => {
    if (!level) return;
    const h = (e: DeviceOrientationEvent) => setTilt({ x: e.gamma ?? 0, y: e.beta ?? 0 });
    const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    (async () => { try { if (D.requestPermission && (await D.requestPermission()) !== 'granted') { setLevel(false); return; } window.addEventListener('deviceorientation', h); } catch { setLevel(false); } })();
    return () => window.removeEventListener('deviceorientation', h);
  }, [level]);

  const toggleTorch = async () => {
    const t = stream.current?.getVideoTracks()[0]; if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { setErr('The torch could not be switched.'); }
  };
  const focusAt = async () => {
    const t = stream.current?.getVideoTracks()[0]; const caps = (t?.getCapabilities?.() ?? {}) as Caps;
    if (t && caps.focusMode?.includes('single-shot')) { try { await t.applyConstraints({ advanced: [{ focusMode: 'single-shot' } as MediaTrackConstraintSet] }); } catch { /* not supported */ } }
  };

  const shoot = useCallback(async () => {
    const v = video.current; const t = stream.current?.getVideoTracks()[0]; if (!v || !t || busy) return;
    setBusy(true); setFlash(true); setTimeout(() => setFlash(false), 120);
    try {
      let blob: Blob | null = null;
      const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture;
      if (IC) { try { blob = await new IC(t).takePhoto(); } catch { blob = null; } } // full sensor resolution where available
      if (!blob) {
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0);
        blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
      }
      if (!blob) throw new Error('empty');
      await onShot(blob); setCount((n) => n + 1);
      if (single) onClose();
    } catch { setErr('The photo could not be taken. Try again, or use your phone camera app below.'); } finally { setBusy(false); }
  }, [busy, onShot, onClose, single]);

  const flat = tilt ? Math.hypot(tilt.x, tilt.y) < 3 : false;
  return (
    <div className="fixed inset-0 z-[60] bg-black text-white flex flex-col" role="dialog" aria-modal="true" aria-label="Camera">
      <div className="flex items-center justify-between px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2">
        <button onClick={() => { stop(); onClose(); }} className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-white/15 text-sm font-semibold cursor-pointer">Cancel</button>
        <span className="text-xs opacity-80" aria-live="polite">{single ? 'Retake this page' : count ? `${count} captured` : 'Hold steady, then press the shutter'}</span>
        <button onClick={() => { stop(); onClose(); }} className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-white text-black text-sm font-semibold cursor-pointer">{count ? 'Done' : 'Close'}</button>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden" onClick={focusAt}>
        <video ref={video} playsInline muted autoPlay className="max-w-full max-h-full object-contain" />
        {grid && <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.35) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.35) 1px,transparent 1px)', backgroundSize: '33.333% 33.333%' }} aria-hidden="true" />}
        {level && tilt && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 w-16 h-16 rounded-full border-2 border-white/70 pointer-events-none" aria-label={flat ? 'Level' : 'Not level'}>
            <span className={`absolute w-4 h-4 rounded-full ${flat ? 'bg-green-400' : 'bg-amber-300'}`} style={{ left: `calc(50% + ${Math.max(-24, Math.min(24, tilt.x * 1.5))}px - 8px)`, top: `calc(50% + ${Math.max(-24, Math.min(24, tilt.y * 1.5))}px - 8px)` }} />
          </div>
        )}
        {flash && <div className="absolute inset-0 bg-white/70 pointer-events-none" />}
        {err && <div role="alert" className="absolute inset-x-3 top-3 rounded-lg bg-red-600/95 text-sm p-3">{err}</div>}
      </div>
      <div className="px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-2">
        <div className="flex gap-2">
          <button onClick={() => setGrid((g) => !g)} aria-pressed={grid} aria-label="Grid" className={`min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center cursor-pointer ${grid ? 'bg-white text-black' : 'bg-white/15'}`}><IcGrid size={20} /></button>
          <button onClick={() => setLevel((l) => !l)} aria-pressed={level} aria-label="Level guide" className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${level ? 'bg-white text-black' : 'bg-white/15'}`}>Level</button>
          {canTorch && <button onClick={toggleTorch} aria-pressed={torch} aria-label="Torch" className={`min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center cursor-pointer ${torch ? 'bg-yellow-300 text-black' : 'bg-white/15'}`}><IcBolt size={20} /></button>}
        </div>
        <button onClick={shoot} disabled={busy || !!(err && !stream.current)} aria-label="Take photo" className="w-[72px] h-[72px] rounded-full border-4 border-white bg-white/20 active:bg-white/50 disabled:opacity-40 cursor-pointer" />
        <div>
          <input ref={fileIn} type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { await onShot(f); setCount((n) => n + 1); if (single) onClose(); } }} />
          <button onClick={() => fileIn.current?.click()} className="min-h-[44px] px-3 rounded-lg bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"><IcUpload size={16} /> Phone camera app</button>
        </div>
      </div>
    </div>
  );
}

