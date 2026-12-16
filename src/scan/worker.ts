/* CORTEXA Scan: pixel worker. Cropping, perspective correction, filters and adjustments run here,
   off the main thread, so a long batch never freezes the interface. */
import { applyAdjust, applyFilter, type Pixels } from './filters.ts';
import { cropRect, quadSize, warpQuad } from './geometry.ts';
import type { Adjust, FilterId, Quad } from './model.ts';

export interface JobIn { id: number; buf: ArrayBuffer; width: number; height: number; crop: { mode: 'rect' | 'straighten'; quad: Quad } | null; filter: FilterId; adjust: Adjust }
export interface JobOut { id: number; buf?: ArrayBuffer; width?: number; height?: number; error?: string }

self.onmessage = (e: MessageEvent<JobIn>) => {
  const j = e.data;
  try {
    let px: Pixels = { data: new Uint8ClampedArray(j.buf), width: j.width, height: j.height };
    if (j.crop) {
      // The quad arrives in pixel coordinates of the oriented image.
      const q = j.crop.quad;
      if (j.crop.mode === 'rect') {
        const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
        px = cropRect(px, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      } else {
        const { w, h } = quadSize(q);
        px = warpQuad(px, q, w, h);
      }
    }
    applyFilter(px, j.filter);
    applyAdjust(px, j.adjust);
    const out: JobOut = { id: j.id, buf: px.data.buffer as ArrayBuffer, width: px.width, height: px.height };
    (self as unknown as Worker).postMessage(out, [px.data.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: j.id, error: err instanceof Error ? err.message : 'Processing failed.' } satisfies JobOut);
  }
};
