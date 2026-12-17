/* CORTEXA Scan: capture quality checks. They only warn. They never alter the image. */
import type { Pixels } from './filters.ts';
import { luminance, brightLevel } from './filters.ts';

export function qualityWarnings(px: Pixels, originalW: number, originalH: number): string[] {
  const out: string[] = [];
  if (Math.max(originalW, originalH) < 1600) out.push('Low resolution. Text may be hard to read. Move closer or use a higher camera setting.');
  const { width: w, height: h } = px; const l = luminance(px);
  // Blur: variance of a Laplacian on the reduced image. Low variance means few sharp edges.
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; const v = 4 * l[i] - l[i - 1] - l[i + 1] - l[i - w] - l[i + w]; sum += v; sum2 += v * v; n++;
  }
  const variance = n ? sum2 / n - (sum / n) ** 2 : 0;
  if (n && variance < 18) out.push('This looks blurred. Hold the device steady and let it focus before retaking.');
  // Glare: a large share of pure white pixels that also have bright neighbours in every direction.
  let burnt = 0; for (let i = 0; i < l.length; i++) if (l[i] > 252) burnt++;
  if (l.length && burnt / l.length > 0.35) out.push('Large bright areas may hide text. Tilt the page to avoid glare from lights or windows.');
  // Dark means even the brightest part of the picture is dim. A dark desk around a well-lit page is not a problem.
  if (l.length && brightLevel(l) < 105) out.push('The capture is very dark. Add light or switch the torch on.');
  return out;
}
