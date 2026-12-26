import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Field } from './ui';
import { EMPTY_BRANDING, WATERMARK_STYLES, loadBranding, saveBranding, type DocBranding } from '../docs/branding';
import { TEMPLATES } from '../docs/templates';

const FAMILIES: { key: 'invoice' | 'receipt' | 'letter' | 'certificate'; label: string }[] = [
  { key: 'invoice', label: 'Invoices and quotations' }, { key: 'receipt', label: 'Receipts' }, { key: 'letter', label: 'Letters and forms' }, { key: 'certificate', label: 'Certificates' },
];

/** Administration settings: how every document issued by this organisation looks. The database allows only org.manage to change it. */
export function DocBrandingSection({ orgId }: { orgId: string }) {
  const { toast } = useStore();
  const [b, setB] = useState<DocBranding>(EMPTY_BRANDING);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { let live = true; loadBranding(orgId).then((x) => { if (live) { setB(x); setLoaded(true); } }); return () => { live = false; }; }, [orgId]);
  const save = async () => {
    setBusy(true); const r = await saveBranding(orgId, { ...b, watermark_text: b.watermark_text?.trim() || null, footer_note: b.footer_note?.trim() || null }); setBusy(false);
    toast(r.ok ? 'Document branding saved. New documents will use it.' : r.error ?? 'Could not save.', r.ok ? 'success' : 'error');
  };
  const needsText = b.watermark_style === 'text' || b.watermark_style === 'tile';
  return (
    <section className="card p-4" aria-labelledby="docbrand-h">
      <p id="docbrand-h" className="text-[13px] font-semibold text-ink">Document branding</p>
      <p className="text-[12px] text-ink-soft mt-1 mb-3">Applies to invoices, receipts, letters, payslips, certificates and every other document you issue. Your logo, name and colours come from the organisation profile. People can still switch the watermark off for a single document.</p>
      <fieldset className="grid sm:grid-cols-2 gap-2" disabled={!loaded}>
        <legend className="sr-only">Watermark style</legend>
        {WATERMARK_STYLES.map((w) => (
          <label key={w.key} className={`rounded-lg border p-2.5 cursor-pointer text-[12.5px] ${b.watermark_style === w.key ? 'border-steel-700 bg-steel-50' : 'border-line'}`}>
            <span className="flex items-center gap-2 font-semibold text-ink"><input type="radio" name="wm-style" checked={b.watermark_style === w.key} onChange={() => setB({ ...b, watermark_style: w.key })} />{w.label}</span>
            <span className="block text-ink-soft mt-0.5">{w.hint}</span>
          </label>))}
      </fieldset>
      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        {needsText && <Field label="Watermark word" hint="Up to 40 characters. Leave blank to use your organisation's name."><input className="input" maxLength={40} aria-label="Watermark word" value={b.watermark_text ?? ''} onChange={(e) => setB({ ...b, watermark_text: e.target.value })} /></Field>}
        {b.watermark_style !== 'none' && <Field label={`Strength (${Math.round(Number(b.watermark_opacity) * 100)}%)`} hint="Keep it faint so the text stays easy to read."><input type="range" min={3} max={25} aria-label="Watermark strength" value={Math.round(Number(b.watermark_opacity) * 100)} onChange={(e) => setB({ ...b, watermark_opacity: Number(e.target.value) / 100 })} /></Field>}
        <Field label="Footer line" hint="Printed at the foot of every page, for example your registration number."><input className="input" maxLength={140} aria-label="Footer line" value={b.footer_note ?? ''} onChange={(e) => setB({ ...b, footer_note: e.target.value })} /></Field>
      </div>
      <p className="label mt-3 mb-1">Preferred design for each kind of document</p>
      <div className="grid sm:grid-cols-2 gap-3">
        {FAMILIES.map((f) => (
          <Field key={f.key} label={f.label}>
            <select className="input" aria-label={`Design for ${f.label}`} value={b.default_templates[f.key] ?? ''} onChange={(e) => { const dt = { ...b.default_templates }; if (e.target.value) dt[f.key] = e.target.value; else delete dt[f.key]; setB({ ...b, default_templates: dt }); }}>
              <option value="">Use the standard design</option>
              {TEMPLATES.filter((t) => t.family === f.key).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>))}
      </div>
      <button className="btn btn-primary btn-sm mt-3" disabled={busy || !loaded} onClick={save}>Save document branding</button>
    </section>
  );
}
