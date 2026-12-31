import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './ui';
import { IcCheck, IcRestore, IcRotateCw, IcX } from './icons';
import { cx } from '../lib/utils';

export type CropPreset = 'square' | 'wide' | 'banner' | 'circle';
export type CropBgFill = 'transparent' | 'white' | 'dark';

interface ImageCropperModalProps {
  open: boolean;
  src: string;
  title?: string;
  defaultPreset?: CropPreset;
  allowPresets?: CropPreset[];
  defaultBg?: CropBgFill;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}

const PRESET_META: Record<CropPreset, { label: string; aspect: number; outW: number; outH: number; circle?: boolean }> = {
  square: { label: 'Square 1:1', aspect: 1, outW: 512, outH: 512 },
  circle: { label: 'Round', aspect: 1, outW: 512, outH: 512, circle: true },
  wide: { label: 'Wide 3:1', aspect: 3, outW: 900, outH: 300 },
  banner: { label: 'Banner 16:9', aspect: 16 / 9, outW: 1280, outH: 720 },
};

/* Interactive client-side canvas cropper for organisation logos, hero banners,
   and blog cover images. Supports drag-to-pan (mouse & touch), zoom, 90° rotate,
   aspect presets, and transparent/white/dark PNG fill. Zero external libraries. */
export function ImageCropperModal({
  open,
  src,
  title = 'Crop & position image',
  defaultPreset = 'square',
  allowPresets = ['square', 'wide', 'circle'],
  defaultBg = 'transparent',
  onCancel,
  onApply,
}: ImageCropperModalProps) {
  const [preset, setPreset] = useState<CropPreset>(defaultPreset);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [bgFill, setBgFill] = useState<CropBgFill>(defaultBg);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [imgErr, setImgErr] = useState('');
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false, sx: 0, sy: 0, ox: 0, oy: 0,
  });
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !src) return;
    setPreset(defaultPreset);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setBgFill(defaultBg);
    setImgErr('');
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => setImgEl(im);
    im.onerror = () => setImgErr('Could not load that image for cropping.');
    im.src = src;
  }, [open, src, defaultPreset, defaultBg]);

  const meta = PRESET_META[preset];

  const fitScale = useCallback((im: HTMLImageElement, viewW: number, viewH: number, rotDeg: number) => {
    const swapped = rotDeg % 180 !== 0;
    const natW = swapped ? im.naturalHeight : im.naturalWidth;
    const natH = swapped ? im.naturalWidth : im.naturalHeight;
    if (!natW || !natH) return 1;
    // Use "contain" base scale for logos so nothing gets clipped unintentionally on open
    return Math.min(viewW / natW, viewH / natH) * (defaultPreset === 'banner' ? 1.0 : 0.92);
  }, [defaultPreset]);

  const coverScale = useCallback((im: HTMLImageElement, viewW: number, viewH: number, rotDeg: number) => {
    const swapped = rotDeg % 180 !== 0;
    const natW = swapped ? im.naturalHeight : im.naturalWidth;
    const natH = swapped ? im.naturalWidth : im.naturalHeight;
    if (!natW || !natH) return 1;
    return Math.max(viewW / natW, viewH / natH);
  }, []);

  const stageDims = useMemoDims(meta.aspect);

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    setOffset({
      x: dragRef.current.ox + (e.clientX - dragRef.current.sx),
      y: dragRef.current.oy + (e.clientY - dragRef.current.sy),
    });
  };

  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleApply = () => {
    if (!imgEl) return;
    const canvas = document.createElement('canvas');
    canvas.width = meta.outW;
    canvas.height = meta.outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (meta.circle) {
      ctx.beginPath();
      ctx.arc(meta.outW / 2, meta.outH / 2, Math.min(meta.outW, meta.outH) / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
    }

    if (bgFill === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, meta.outW, meta.outH);
    } else if (bgFill === 'dark') {
      ctx.fillStyle = '#140e38';
      ctx.fillRect(0, 0, meta.outW, meta.outH);
    }

    const baseScale = preset === 'banner'
      ? coverScale(imgEl, meta.outW, meta.outH, rotation)
      : fitScale(imgEl, meta.outW, meta.outH, rotation);
    const ratioX = meta.outW / stageDims.w;
    const ratioY = meta.outH / stageDims.h;

    ctx.save();
    ctx.translate(meta.outW / 2 + offset.x * ratioX, meta.outH / 2 + offset.y * ratioY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(baseScale * zoom, baseScale * zoom);
    ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2);
    ctx.restore();

    const useJpeg = preset === 'banner' && bgFill !== 'transparent';
    const dataUrl = useJpeg ? canvas.toDataURL('image/jpeg', 0.88) : canvas.toDataURL('image/png');
    onApply(dataUrl);
  };

  if (!open) return null;

  const previewScale = imgEl
    ? (preset === 'banner'
      ? coverScale(imgEl, stageDims.w, stageDims.h, rotation)
      : fitScale(imgEl, stageDims.w, stageDims.h, rotation)) * zoom
    : 1;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      w="max-w-xl"
      title={title}
      subtitle="Drag to reposition, zoom to frame, and choose the best aspect ratio."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onCancel}>
            <IcX size={13} /> Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!imgEl || Boolean(imgErr)} onClick={handleApply}>
            <IcCheck size={14} /> Apply crop
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Preset Selector */}
        {allowPresets.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {allowPresets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => { setPreset(p); setOffset({ x: 0, y: 0 }); }}
                className={cx(
                  'px-3 py-1.5 rounded-[9px] text-[12px] font-medium border cursor-pointer transition-colors',
                  preset === p
                    ? 'bg-surface-elevated border-pine-600/70 text-ink font-semibold'
                    : 'border-line text-ink-soft hover:text-ink',
                )}
              >
                {PRESET_META[p].label}
              </button>
            ))}
          </div>
        )}

        {/* Interactive Stage */}
        <div className="flex justify-center">
          <div
            ref={stageRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={cx(
              'relative overflow-hidden border-2 border-dashed border-pine-600/50 select-none touch-none cursor-grab active:cursor-grabbing',
              meta.circle ? 'rounded-full' : 'rounded-2xl',
            )}
            style={{
              width: stageDims.w,
              height: stageDims.h,
              background:
                bgFill === 'white'
                  ? '#ffffff'
                  : bgFill === 'dark'
                    ? '#140e38'
                    : 'repeating-conic-gradient(rgba(128,128,128,0.16) 0% 25%, transparent 0% 50%) 50% / 16px 16px',
            }}
          >
            {imgErr ? (
              <div className="absolute inset-0 grid place-items-center p-4 text-center text-[12.5px] text-clay-600">
                {imgErr}
              </div>
            ) : imgEl ? (
              <img
                src={src}
                alt="Crop preview"
                draggable={false}
                className="pointer-events-none max-w-none absolute left-1/2 top-1/2"
                style={{
                  width: imgEl.naturalWidth,
                  height: imgEl.naturalHeight,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${previewScale})`,
                }}
              />
            ) : (
              <div className="absolute inset-0 grid place-items-center text-[12px] text-ink-faint">Loading image…</div>
            )}
            {/* Subtle rule-of-thirds crop guide */}
            <div className="pointer-events-none absolute inset-0 border border-white/25 rounded-[inherit]" aria-hidden="true">
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/15" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/15" />
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="grid sm:grid-cols-2 gap-3 pt-1">
          <label className="space-y-1">
            <span className="flex justify-between text-[11.5px] font-medium text-ink-soft">
              <span>Zoom</span>
              <span className="font-mono tabular-nums">{zoom.toFixed(2)}×</span>
            </span>
            <input
              type="range"
              min={0.5}
              max={3.5}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full accent-pine-600 cursor-pointer"
            />
          </label>

          <div className="space-y-1">
            <span className="block text-[11.5px] font-medium text-ink-soft">Background</span>
            <div className="flex items-center gap-1.5">
              {([
                ['transparent', 'Transparent'],
                ['white', 'White'],
                ['dark', 'Dark'],
              ] as [CropBgFill, string][]).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setBgFill(val)}
                  className={cx(
                    'flex-1 h-8 rounded-[8px] text-[11px] font-medium border cursor-pointer transition-colors',
                    bgFill === val
                      ? 'bg-surface-elevated border-pine-600/70 text-ink font-semibold'
                      : 'border-line text-ink-soft hover:text-ink',
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-line-soft">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => setRotation((r) => (r + 90) % 360)}
          >
            <IcRotateCw size={12} /> Rotate 90°
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={handleReset}
          >
            <IcRestore size={12} /> Reset framing
          </button>
        </div>
      </div>
    </Modal>
  );
}

function useMemoDims(aspect: number) {
  const maxW = 420;
  const maxH = 260;
  if (aspect >= 1) {
    const w = Math.min(maxW, Math.round(maxH * aspect));
    const h = Math.round(w / aspect);
    return { w, h };
  }
  return { w: maxH, h: maxH };
}
