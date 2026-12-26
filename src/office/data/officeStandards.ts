export type PaperSizeId =
  | 'A4'
  | 'A3'
  | 'A5'
  | 'B5'
  | 'Letter'
  | 'Legal'
  | 'Tabloid'
  | 'Executive';

export type MarginPresetId =
  | 'normal'
  | 'narrow'
  | 'moderate'
  | 'wide'
  | 'official_letter'
  | 'custom';

export interface PaperSizeSpec {
  id: PaperSizeId;
  label: string;
  region: string;
  widthMm: number;
  heightMm: number;
  widthIn: number;
  heightIn: number;
  /** CSS pixels at 96 DPI */
  pxW: number;
  pxH: number;
  /** PDF points at 72 DPI */
  ptW: number;
  ptH: number;
}

export const PAPER_SIZES: Record<PaperSizeId, PaperSizeSpec> = {
  A4: { id: 'A4', label: 'A4 (210 × 297 mm)', region: 'ISO / International', widthMm: 210, heightMm: 297, widthIn: 8.27, heightIn: 11.69, pxW: 794, pxH: 1123, ptW: 595.28, ptH: 841.89 },
  A3: { id: 'A3', label: 'A3 (297 × 420 mm)', region: 'ISO / Large Format', widthMm: 297, heightMm: 420, widthIn: 11.69, heightIn: 16.54, pxW: 1123, pxH: 1587, ptW: 841.89, ptH: 1190.55 },
  A5: { id: 'A5', label: 'A5 (148 × 210 mm)', region: 'ISO / Booklet', widthMm: 148, heightMm: 210, widthIn: 5.83, heightIn: 8.27, pxW: 559, pxH: 794, ptW: 419.53, ptH: 595.28 },
  B5: { id: 'B5', label: 'B5 (176 × 250 mm)', region: 'ISO / Report', widthMm: 176, heightMm: 250, widthIn: 6.93, heightIn: 9.84, pxW: 665, pxH: 945, ptW: 498.9, ptH: 708.66 },
  Letter: { id: 'Letter', label: 'US Letter (8.5 × 11 in)', region: 'North America', widthMm: 215.9, heightMm: 279.4, widthIn: 8.5, heightIn: 11, pxW: 816, pxH: 1056, ptW: 612, ptH: 792 },
  Legal: { id: 'Legal', label: 'US Legal (8.5 × 14 in)', region: 'Legal / Contracts', widthMm: 215.9, heightMm: 355.6, widthIn: 8.5, heightIn: 14, pxW: 816, pxH: 1344, ptW: 612, ptH: 1008 },
  Tabloid: { id: 'Tabloid', label: 'Tabloid / Ledger (11 × 17 in)', region: 'Spreadsheets / Charts', widthMm: 279.4, heightMm: 431.8, widthIn: 11, heightIn: 17, pxW: 1056, pxH: 1632, ptW: 792, ptH: 1224 },
  Executive: { id: 'Executive', label: 'Executive (7.25 × 10.5 in)', region: 'Executive Correspondence', widthMm: 184.2, heightMm: 266.7, widthIn: 7.25, heightIn: 10.5, pxW: 696, pxH: 1008, ptW: 522, ptH: 756 },
};

export const PAPER_SIZE_LIST: PaperSizeSpec[] = Object.values(PAPER_SIZES);

export const MARGIN_PRESETS_MM: Record<Exclude<MarginPresetId, 'custom'>, { label: string; top: number; bottom: number; left: number; right: number }> = {
  normal: { label: 'Normal (25.4 mm / 1 in)', top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 },
  narrow: { label: 'Narrow (12.7 mm / 0.5 in)', top: 12.7, bottom: 12.7, left: 12.7, right: 12.7 },
  moderate: { label: 'Moderate (25.4 / 19 mm)', top: 25.4, bottom: 25.4, left: 19.05, right: 19.05 },
  wide: { label: 'Wide (25.4 / 50.8 mm)', top: 25.4, bottom: 25.4, left: 50.8, right: 50.8 },
  official_letter: { label: 'Official Letterhead (38 / 25.4 mm)', top: 38.1, bottom: 25.4, left: 25.4, right: 25.4 },
};

export const MM_TO_PX = 96 / 25.4;
export const MM_TO_PT = 72 / 25.4;

export function resolvePaperDimensions(
  paperSize: PaperSizeId = 'A4',
  orientation: 'portrait' | 'landscape' = 'portrait',
): { widthMm: number; heightMm: number; widthIn: number; heightIn: number; pxW: number; pxH: number; ptW: number; ptH: number } {
  const spec = PAPER_SIZES[paperSize] || PAPER_SIZES.A4;
  if (orientation === 'landscape') {
    return {
      widthMm: spec.heightMm,
      heightMm: spec.widthMm,
      widthIn: spec.heightIn,
      heightIn: spec.widthIn,
      pxW: spec.pxH,
      pxH: spec.pxW,
      ptW: spec.ptH,
      ptH: spec.ptW,
    };
  }
  return {
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
    widthIn: spec.widthIn,
    heightIn: spec.heightIn,
    pxW: spec.pxW,
    pxH: spec.pxH,
    ptW: spec.ptW,
    ptH: spec.ptH,
  };
}

export interface FontFamilyOption {
  id: string;
  label: string;
  cssStack: string;
  category: 'Classic Serif' | 'Modern Sans-Serif' | 'Monospace';
  pdfFamily: 'TimesRoman' | 'Helvetica' | 'Courier';
  note?: string;
}

/**
 * Curated free & metric-compatible official document typefaces.
 * Classic Office names pair directly with open-licensed metric-compatible Google Fonts
 * (e.g., Times New Roman -> Tinos, Arial -> Arimo, Calibri -> Carlito, Cambria -> Caladea,
 * Georgia -> Gelasio, Constantia -> Libre Baskerville, Courier New -> Cousine).
 */
export const OFFICIAL_FONT_FAMILIES: FontFamilyOption[] = [
  // Classic Serif
  { id: 'Times New Roman', label: 'Times New Roman (Tinos)', cssStack: '"Times New Roman", "Tinos", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Constantia', label: 'Constantia (Baskerville)', cssStack: '"Constantia", "Libre Baskerville", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Georgia', label: 'Georgia (Gelasio)', cssStack: '"Georgia", "Gelasio", serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Cambria', label: 'Cambria (Caladea)', cssStack: '"Cambria", "Caladea", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'EB Garamond', label: 'Garamond (EB Garamond)', cssStack: '"EB Garamond", "Garamond", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Source Serif 4', label: 'Source Serif 4', cssStack: '"Source Serif 4", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Libre Baskerville', label: 'Libre Baskerville', cssStack: '"Libre Baskerville", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Lora', label: 'Lora (Palatino style)', cssStack: '"Lora", "Palatino Linotype", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Merriweather', label: 'Merriweather', cssStack: '"Merriweather", Georgia, serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Tinos', label: 'Tinos', cssStack: '"Tinos", "Times New Roman", serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  { id: 'Caladea', label: 'Caladea', cssStack: '"Caladea", "Cambria", serif', category: 'Classic Serif', pdfFamily: 'TimesRoman' },
  // Modern Sans-Serif
  { id: 'Arial', label: 'Arial (Arimo)', cssStack: '"Arial", "Arimo", Helvetica, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Calibri', label: 'Calibri (Carlito)', cssStack: '"Calibri", "Carlito", Arial, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans', cssStack: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Inter', label: 'Inter', cssStack: '"Inter", "Source Sans 3", system-ui, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Source Sans 3', label: 'Source Sans 3', cssStack: '"Source Sans 3", Arial, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Roboto', label: 'Roboto', cssStack: '"Roboto", Arial, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Open Sans', label: 'Open Sans', cssStack: '"Open Sans", Arial, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Lato', label: 'Lato', cssStack: '"Lato", Arial, sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Verdana', label: 'Verdana', cssStack: '"Verdana", "Open Sans", sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Tahoma', label: 'Tahoma', cssStack: '"Tahoma", "Arimo", sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  { id: 'Trebuchet MS', label: 'Trebuchet MS', cssStack: '"Trebuchet MS", "Lato", sans-serif', category: 'Modern Sans-Serif', pdfFamily: 'Helvetica' },
  // Monospace
  { id: 'Courier New', label: 'Courier New (Cousine)', cssStack: '"Courier New", "Cousine", monospace', category: 'Monospace', pdfFamily: 'Courier' },
  { id: 'JetBrains Mono', label: 'JetBrains Mono', cssStack: '"JetBrains Mono", "Cousine", monospace', category: 'Monospace', pdfFamily: 'Courier' },
  { id: 'IBM Plex Mono', label: 'IBM Plex Mono', cssStack: '"IBM Plex Mono", "Cousine", monospace', category: 'Monospace', pdfFamily: 'Courier' },
];

export function resolveFontOption(fontId?: string): FontFamilyOption {
  if (!fontId) return OFFICIAL_FONT_FAMILIES[0];
  const lower = fontId.toLowerCase();
  return (
    OFFICIAL_FONT_FAMILIES.find((f) => f.id.toLowerCase() === lower || f.label.toLowerCase() === lower) || {
      id: fontId,
      label: fontId,
      cssStack: `"${fontId}", Georgia, serif`,
      category: 'Classic Serif',
      pdfFamily: 'TimesRoman',
    }
  );
}

export const FONT_SIZE_PT_OPTIONS = [8, 9, 10, 10.5, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 60, 72];

export const LINE_SPACING_OPTIONS = [
  { value: '1', label: 'Single (1.0)' },
  { value: '1.15', label: '1.15' },
  { value: '1.25', label: '1.25' },
  { value: '1.5', label: '1.5' },
  { value: '1.65', label: 'Editorial (1.65)' },
  { value: '2', label: 'Double (2.0)' },
  { value: '2.5', label: '2.5' },
  { value: '3', label: '3.0' },
];

/** Google Docs-inspired structured 10-column institutional color system */
export const OFFICIAL_COLOR_MATRIX: string[][] = [
  // Row 0: Pure & Neutrals
  ['#000000', '#262626', '#434343', '#666666', '#888888', '#A6A6A6', '#CCCCCC', '#E2E8F0', '#F4F1E8', '#FFFFFF'],
  // Row 1: Vivid Primary / Institutional Accents
  ['#170F42', '#0B8CD0', '#05E1F7', '#0F766E', '#15803D', '#CA8A04', '#EA580C', '#DC2626', '#9D174D', '#6D28D9'],
  // Row 2: Light Tints (Shading / Highlight-ready)
  ['#E8E6F3', '#E0F2FE', '#ECFEFF', '#CCFBF1', '#DCFCE7', '#FEF9C3', '#FFEDD5', '#FEE2E2', '#FCE7F3', '#EDE9FE'],
  // Row 3: Medium-Light Tints
  ['#C5C0E1', '#BAE6FD', '#A5F3FC', '#99F6E4', '#BBF7D0', '#FEF08A', '#FED7AA', '#FECACA', '#FBCFE8', '#DDD6FE'],
  // Row 4: Mid Tones
  ['#6D62A8', '#38BDF8', '#22D3EE', '#2DD4BF', '#4ADE80', '#FACC15', '#FB923C', '#F87171', '#F472B6', '#A78BFA'],
  // Row 5: Deep Formal Tones
  ['#0F0A2D', '#0369A1', '#0E7490', '#115E59', '#166534', '#854D0E', '#9A3412', '#991B1B', '#831843', '#4C1D95'],
];

export const HIGHLIGHT_QUICK_SWATCHES = [
  { color: '#FEF08A', label: 'Marker Yellow' },
  { color: '#BBF7D0', label: 'Mint Green' },
  { color: '#A5F3FC', label: 'Aqua Cyan' },
  { color: '#FBCFE8', label: 'Soft Rose' },
  { color: '#FED7AA', label: 'Peach Amber' },
  { color: '#DDD6FE', label: 'Lavender' },
  { color: '#E2E8F0', label: 'Neutral Slate' },
  { color: '#F4F1E8', label: 'Warm Paper' },
];

export const PAGE_BACKGROUND_PRESETS = [
  { color: '#FFFFFF', label: 'Pure White' },
  { color: '#FAF9F5', label: 'Warm Ivory' },
  { color: '#F4F1E8', label: 'Institutional Cream' },
  { color: '#F8FAFC', label: 'Cool Paper' },
  { color: '#FEFCE8', label: 'Parchment Tint' },
  { color: '#F0FDF4', label: 'Sage Tint' },
];

export interface CurrencyFormatOption {
  formatId: string;
  code: string;
  symbol: string;
  label: string;
  locale: string;
}

export const CURRENCY_OPTIONS: CurrencyFormatOption[] = [
  { formatId: 'currency_usd', code: 'USD', symbol: '$', label: 'US Dollar ($)', locale: 'en-US' },
  { formatId: 'currency_ngn', code: 'NGN', symbol: '₦', label: 'Nigerian Naira (₦)', locale: 'en-NG' },
  { formatId: 'currency_gbp', code: 'GBP', symbol: '£', label: 'British Pound (£)', locale: 'en-GB' },
  { formatId: 'currency_eur', code: 'EUR', symbol: '€', label: 'Euro (€)', locale: 'de-DE' },
  { formatId: 'currency_jpy', code: 'JPY', symbol: '¥', label: 'Japanese Yen (¥)', locale: 'ja-JP' },
  { formatId: 'currency_cny', code: 'CNY', symbol: 'CN¥', label: 'Chinese Yuan (CN¥)', locale: 'zh-CN' },
  { formatId: 'currency_inr', code: 'INR', symbol: '₹', label: 'Indian Rupee (₹)', locale: 'en-IN' },
  { formatId: 'currency_ghs', code: 'GHS', symbol: '₵', label: 'Ghanaian Cedi (₵)', locale: 'en-GH' },
  { formatId: 'currency_zar', code: 'ZAR', symbol: 'R', label: 'South African Rand (R)', locale: 'en-ZA' },
  { formatId: 'currency_kes', code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling (KSh)', locale: 'en-KE' },
  { formatId: 'currency_xof', code: 'XOF', symbol: 'CFA', label: 'West African CFA (CFA)', locale: 'fr-FR' },
  { formatId: 'currency_chf', code: 'CHF', symbol: 'CHF', label: 'Swiss Franc (CHF)', locale: 'de-CH' },
  { formatId: 'currency_aed', code: 'AED', symbol: 'AED', label: 'UAE Dirham (AED)', locale: 'en-AE' },
  { formatId: 'currency_sar', code: 'SAR', symbol: 'SAR', label: 'Saudi Riyal (SAR)', locale: 'en-SA' },
  { formatId: 'currency_cad', code: 'CAD', symbol: 'C$', label: 'Canadian Dollar (C$)', locale: 'en-CA' },
  { formatId: 'currency_aud', code: 'AUD', symbol: 'A$', label: 'Australian Dollar (A$)', locale: 'en-AU' },
  { formatId: 'currency_sgd', code: 'SGD', symbol: 'S$', label: 'Singapore Dollar (S$)', locale: 'en-SG' },
  { formatId: 'currency_brl', code: 'BRL', symbol: 'R$', label: 'Brazilian Real (R$)', locale: 'pt-BR' },
  { formatId: 'currency_krw', code: 'KRW', symbol: '₩', label: 'South Korean Won (₩)', locale: 'ko-KR' },
  { formatId: 'currency_php', code: 'PHP', symbol: '₱', label: 'Philippine Peso (₱)', locale: 'en-PH' },
  { formatId: 'currency_try', code: 'TRY', symbol: '₺', label: 'Turkish Lira (₺)', locale: 'tr-TR' },
];

export const SYMBOL_GROUPS: { label: string; symbols: string[] }[] = [
  {
    label: 'Currency / Money Signs',
    symbols: ['$', '₦', '£', '€', '¥', '₹', '₵', 'R', 'KSh', 'CFA', 'CHF', 'AED', 'SAR', 'C$', 'A$', 'S$', 'R$', '₩', '₱', '₺', '₴', '₪', '฿', '¢'],
  },
  {
    label: 'Legal & Editorial',
    symbols: ['§', '¶', '©', '®', '™', '†', '‡', '№', '•', '◦', '–', '—', '…', '«', '»', '“', '”', '‘', '’'],
  },
  {
    label: 'Math & Finance',
    symbols: ['±', '×', '÷', '≈', '≠', '≤', '≥', '∞', '∑', '∏', '√', 'Δ', 'π', '%', '‰', '¼', '½', '¾', '°'],
  },
  {
    label: 'Arrows & Indicators',
    symbols: ['→', '←', '↑', '↓', '↔', '⇒', '✓', '✔', '✕', '★', '□', '☑', '☒', '●', '◆'],
  },
];

export const PDF_QUICK_STAMPS = [
  { label: 'APPROVED', textColor: '#166534', bgColor: '#DCFCE7' },
  { label: 'CONFIDENTIAL', textColor: '#991B1B', bgColor: '#FEE2E2' },
  { label: 'DRAFT', textColor: '#854D0E', bgColor: '#FEF9C3' },
  { label: 'PAID', textColor: '#0369A1', bgColor: '#E0F2FE' },
  { label: 'RECEIVED', textColor: '#170F42', bgColor: '#E8E6F3' },
  { label: 'VERIFIED', textColor: '#115E59', bgColor: '#CCFBF1' },
  { label: 'FINAL', textColor: '#170F42', bgColor: '#F4F1E8' },
  { label: 'FOR SIGNATURE', textColor: '#6D28D9', bgColor: '#EDE9FE' },
];

export function hexToRgb01(hex?: string, fallback: [number, number, number] = [0.09, 0.06, 0.26]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}
