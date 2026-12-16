/* CORTEXA Scan: pixel filters. Pure functions on RGBA data, no DOM, so they run in a Web Worker and in tests.
   Design rules:
   - Original never touches a pixel.
   - Filters that lift paper (Perfect, B&W2, B&W3) fade out where the surroundings are dark, so a dark desk
     around an untrimmed page stays a clean dark area instead of turning into stains or halos.
   - B&W3 is a soft threshold, so faint handwriting, seals and signatures keep their grey levels. */
import type { Adjust, FilterId } from './model.ts';

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lumOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export function luminance(px: Pixels): Float32Array {
  const { data, width, height } = px; const n = width * height; const out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = lumOf(data[j], data[j + 1], data[j + 2]);
  return out;
}

/** Separable box blur with a sliding window. Edges are clamped. */
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src.slice();
  const tmp = new Float32Array(src.length); const out = new Float32Array(src.length);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function maxFilter(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length); const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, src[y * w + k]); tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, tmp[k * w + x]); out[y * w + x] = m;
  }
  return out;
}

/** Otsu threshold of a luminance array. Pixels below the returned value are the dark class.
    When many thresholds separate the classes equally well, the middle of that range is returned. */
export function otsu(lum: Float32Array): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < lum.length; i++) hist[Math.min(255, Math.max(0, Math.round(lum[i])))]++;
  const total = lum.length; let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let wB = 0; let sumB = 0; let best = -1; let lo = 127; let hi = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (wB === 0) continue;
    const wF = total - wB; if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB; const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best * (1 + 1e-9)) { best = between; lo = hi = t; } else if (between >= best * (1 - 1e-9)) hi = t;
  }
  return (lo + hi) / 2 + 0.5;
}

/** Per-channel levels stretch. The gain is capped so a nearly blank capture is never blown up. */
export function autoLevels(px: Pixels, clip = 0.005, maxGain = 3) {
  const { data } = px; const n = px.width * px.height;
  const step = Math.max(1, Math.floor(n / 200000));
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256); let cnt = 0;
    for (let i = 0; i < n; i += step) { hist[data[i * 4 + c]]++; cnt++; }
    let acc = 0; let lo = 0; let hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cnt * clip) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= cnt * clip) { hi = v; break; } }
    if (hi - lo < 16) continue;
    const gain = Math.min(maxGain, 255 / (hi - lo));
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = (v - lo) * gain;
    for (let i = 0; i < n; i++) data[i * 4 + c] = lut[data[i * 4 + c]];
  }
}

function lutAll(px: Pixels, f: (v: number) => number) {
  const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = f(v);
  const { data } = px; for (let i = 0; i < data.length; i += 4) { data[i] = lut[data[i]]; data[i + 1] = lut[data[i + 1]]; data[i + 2] = lut[data[i + 2]]; }
}

function saturate(px: Pixels, amount: number) {
  const { data } = px; const k = 1 + amount;
  for (let i = 0; i < data.length; i += 4) {
    const l = lumOf(data[i], data[i + 1], data[i + 2]);
    data[i] = clamp255(l + (data[i] - l) * k); data[i + 1] = clamp255(l + (data[i + 1] - l) * k); data[i + 2] = clamp255(l + (data[i + 2] - l) * k);
  }
}

/** Estimates the paper colour under the ink for one channel on a small copy, then samples it bilinearly. */
function paperBackground(px: Pixels, channel: number): { at: (x: number, y: number) => number; lum: (x: number, y: number) => number } {
  const { data, width, height } = px;
  const sc = Math.max(1, Math.ceil(Math.max(width, height) / 220));
  const sw = Math.max(1, Math.floor(width / sc)); const sh = Math.max(1, Math.floor(height / sc));
  const small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let s = 0, c = 0;
    for (let yy = y * sc; yy < Math.min(height, (y + 1) * sc); yy += Math.max(1, sc >> 1)) for (let xx = x * sc; xx < Math.min(width, (x + 1) * sc); xx += Math.max(1, sc >> 1)) { s += data[(yy * width + xx) * 4 + channel]; c++; }
    small[y * sw + x] = c ? s / c : 0;
  }
  const rad = Math.max(2, Math.round(Math.min(sw, sh) / 14));
  const bg = boxBlur(maxFilter(small, sw, sh, rad), sw, sh, Math.max(1, rad >> 1));
  const sample = (x: number, y: number) => {
    const fx = Math.min(sw - 1, Math.max(0, x / sc - 0.5)); const fy = Math.min(sh - 1, Math.max(0, y / sc - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    return (bg[y0 * sw + x0] * (1 - tx) + bg[y0 * sw + x1] * tx) * (1 - ty) + (bg[y1 * sw + x0] * (1 - tx) + bg[y1 * sw + x1] * tx) * ty;
  };
  return { at: sample, lum: sample };
}

/** Brightness reached or exceeded by the brightest 10% of pixels: a stand-in for the paper level. */
export function brightLevel(l: Float32Array): number {
  const hist = new Uint32Array(256); for (let i = 0; i < l.length; i++) hist[Math.min(255, Math.max(0, Math.round(l[i])))]++;
  let acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= l.length * 0.1) return v; }
  return 255;
}

/** Finds where the page is, so filters can leave the desk or table around it alone.
    Works on a reduced copy: bright areas are paper, then small gaps (text, stamps) are closed up.
    Returns 1 on the page and 0 off it, with a one-cell soft edge. */
export function paperMask(px: Pixels): { at: (x: number, y: number) => number; hi: number } {
  const { data, width, height } = px;
  const sc = Math.max(1, Math.ceil(Math.max(width, height) / 420));
  const sw = Math.max(1, Math.floor(width / sc)); const sh = Math.max(1, Math.floor(height / sc));
  const small = new Float32Array(sw * sh); const st = Math.max(1, sc >> 2);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let sum = 0, c = 0;
    for (let yy = y * sc; yy < Math.min(height, (y + 1) * sc); yy += st) for (let xx = x * sc; xx < Math.min(width, (x + 1) * sc); xx += st) { const i = (yy * width + xx) * 4; sum += lumOf(data[i], data[i + 1], data[i + 2]); c++; }
    small[y * sw + x] = c ? sum / c : 0;
  }
  const hi = Math.max(40, brightLevel(small));
  const bin = new Float32Array(sw * sh); for (let i = 0; i < bin.length; i++) bin[i] = small[i] > hi * 0.5 ? 1 : 0;
  const rc = Math.max(2, Math.round(Math.max(sw, sh) * 0.012));
  const dil = maxFilter(bin, sw, sh, rc);
  const inv = new Float32Array(dil.length); for (let i = 0; i < inv.length; i++) inv[i] = 1 - dil[i];
  const er = maxFilter(inv, sw, sh, rc); // erosion of the dilated mask, done as a dilation of its complement
  const closed = new Float32Array(er.length); for (let i = 0; i < closed.length; i++) closed[i] = 1 - er[i];
  const soft = boxBlur(closed, sw, sh, 1);
  const at = (x: number, y: number) => {
    const fx = Math.min(sw - 1, Math.max(0, x / sc - 0.5)); const fy = Math.min(sh - 1, Math.max(0, y / sc - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1); const tx = fx - x0, ty = fy - y0;
    const v = (soft[y0 * sw + x0] * (1 - tx) + soft[y0 * sw + x1] * tx) * (1 - ty) + (soft[y1 * sw + x0] * (1 - tx) + soft[y1 * sw + x1] * tx) * ty;
    return smooth(0.35, 0.65, v);
  };
  return { at, hi };
}

/** Flat-field correction: divides out uneven light and paper tint. strength 0..1. Fades out over dark surroundings. */
export function removeShadows(px: Pixels, strength = 1, whiten = true) {
  const { data, width, height } = px;
  const bgs = [paperBackground(px, 0), paperBackground(px, 1), paperBackground(px, 2)];
  const mask = paperMask(px);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const w = mask.at(x, y) * strength; // anything off the page, such as the desk, is left exactly as captured
    if (w <= 0) continue;
    const br = bgs[0].at(x, y), bg = bgs[1].at(x, y), bb = bgs[2].at(x, y);
    const bl = lumOf(br, bg, bb);
    const tr = whiten ? 255 : bl; const tg = whiten ? 255 : bl; const tb = whiten ? 255 : bl;
    const gr = Math.min(3, tr / Math.max(40, br)); const gg = Math.min(3, tg / Math.max(40, bg)); const gb = Math.min(3, tb / Math.max(40, bb));
    data[i] = clamp255(data[i] * (1 + (gr - 1) * w)); data[i + 1] = clamp255(data[i + 1] * (1 + (gg - 1) * w)); data[i + 2] = clamp255(data[i + 2] * (1 + (gb - 1) * w));
  }
}

function unsharp(px: Pixels, amount: number) {
  if (amount <= 0) return;
  const { data, width, height } = px; const l = luminance(px); const b = boxBlur(l, width, height, 2);
  for (let i = 0, j = 0; i < l.length; i++, j += 4) {
    const d = (l[i] - b[i]) * amount;
    data[j] = clamp255(data[j] + d); data[j + 1] = clamp255(data[j + 1] + d); data[j + 2] = clamp255(data[j + 2] + d);
  }
}

function toGrayLevels(px: Pixels) {
  const { data } = px;
  for (let i = 0; i < data.length; i += 4) { const l = lumOf(data[i], data[i + 1], data[i + 2]); data[i] = data[i + 1] = data[i + 2] = l; }
}

function threshold(px: Pixels, mode: 'global' | 'adaptive' | 'soft') {
  const { data, width, height } = px; const l = luminance(px);
  const mask = paperMask(px); const hi = mask.hi;
  // Work out the page area once. Off the page everything becomes solid black, so a desk never turns into noise.
  const m = new Float32Array(l.length); const onPage: number[] = [];
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) { m[i] = mask.at(x, y); if (m[i] >= 0.5) onPage.push(l[i]); }
  const t = onPage.length > 64 ? otsu(Float32Array.from(onPage)) : otsu(l); // ink against paper, not desk against paper
  if (mode === 'global') {
    for (let i = 0, j = 0; i < l.length; i++, j += 4) { const v = m[i] >= 0.5 && l[i] >= t ? 255 : 0; data[j] = data[j + 1] = data[j + 2] = v; }
    return;
  }
  // Local average of the page only: the desk is replaced by paper brightness so it cannot drag the average down at the edges.
  const flat = new Float32Array(l.length); for (let i = 0; i < l.length; i++) flat[i] = m[i] >= 0.5 ? l[i] : hi;
  const r = Math.max(7, Math.round(Math.min(width, height) / 32));
  const mean = boxBlur(flat, width, height, r);
  for (let i = 0, j = 0; i < l.length; i++, j += 4) {
    let v: number;
    if (m[i] < 0.5) v = 0;
    else if (mode === 'adaptive') v = l[i] < mean[i] * 0.88 ? 0 : 255;
    else v = 255 * smooth(mean[i] * 0.72, mean[i] * 0.97, l[i]);
    data[j] = data[j + 1] = data[j + 2] = v;
  }
}

export function applyFilter(px: Pixels, id: FilterId): void {
  switch (id) {
    case 'original': return;
    case 'auto': autoLevels(px, 0.005); return;
    case 'perfect': removeShadows(px, 1, true); autoLevels(px, 0.002); lutAll(px, (v) => 255 * smooth(0.04, 0.96, v / 255) * 0.35 + v * 0.65); return;
    case 'lighten': lutAll(px, (v) => 255 * Math.pow(v / 255, 0.62)); return;
    case 'spark': autoLevels(px, 0.002); saturate(px, 0.35); lutAll(px, (v) => 128 + (v - 128) * 1.18); return;
    case 'polish': autoLevels(px, 0.001, 1.6); lutAll(px, (v) => 128 + (v - 128) * 1.06); return;
    case 'gray': autoLevels(px, 0.001, 1.6); toGrayLevels(px); return;
    case 'bw': threshold(px, 'global'); return;
    case 'bw2': threshold(px, 'adaptive'); return;
    case 'bw3': threshold(px, 'soft'); return;
  }
}

/** Manual adjustments. Each control is -100..100, sharpness and shadow are 0..100. */
export function applyAdjust(px: Pixels, a: Adjust): void {
  if (a.shadow > 0) removeShadows(px, a.shadow / 100, false);
  if (a.brightness !== 0 || a.contrast !== 0) {
    const b = (a.brightness / 100) * 80; const c = 1 + a.contrast / 100;
    lutAll(px, (v) => 128 + (v - 128) * c + b);
  }
  if (a.saturation !== 0) saturate(px, a.saturation / 100);
  if (a.sharpness > 0) unsharp(px, (a.sharpness / 100) * 1.5);
}
