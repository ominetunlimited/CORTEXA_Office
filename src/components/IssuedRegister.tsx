/* The register of documents issued by this organisation: the permanent numbers, with re-download and voiding.
   A voided document keeps its number and stays on the register; numbers are never reused. */
import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import * as idn from '../lib/identity';
import { labelsFor } from '../docs/i18n';
import { formatMoney, KINDS, type DocClass, type DocInput, type DocKind } from '../docs/model';
import { logoFromDataUrl, makePdf } from '../docs/browser';
import { currencySymbol } from '../lib/locale';

export function IssuedRegister({ orgId, tick, classes = ['finance'] }: { orgId: string; tick: number; classes?: DocClass[] }) {
  const { org, toast } = useStore();
  const [rows, setRows] = useState<idn.IssuedRow[] | null>(null);
  const [err, setErr] = useState('');
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const [local, setLocal] = useState(0);

  useEffect(() => {
    if (!orgId) return; let live = true;
    idn.listIssued(orgId).then((r) => { if (!live) return; if (r.ok) { setRows((r.data ?? []).filter((x) => { const k = KINDS[x.kind as DocKind]; return k && classes.includes(k.docClass); })); setErr(''); } else setErr(r.error ?? 'The register could not be loaded.'); });
    return () => { live = false; };
  }, [orgId, tick, local]);

  const again = async (r: idn.IssuedRow) => {
    setBusy(r.id);
    try {
      const input = { ...(r.snapshot as unknown as DocInput), number: r.number, issueDate: r.issue_date } as DocInput;
      input.issuer = { ...input.issuer, logo: logoFromDataUrl(org?.logoUrl) };
      const { blob } = await makePdf(input);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `${labelsFor(r.language).kind[r.kind as DocKind].title} ${r.number}.pdf`.replace(/[^\p{L}\p{N} ._-]+/gu, '-'); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { toast(e instanceof Error ? e.message : 'The document could not be rebuilt.'); } finally { setBusy(''); }
  };
  const doVoid = async (id: string) => {
    if (reason.trim().length < 5) { setErr('Give a reason of at least five characters.'); return; }
    setBusy(id); const r = await idn.voidIssued(id, reason.trim()); setBusy('');
    if (!r.ok) { setErr(r.error ?? 'Could not void.'); return; }
    setVoiding(null); setReason(''); setErr(''); setLocal((n) => n + 1); toast('Document voided. Its number stays on the register.');
  };

  return (
    <div className="card p-4">
      <h3 className="text-[13px] font-semibold text-ink mb-2">Issued documents</h3>
      {err && <p className="text-[12px] text-clay-700 mb-2" role="alert">{err}</p>}
      {rows === null ? <p className="text-[12px] text-ink-faint">Loading the register…</p>
        : rows.length === 0 ? <p className="text-[12px] text-ink-faint">Nothing has been issued yet. Numbers appear here the moment you download or file a document.</p>
        : <ul className="divide-y divide-line">{rows.map((r) => (
          <li key={r.id} className="py-2 text-[12.5px]">
            <div className="flex justify-between gap-2"><span className={`font-medium ${r.status === 'void' ? 'line-through text-ink-faint' : 'text-ink'}`}>{r.number}</span>
              <span className="text-ink-soft">{r.total_minor > 0 || KINDS[r.kind as DocKind]?.docClass === 'finance' ? formatMoney(r.total_minor, { code: r.currency_code, symbol: currencySymbol(r.currency_code) }, r.language) : ''}</span></div>
            {r.kind === 'payslip' && <div className="text-[11px] text-ink-faint">Pay amounts are not kept on the server. Use the PDF you saved.</div>}
            {KINDS[r.kind as DocKind]?.docClass === 'clinical' && <div className="text-[11px] text-ink-faint">Details are not kept on the server. Use the PDF you saved.</div>}
            <div className="text-ink-faint">{labelsFor(r.language).kind[r.kind as DocKind]?.title ?? r.kind} · {r.client_name} · {r.issue_date}{r.status === 'void' ? ` · Void: ${r.void_reason}` : ''}</div>
            <div className="mt-1 flex gap-3">
              {r.status === 'issued' && Object.keys(r.snapshot ?? {}).length > 0 && <button type="button" className="text-steel-700 underline" disabled={busy === r.id} onClick={() => again(r)}>{busy === r.id ? 'Working…' : 'Download again'}</button>}
              {r.status === 'issued' && <button type="button" className="text-clay-700 underline" onClick={() => { setVoiding(voiding === r.id ? null : r.id); setReason(''); }}>Void</button>}
            </div>
            {voiding === r.id && <div className="mt-2 flex gap-2"><input className="input flex-1" aria-label="Reason for voiding" placeholder="Reason (kept on the record)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className="btn-ghost" disabled={busy === r.id} onClick={() => doVoid(r.id)}>Confirm void</button></div>}
          </li>))}</ul>}
      <p className="text-[11px] text-ink-faint mt-2">Rebuilt from the saved figures, so it matches what was issued. Only people with finance management permission can issue or void.</p>
    </div>
  );
}
