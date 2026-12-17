/* CORTEXA Scan: geometry. Perspective correction for Straighten mode and plain rectangular crops. */
import type { Pt, Quad } from './model.ts';
import type { Pixels } from './filters.ts';

/** Solves the 3x3 homography mapping four source points to four destination points. */
export function homography(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]; const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c]; if (Math.abs(d) < 1e-12) throw new Error('The four corners do not form a usable shape.');
    for (let k = c; k <= n; k++) A[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; if (f !== 0) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return [...A.map((r) => r[n]), 1];
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Output size for a quad in pixels: the longer of each pair of opposite edges, so no detail is thrown away. */
export function quadSize(q: Quad): { w: number; h: number } {
  return { w: Math.max(1, Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])))), h: Math.max(1, Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])))) };
}

export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cr === 0) return false; const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
}

/** Axis-aligned crop. Coordinates are rounded outward so the chosen area is never trimmed short. */
export function cropRect(src: Pixels, x0: number, y0: number, x1: number, y1: number): Pixels {
  const l = Math.max(0, Math.floor(x0)), t = Math.max(0, Math.floor(y0)), r = Math.min(src.width, Math.ceil(x1)), b = Math.min(src.height, Math.ceil(y1));
  const w = Math.max(1, r - l), h = Math.max(1, b - t); const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(src.data.subarray(((t + y) * src.width + l) * 4, ((t + y) * src.width + l + w) * 4), y * w * 4);
  return { data: out, width: w, height: h };
}

/** Perspective warp of a quad (pixel coordinates in src) onto an upright rectangle, bilinear sampling. */
export function warpQuad(src: Pixels, q: Quad, outW: number, outH: number): Pixels {
  const H = homography([{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }], q); // output -> source
  const out = new Uint8ClampedArray(outW * outH * 4); const { data, width, height } = src;
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const px = x + 0.5, py = y + 0.5;
    const d = H[6] * px + H[7] * py + H[8];
    const sx = (H[0] * px + H[1] * py + H[2]) / d - 0.5, sy = (H[3] * px + H[4] * py + H[5]) / d - 0.5;
    const o = (y * outW + x) * 4;
    if (sx < -0.5 || sy < -0.5 || sx > width - 0.5 || sy > height - 0.5) { out[o] = out[o + 1] = out[o + 2] = 255; out[o + 3] = 255; continue; }
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(sx))), y0 = Math.max(0, Math.min(height - 1, Math.floor(sy)));
    const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, sx - x0)), ty = Math.max(0, Math.min(1, sy - y0));
    for (let c = 0; c < 3; c++) {
      const a = data[(y0 * width + x0) * 4 + c], b = data[(y0 * width + x1) * 4 + c], cc = data[(y1 * width + x0) * 4 + c], dd = data[(y1 * width + x1) * 4 + c];
      out[o + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd * tx) * ty;
    }
    out[o + 3] = 255;
  }
  return { data: out, width: outW, height: outH };
}
