/* CORTEXA Scan: output sheet sizes.
   A size sets the sheet. The page content is fitted inside it with white margins, uniformly scaled.
   It is never cut and never stretched to fill the sheet. */
export type SizeId = 'original' | 'a3' | 'a4' | 'a5' | 'letter' | 'legal' | '4x6' | '5x7' | '1x1' | 'id' | 'business' | 'receipt' | 'custom';
export type Orientation = 'portrait' | 'landscape';

export interface SizeDef { id: SizeId; label: string; wmm: number; hmm: number } // portrait dimensions in millimetres

export const SIZES: SizeDef[] = [
  { id: 'original', label: 'Original', wmm: 0, hmm: 0 },
  { id: 'a3', label: 'A3', wmm: 297, hmm: 420 },
  { id: 'a4', label: 'A4', wmm: 210, hmm: 297 },
  { id: 'a5', label: 'A5', wmm: 148, hmm: 210 },
  { id: 'letter', label: 'Letter', wmm: 215.9, hmm: 279.4 },
  { id: 'legal', label: 'Legal', wmm: 215.9, hmm: 355.6 },
  { id: '4x6', label: '4×6 in', wmm: 101.6, hmm: 152.4 },
  { id: '5x7', label: '5×7 in', wmm: 127, hmm: 177.8 },
  { id: '1x1', label: '1×1 square', wmm: 100, hmm: 100 },
  { id: 'id', label: 'ID card', wmm: 54, hmm: 85.6 },
  { id: 'business', label: 'Business card', wmm: 50, hmm: 90 },
  { id: 'receipt', label: 'Receipt', wmm: 80, hmm: 200 },
  { id: 'custom', label: 'Custom', wmm: 0, hmm: 0 },
];

export const MM_PER_INCH = 25.4;
export const EXPORT_DPI = 300;

export interface Sheet { wmm: number; hmm: number }
export interface Placement { x: number; y: number; w: number; h: number } // millimetres, origin top left

/** Sheet dimensions in millimetres for a size, orientation and the content's pixel size. */
export function sheetFor(size: SizeId, orientation: Orientation, content: { w: number; h: number }, custom?: Sheet): Sheet {
  if (size === 'original') {
    // The sheet is the content itself, at the export resolution. Orientation follows the content.
    return { wmm: (content.w / EXPORT_DPI) * MM_PER_INCH, hmm: (content.h / EXPORT_DPI) * MM_PER_INCH };
  }
  let w: number; let h: number;
  if (size === 'custom') {
    w = Math.max(10, custom?.wmm ?? 210); h = Math.max(10, custom?.hmm ?? 297);
  } else {
    const d = SIZES.find((s) => s.id === size) ?? SIZES[2];
    w = d.wmm; h = d.hmm;
  }
  const portrait = h >= w;
  const wantPortrait = orientation === 'portrait';
  return portrait === wantPortrait ? { wmm: w, hmm: h } : { wmm: h, hmm: w };
}

/** Fits content inside a sheet. Uniform scale, centred, never cropped and never stretched. */
export function fitInSheet(content: { w: number; h: number }, sheet: Sheet, marginMm = 0): Placement {
  const aw = Math.max(1, sheet.wmm - 2 * marginMm);
  const ah = Math.max(1, sheet.hmm - 2 * marginMm);
  const k = Math.min(aw / content.w, ah / content.h);
  const w = content.w * k; const h = content.h * k;
  return { x: (sheet.wmm - w) / 2, y: (sheet.hmm - h) / 2, w, h };
}

export const mmToPx = (mm: number, dpi = EXPORT_DPI) => Math.round((mm / MM_PER_INCH) * dpi);
export const mmToPt = (mm: number) => (mm / MM_PER_INCH) * 72;
