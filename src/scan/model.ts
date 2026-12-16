import type { Orientation, SizeId } from './sizes.ts';

export type FilterId = 'original' | 'auto' | 'perfect' | 'lighten' | 'spark' | 'polish' | 'gray' | 'bw' | 'bw2' | 'bw3';

export const FILTERS: { id: FilterId; label: string; hint: string }[] = [
  { id: 'original', label: 'Original', hint: 'The image exactly as captured.' },
  { id: 'auto', label: 'Auto', hint: 'Balances levels and white.' },
  { id: 'perfect', label: 'Perfect', hint: 'Removes shadows and yellowing. White paper, crisp ink.' },
  { id: 'lighten', label: 'Lighten', hint: 'Lifts dark captures.' },
  { id: 'spark', label: 'Spark', hint: 'Stronger colour and contrast.' },
  { id: 'polish', label: 'Polish', hint: 'A gentle, natural clean-up.' },
  { id: 'gray', label: 'Gray', hint: 'Greyscale that keeps tonal detail.' },
  { id: 'bw', label: 'B&W', hint: 'Black and white, one global threshold.' },
  { id: 'bw2', label: 'B&W2', hint: 'Black and white with an adaptive threshold, for uneven light.' },
  { id: 'bw3', label: 'B&W3', hint: 'Soft threshold that keeps faint handwriting, seals and signatures.' },
];

export interface Adjust { brightness: number; contrast: number; saturation: number; sharpness: number; shadow: number }
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, sharpness: 0, shadow: 0 };

export interface Pt { x: number; y: number }
export type Quad = [Pt, Pt, Pt, Pt]; // top-left, top-right, bottom-right, bottom-left

/** Crop in normalised coordinates (0 to 1) of the oriented image. No crop means the whole image is kept. */
export interface CropState { mode: 'rect' | 'straighten'; quad: Quad }

export interface Orient { rot: 0 | 90 | 180 | 270; fine: number; flipH: boolean; flipV: boolean }
export const NO_ORIENT: Orient = { rot: 0, fine: 0, flipH: false, flipV: false };

export interface ScanPage {
  id: string;
  name: string;
  source: 'camera' | 'import' | 'scanner';
  blob: Blob;            // the original capture, never altered
  width: number;         // original pixel size
  height: number;
  orient: Orient;
  crop: CropState | null;
  filter: FilterId;
  adjust: Adjust;
  size: SizeId;
  orientation: Orientation;
  custom?: { wmm: number; hmm: number };
  warnings: string[];    // quality warnings shown to the user; they never change the image
}

export const fullQuad = (): Quad => [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
export const isFullQuad = (q: Quad) => q[0].x <= 0 && q[0].y <= 0 && q[2].x >= 1 && q[2].y >= 1 && q[1].x >= 1 && q[1].y <= 0 && q[3].x <= 0 && q[3].y >= 1;
