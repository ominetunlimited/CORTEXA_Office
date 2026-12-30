import React, { useMemo, useState } from 'react';
import { loadRegistry } from '../lib/registry-suite';
import { BrandLogoBadge } from './NotFound';
import { StatusGlyph } from '../components/ui';
import { QrMatrix } from '../components/QrMatrix';
import { IcArrowLeft, IcPrinter, IcSearch } from '../components/icons';
import { fmtDateTime } from '../lib/utils';

export function PublicVerify({
  initialCode,
  onHome,
}: {
  initialCode: string;
  onHome: () => void;
}) {
  const [query, setQuery] = useState(initialCode.trim().toUpperCase());
  const [lookup, setLookup] = useState(initialCode.trim().toUpperCase());
  const registry = useMemo(() => loadRegistry(), []);

  const record = useMemo(
    () => registry.verifications.find((v) => v.code.toUpperCase() === lookup.toUpperCase()),
    [registry.verifications, lookup],
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setLookup(query.trim().toUpperCase());
  };

  return (
    <div className="min-h-screen bg-paper text-ink flex items-center justify-center px-5 py-12 relative overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 flex items-center justify-center overflow-hidden">
        <div className="w-[580px] h-[580px] rounded-full border border-line/60 cx-geo-orbit" />
        <div className="absolute w-[400px] h-[400px] rounded-full border border-dashed border-line/70 cx-geo-orbit-rev" />
      </div>

      <div className="relative z-10 w-full max-w-xl card p-7 sm:p-9 anim-pop">
        <div className="flex flex-col items-center text-center mb-6">
          <BrandLogoBadge size={58} orgNameFallback={record?.orgName} />
          <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-pine-600 mt-4">
            Public document verification
          </p>
          <h1 className="font-editorial font-medium text-[clamp(24px,3.5vw,32px)] leading-tight tracking-[-0.03em] text-ink mt-1">
            Authenticity Register
          </h1>
        </div>

        <form onSubmit={submit} className="flex gap-2 mb-6 no-print">
          <input
            className="input font-mono uppercase tracking-wider flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value.toUpperCase())}
            placeholder="CTX-VRF-2026-XXXX"
            aria-label="Verification code"
          />
          <button type="submit" className="btn-primary">
            <IcSearch size={14} /> Verify
          </button>
        </form>

        {!lookup ? (
          <p className="text-[13px] text-ink-soft text-center py-6">
            Enter the verification code printed on the official letter, certificate, or transcript.
          </p>
        ) : !record ? (
          <div className="rounded-[14px] border border-clay-500/35 bg-clay-50/70 p-5 flex items-start gap-3">
            <span className="text-clay-600 shrink-0"><StatusGlyph kind="error" size={26} /></span>
            <div>
              <p className="text-[14px] font-semibold text-ink">Code not found</p>
              <p className="text-[12.5px] text-ink-soft mt-1 leading-relaxed">
                No issued record matches <code className="font-mono text-ink">{lookup}</code>. Confirm the code carefully or contact the issuing registry.
              </p>
            </div>
          </div>
        ) : record.status === 'revoked' ? (
          <div className="rounded-[14px] border border-clay-500/40 bg-clay-50/75 p-5 flex items-start gap-3">
            <span className="text-clay-600 shrink-0"><StatusGlyph kind="error" size={26} /></span>
            <div>
              <p className="text-[14px] font-semibold text-ink">Document revoked</p>
              <p className="text-[12.5px] text-ink-soft mt-1">
                {record.title} ({record.ref}) is no longer valid. {record.revokedReason}
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-[14px] border border-moss-600/35 bg-moss-50/60 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <span className="text-moss-600 shrink-0"><StatusGlyph kind="seal" size={28} /></span>
              <div className="flex-1 min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-moss-700">Authentic · Verified Record</p>
                <p className="text-[15.5px] font-semibold text-ink mt-0.5 leading-snug">{record.title}</p>
              </div>
              <QrMatrix value={`${window.location.origin}/verify/${record.code}`} size={68} className="rounded border border-line shrink-0" />
            </div>

            <div className="divide-y divide-line-soft border-t border-line-soft text-[12.5px]">
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Verification code</span><span className="font-mono font-semibold text-ink">{record.code}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Reference no.</span><span className="font-mono text-ink">{record.ref}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Document type</span><span className="text-ink">{record.docType}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Issuing organisation</span><span className="font-medium text-ink text-right">{record.orgName}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Signatory</span><span className="text-ink text-right">{record.signatoryName} · {record.signatoryTitle}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Issued</span><span className="text-ink">{fmtDateTime(record.issuedAt)}</span></div>
              <div className="py-2 flex justify-between gap-3"><span className="text-ink-faint">Integrity digest</span><span className="font-mono text-[11px] text-ink-soft break-all text-right">{record.digest}</span></div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 mt-6 pt-4 border-t border-line-soft no-print">
          <button type="button" className="btn-ghost" onClick={onHome}>
            <IcArrowLeft size={14} /> Return to workspace
          </button>
          {record && record.status === 'valid' && (
            <button type="button" className="btn-ghost" onClick={() => window.print()}>
              <IcPrinter size={14} /> Print confirmation
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
