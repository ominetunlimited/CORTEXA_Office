/* Organisation document branding: set once in the administration settings, applied to every document.
   In backend mode it lives in the database (org_doc_branding); in demo mode it lives in this browser only. */
import { BACKEND_MODE } from '../lib/supabase';
import * as idn from '../lib/identity';
import type { DocInput, Watermark } from './model';

export type { DocBranding } from '../lib/identity';
export const WATERMARK_STYLES: { key: Watermark['style']; label: string; hint: string }[] = [
  { key: 'none', label: 'None', hint: 'A clean page.' },
  { key: 'logo', label: 'Logo', hint: 'Your logo, faint, in the middle of the page.' },
  { key: 'monogram', label: 'Monogram', hint: 'Your initials inside a ring.' },
  { key: 'text', label: 'Diagonal word', hint: 'A word such as CONFIDENTIAL or your name, across the page.' },
  { key: 'tile', label: 'Repeated word', hint: 'Your word repeated across the whole page, like security paper.' },
];
export const EMPTY_BRANDING: idn.DocBranding = { watermark_style: 'none', watermark_text: null, watermark_opacity: 0.08, footer_note: null, default_templates: {} };
const key = (orgId: string) => `cortexa.docbranding.${orgId}`;

export async function loadBranding(orgId: string): Promise<idn.DocBranding> {
  if (BACKEND_MODE) { const r = await idn.loadDocBranding(orgId); return r.ok && r.data ? { ...EMPTY_BRANDING, ...r.data } : EMPTY_BRANDING; }
  try { return { ...EMPTY_BRANDING, ...(JSON.parse(localStorage.getItem(key(orgId)) ?? '{}') as Partial<idn.DocBranding>) }; } catch { return EMPTY_BRANDING; }
}
export async function saveBranding(orgId: string, b: idn.DocBranding): Promise<{ ok: boolean; error?: string }> {
  if (BACKEND_MODE) return idn.saveDocBranding(orgId, b);
  try { localStorage.setItem(key(orgId), JSON.stringify(b)); return { ok: true }; } catch { return { ok: false, error: 'This browser would not keep the setting.' }; }
}
export const watermarkOf = (b: idn.DocBranding): DocInput['watermark'] => (b.watermark_style === 'none' ? undefined : { style: b.watermark_style, text: b.watermark_text ?? undefined, opacity: Number(b.watermark_opacity) });
