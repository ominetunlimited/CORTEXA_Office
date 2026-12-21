/* Font file names only (no PDF library), so the browser loader stays light. */
export type Script = 'latin' | 'latin-ext' | 'vietnamese';
export type FontBytes = Record<Script, { regular: Uint8Array; bold: Uint8Array }>;
export const FONT_FILES: Record<Script, { regular: string; bold: string }> = {
  latin: { regular: 'inter-latin-400-normal.woff', bold: 'inter-latin-600-normal.woff' },
  'latin-ext': { regular: 'inter-latin-ext-400-normal.woff', bold: 'inter-latin-ext-600-normal.woff' },
  vietnamese: { regular: 'inter-vietnamese-400-normal.woff', bold: 'inter-vietnamese-600-normal.woff' },
};
