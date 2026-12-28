/* Copies for sending out: protected, smaller, cleaned, signed or converted. The record itself is not changed. */
import { useState } from 'react';
import { compress, protect, removeHidden, signWithCertificate, toRows } from './tools';
import { buildDocx } from '../lib/docxExport';
import { exportXlsx } from '../lib/xlsxStyled';
import { triggerDownload } from '../lib/wordInterop';
import { DEFAULT_WORD_PAGE_SETUP } from '../data/templates';
import type { WorkbookPayload } from '../types/office';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const letters = (n: number): string => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const kb = (n: number) => `${Math.ceil(n / 1024).toLocaleString()} KB`;

export default function ExportPanel({ title, build, onClose }: { title: string; build: (flatten: boolean) => Promise<Uint8Array>; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [password, setPassword] = useState('');
  const [allow, setAllow] = useState({ print: true, copy: false, change: false });
  const [cert, setCert] = useState<File | null>(null);
  const [phrase, setPhrase] = useState('');
  const [who, setWho] = useState({ name: '', reason: '', location: '' });
  const name = title.replace(/[/\\]+/g, '-');
  const save = (bytes: Uint8Array, suffix: string) => triggerDownload(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${name} ${suffix}.pdf`);
  const run = async (label: string, job: () => Promise<string>) => {
    setBusy(label); setNote('');
    try { setNote(await job()); } catch (e) { setNote(`That did not work: ${(e as Error).message ?? e}`); }
    setBusy('');
  };

  const shrink = (strong: boolean) => run('Compressing…', async () => {
    const before = await build(false), after = await compress(before, strong, setBusy);
    if (after.length >= before.length) return `This file is already about as small as this method can make it (${kb(before.length)}).`;
    save(after, 'compressed'); return `${kb(before.length)} reduced to ${kb(after.length)}.`;
  });
  const word = () => run('Converting…', async () => {
    const pages = await toRows(await build(true), setBusy);
    const html = pages.map((rows) => rows.map((r) => `<p><span style="font-size: ${Math.round((r[0].h / 2.5) * 0.8)}pt">${r.map((l) => esc(l.text)).join('&emsp;&emsp;')}</span></p>`).join('')).join('<div data-page-break="true"></div>');
    triggerDownload(await buildDocx(name, html, DEFAULT_WORD_PAGE_SETUP), `${name}.docx`);
    return 'Word file saved. It carries the text and line order, not the exact layout or pictures.';
  });
  const excel = () => run('Converting…', async () => {
    const pages = await toRows(await build(true), setBusy);
    const workbook: WorkbookPayload = { activeSheetId: 's1', namedRanges: {}, sheets: pages.slice(0, 12).map((rows, p) => {
      const starts: number[] = [];
      for (const x of rows.flat().map((l) => l.x).sort((a, b) => a - b)) if (!starts.length || x - starts[starts.length - 1] > 60) starts.push(x);
      const cells: Record<string, string> = {};
      rows.forEach((r, i) => r.forEach((l) => { const col = starts.reduce((best, s, c) => (l.x >= s - 30 ? c : best), 0); const ref = `${letters(col)}${i + 1}`; const v = l.text.replace(/^=/, "'="); cells[ref] = cells[ref] ? `${cells[ref]} ${v}` : v; }));
      return { id: `s${p + 1}`, name: `Page ${p + 1}`, cells, styles: {}, colWidths: Object.fromEntries(starts.map((_, c) => [c, 160])), freezeRow: 0, freezeCol: 0, comments: {}, conditionalRules: [], validations: [], charts: [] };
    }) };
    triggerDownload(await exportXlsx(workbook), `${name}.xlsx`);
    return 'Excel file saved. Check the columns, as they are worked out from where the words sit.';
  });

  const section = 'border-t border-line pt-3 space-y-2';
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" aria-label="Protect and export">
      <div className="card w-full max-w-lg max-h-[90vh] overflow-auto p-4 space-y-3 text-sm">
        <div className="flex items-center justify-between"><h2 className="font-bold">Protect and export</h2><button className="btn-ghost btn-sm" onClick={onClose}>Close</button></div>
        <p className="text-xs" role="status">{busy || note || 'Each button downloads a copy. The record in your vault is not changed.'}</p>
        <div className={section}>
          <h3 className="font-bold">Password protection (AES 256)</h3>
          <input className="input w-full" type="password" autoComplete="new-password" placeholder="Password to open" aria-label="Password to open" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex flex-wrap gap-3 text-xs">{(['print', 'copy', 'change'] as const).map((k) => <label key={k}><input type="checkbox" checked={allow[k]} onChange={(e) => setAllow({ ...allow, [k]: e.target.checked })} /> Allow {k === 'change' ? 'changes' : k === 'copy' ? 'copying' : 'printing'}</label>)}</div>
          <button className="btn-primary btn-sm" disabled={password.length < 6 || !!busy} onClick={() => void run('Encrypting…', async () => { save(await protect(await build(true), password, allow), 'protected'); return 'Protected copy saved. A lost password cannot be recovered.'; })}>Download protected copy</button>
        </div>
        <div className={section}>
          <h3 className="font-bold">Smaller file and clean copy</h3>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void shrink(false)}>Compress, no quality loss</button>
            <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void shrink(true)}>Compress strongly</button>
            <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void run('Cleaning…', async () => { save(await removeHidden(await build(true)), 'clean'); return 'Clean copy saved without document details, scripts or attachments.'; })}>Remove hidden details</button>
          </div>
        </div>
        <div className={section}>
          <h3 className="font-bold">Convert</h3>
          <div className="flex flex-wrap gap-2"><button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void word()}>To Word</button><button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => void excel()}>To Excel</button></div>
        </div>
        <div className={section}>
          <h3 className="font-bold">Sign with certificate</h3>
          <p className="text-xs text-ink-soft">Use your own .p12 or .pfx certificate. It stays on this device and is not stored. Readers trust the signature only if they trust the issuer.</p>
          <input type="file" accept=".p12,.pfx" aria-label="Certificate file" onChange={(e) => setCert(e.target.files?.[0] ?? null)} />
          <input className="input w-full" type="password" autoComplete="off" placeholder="Certificate password" aria-label="Certificate password" value={phrase} onChange={(e) => setPhrase(e.target.value)} />
          {(['name', 'reason', 'location'] as const).map((k) => <input key={k} className="input w-full" placeholder={k[0].toUpperCase() + k.slice(1)} aria-label={k} value={who[k]} onChange={(e) => setWho({ ...who, [k]: e.target.value })} />)}
          <button className="btn-primary btn-sm" disabled={!cert || !who.name || !!busy} onClick={() => void run('Signing…', async () => { save(await signWithCertificate(await build(true), await cert!.arrayBuffer(), phrase, who), 'signed'); return 'Signed copy saved. Do not edit it: any change breaks the signature.'; })}>Sign and download</button>
        </div>
      </div>
    </div>
  );
}
