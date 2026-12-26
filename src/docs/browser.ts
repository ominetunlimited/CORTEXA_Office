/* Browser side of issued documents: font loading, logo handling and remembered defaults. */
import { FONT_FILES, type FontBytes, type Script } from './fontfiles.ts';
import type { DocInput } from './model.ts';

let cache: Promise<FontBytes> | null = null;
/** Fetches the three Inter subsets once. The service worker keeps them, so later documents also work offline. */
export function loadFonts(): Promise<FontBytes> {
  if (!cache) {
    const base = `${import.meta.env.BASE_URL || '/'}fonts/pdf/`;
    const get = async (n: string) => { const r = await fetch(base + n); if (!r.ok) throw new Error('The document fonts could not be loaded. Check your connection and try again.'); return new Uint8Array(await r.arrayBuffer()); };
    cache = (async () => {
      const out = {} as FontBytes;
      for (const s of Object.keys(FONT_FILES) as Script[]) out[s] = { regular: await get(FONT_FILES[s].regular), bold: await get(FONT_FILES[s].bold) };
      return out;
    })().catch((e) => { cache = null; throw e; });
  }
  return cache;
}

/** Only PNG and JPEG logos can be placed in a PDF. Anything else falls back to the monogram. */
export function logoFromDataUrl(url?: string): { bytes: Uint8Array; type: 'png' | 'jpg' } | undefined {
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(url ?? '');
  if (!m) return undefined;
  try { const bin = atob(m[2]); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return { bytes: b, type: m[1] === 'png' ? 'png' : 'jpg' }; } catch { return undefined; }
}

export const asHex = (c?: string): string | undefined => (c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : undefined);

/** Splits a one-line address into short lines. */
export const addressLines = (a?: string): string[] => (a ?? '').split(/\r?\n|,\s*/).map((x) => x.trim()).filter(Boolean).reduce<string[]>((acc, p) => {
  const last = acc[acc.length - 1]; if (last && last.length + p.length < 34) acc[acc.length - 1] = `${last}, ${p}`; else acc.push(p); return acc;
}, []);

export interface IssueDefaults { templateId?: string; accent?: string; taxLabel?: string; taxRate?: string; taxInclusive?: boolean; bank?: string; terms?: string; notes?: string; signName?: string; signTitle?: string }
const key = (orgId: string) => `cortexa.issue-defaults.${orgId}`;
export function readDefaults(orgId: string): IssueDefaults { try { return JSON.parse(localStorage.getItem(key(orgId)) ?? '{}') as IssueDefaults; } catch { return {}; } }
export function saveDefaults(orgId: string, d: IssueDefaults) { try { localStorage.setItem(key(orgId), JSON.stringify(d)); } catch { /* remembering is a convenience only */ } }

export async function makePdf(input: DocInput): Promise<{ blob: Blob; pages: number }> {
  const [{ renderDocument }, fonts] = await Promise.all([import('./render.ts'), loadFonts()]);
  const r = await renderDocument(input, fonts);
  return { blob: new Blob([r.bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), pages: r.pages };
}

export async function makeCalibrationPdf(paper: 'A4' | 'A5', org: string): Promise<Blob> {
  const { renderCalibration } = await import('./calibration.ts');
  return new Blob([(await renderCalibration(paper, org)).slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}
