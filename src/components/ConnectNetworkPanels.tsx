import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import {
  CONNECT_NET_EVENT,
  VERIFIED_DIRECTORY,
  isBidOpenable,
  loadConnectNetwork,
  submitSealedBid,
  submitToIntakeDesk,
  unsealBid,
  type IntakeDesk,
  type IntakeSubmission,
  type SealedBid,
  type VerifiedHandle,
} from '../lib/connect-network';
import { CopyActionButton, EmptyState, Field, Modal } from './ui';
import { IcCheck, IcClock, IcLink, IcLock, IcPlus, IcSearch, IcSend, IcShield } from './icons';
import { cx, fmtDateTime } from '../lib/utils';

export type ConnectNetworkTab = 'directory' | 'intake' | 'bids';

export function ConnectNetworkPanels({ active }: { active: ConnectNetworkTab }) {
  const { me, org, toast, logEvent } = useStore();
  const [net, setNet] = useState(loadConnectNetwork);
  const [q, setQ] = useState('');
  const [intakeTarget, setIntakeTarget] = useState<{ handle: VerifiedHandle; desk: IntakeDesk } | null>(null);
  const [receiptModal, setReceiptModal] = useState<IntakeSubmission | null>(null);
  const [bidOpen, setBidOpen] = useState(false);
  const [openedBid, setOpenedBid] = useState<SealedBid | null>(null);

  useEffect(() => {
    const sync = () => setNet(loadConnectNetwork());
    window.addEventListener(CONNECT_NET_EVENT, sync);
    return () => window.removeEventListener(CONNECT_NET_EVENT, sync);
  }, []);

  const filteredHandles = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return VERIFIED_DIRECTORY;
    return VERIFIED_DIRECTORY.filter((v) =>
      [v.handle, v.orgName, v.sector, v.flow, v.region].some((x) => x.toLowerCase().includes(s)),
    );
  }, [q]);

  const handleUnseal = (bid: SealedBid) => {
    const r = unsealBid(bid.id, me?.name ?? 'Authorised officer');
    if (!r.ok || !r.bid) {
      toast(r.error ?? 'This sealed envelope cannot be opened yet.', 'error');
      return;
    }
    logEvent('Unsealed digital tender', 'connect', `${bid.tenderRef} · ${bid.bidderOrg}`);
    toast(`Envelope ${bid.tenderRef} unsealed and integrity verified.`, 'success');
    setOpenedBid(r.bid);
  };

  if (active === 'directory') {
    return (
      <div className="space-y-4">
        <div className="card p-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none"><IcSearch size={14} /></span>
            <input
              type="search"
              className="input !pl-9"
              placeholder="Search verified handles, sectors, or flows (G2G, B2G, B2B)…"
              aria-label="Search verified handles"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <span className="font-mono text-[11px] text-ink-faint px-2">{filteredHandles.length} verified</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredHandles.map((item) => (
            <article key={item.id} className="card p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] font-semibold text-pine-700 break-all">{item.handle}</span>
                    <span className="chip bg-pine-50 text-pine-700">{item.flow}</span>
                  </div>
                  <h3 className="font-display font-bold text-[15px] text-ink mt-1">{item.orgName}</h3>
                  <p className="text-[12px] text-ink-soft">{item.sector} · {item.region}</p>
                </div>
                <span className="w-8 h-8 rounded-[10px] bg-moss-100 text-moss-700 grid place-items-center shrink-0" title="Cryptographically verified handle">
                  <IcShield size={15} />
                </span>
              </div>

              <div className="text-[11px] font-mono text-ink-faint bg-surface-elevated/70 border border-line-soft rounded-[10px] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>Fingerprint: {item.fingerprint}</span>
                <span>Verified {item.verifiedAt}</span>
              </div>

              <div className="space-y-1.5">
                <p className="cx-kicker">Public intake desks</p>
                {item.intakeDesks.map((d) => (
                  <div key={d.id} className="rounded-[10px] border border-line-soft bg-paper/70 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium text-ink flex items-center gap-1.5">
                        {d.sealedOnly ? <IcLock size={12} className="text-brass-600 shrink-0" /> : <IcLink size={12} className="text-pine-600 shrink-0" />}
                        <span className="truncate">{d.name}</span>
                      </p>
                      <p className="text-[11px] text-ink-faint">{d.purpose} · SLA {d.slaHours}h</p>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost btn-sm shrink-0"
                      onClick={() => (d.sealedOnly ? setBidOpen(true) : setIntakeTarget({ handle: item, desk: d }))}
                    >
                      {d.sealedOnly ? 'Submit bid' : 'Submit'}
                    </button>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>

        {intakeTarget && (
          <IntakeSubmitModal
            handle={intakeTarget.handle}
            desk={intakeTarget.desk}
            senderOrg={org?.name ?? 'Your organisation'}
            senderName={me?.name ?? 'Authorised Officer'}
            onClose={() => setIntakeTarget(null)}
            onDone={(sub) => {
              setIntakeTarget(null);
              logEvent('Submitted to Connect intake desk', 'connect', `${sub.receiptNo} → ${sub.targetHandle}`);
              toast(`Immutable dispatch receipt issued: ${sub.receiptNo}`, 'success');
              setReceiptModal(sub);
            }}
          />
        )}
        {bidOpen && (
          <SealedBidModal
            bidderOrg={org?.name ?? 'Your organisation'}
            bidderName={me?.name ?? 'Authorised Officer'}
            onClose={() => setBidOpen(false)}
            onDone={(b) => {
              setBidOpen(false);
              logEvent('Submitted sealed tender bid', 'connect', `${b.tenderRef} · locked until ${b.openingAt}`);
              toast(`Sealed bid ${b.tenderRef} locked until opening time.`, 'success');
            }}
          />
        )}
        {receiptModal && <DispatchReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />}
      </div>
    );
  }

  if (active === 'intake') {
    return (
      <div className="space-y-4">
        <div className="rounded-[12px] border border-line bg-surface-elevated/60 px-4 py-3 text-[12.5px] text-ink-soft leading-relaxed">
          Every submission to an external Public Intake Desk generates an immutable <strong className="text-ink">SHA-256 dispatch receipt</strong> for tamper-evident chain of custody.
        </div>

        {net.submissions.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<IcSend size={20} />}
              title="No intake submissions yet"
              body="Open the Verified Directory tab to submit a document or verification request to any public intake desk."
            />
          </div>
        ) : (
          <div className="card divide-y divide-line-soft overflow-hidden">
            {net.submissions.map((s) => (
              <div key={s.id} className="p-4 flex flex-wrap items-start gap-3 justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11.5px] font-semibold text-pine-700">{s.receiptNo}</span>
                    <span className="chip bg-moss-100 text-moss-700">Receipt verified</span>
                  </div>
                  <p className="text-[13.5px] font-semibold text-ink">{s.subject}</p>
                  <p className="text-[12px] text-ink-soft">
                    To <strong className="text-ink">{s.targetOrg}</strong> ({s.targetHandle}) · {s.deskName}
                  </p>
                  <p className="font-mono text-[10.5px] text-ink-faint break-all">SHA-256: {s.receiptHash.slice(0, 32)}…</p>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <span className="font-mono text-[10.5px] text-ink-faint">{fmtDateTime(s.submittedAt)}</span>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setReceiptModal(s)}>
                    View receipt
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {receiptModal && <DispatchReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12.5px] text-ink-soft max-w-2xl">
          Digital tender envelopes are time-locked until the official bid-opening timestamp. Neither sender nor receiver can inspect bid values early.
        </p>
        <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => setBidOpen(true)}>
          <IcPlus size={14} /> Submit sealed bid
        </button>
      </div>

      <div className="card divide-y divide-line-soft overflow-hidden">
        {net.bids.map((b) => {
          const openable = isBidOpenable(b);
          const unsealed = Boolean(b.unsealedAt);
          return (
            <div key={b.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11.5px] font-semibold text-pine-700">{b.tenderRef}</span>
                  {unsealed ? (
                    <span className="chip bg-moss-100 text-moss-700"><IcCheck size={11} /> Unsealed</span>
                  ) : openable ? (
                    <span className="chip bg-brass-100 text-brass-700"><IcClock size={11} /> Ready to open</span>
                  ) : (
                    <span className="chip bg-steel-100 text-steel-700"><IcLock size={11} /> Time-locked</span>
                  )}
                </div>
                <p className="text-[13.5px] font-semibold text-ink">{b.tenderTitle}</p>
                <p className="text-[12px] text-ink-soft">
                  {b.bidderOrg} → <span className="font-mono">{b.targetHandle}</span>
                </p>
                <p className="font-mono text-[10.5px] text-ink-faint break-all">Commitment: {b.envelopeHash.slice(0, 28)}…</p>
                {unsealed ? (
                  <div className="mt-2 rounded-[10px] border border-moss-600/30 bg-moss-50/60 p-3 text-[12px]">
                    <p className="font-semibold text-ink">Bid amount: <span className="font-mono">{b.amountLabel}</span></p>
                    <p className="text-ink-soft mt-0.5">{b.summary}</p>
                    <p className="font-mono text-[10px] text-ink-faint mt-1">Unsealed by {b.unsealedBy} on {fmtDateTime(b.unsealedAt!)}</p>
                  </div>
                ) : (
                  <p className="text-[11.5px] text-ink-faint inline-flex items-center gap-1.5 mt-1">
                    <IcLock size={11} /> Opening timestamp: <strong className="text-ink font-mono">{fmtDateTime(b.openingAt)}</strong>
                  </p>
                )}
              </div>

              {!unsealed && (
                <button
                  type="button"
                  disabled={!openable}
                  className={cx('btn-sm shrink-0', openable ? 'btn-primary' : 'btn-ghost')}
                  onClick={() => handleUnseal(b)}
                  title={openable ? 'Unseal and verify hash commitment' : 'Locked until official opening timestamp'}
                >
                  {openable ? 'Unseal bid' : 'Locked'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {bidOpen && (
        <SealedBidModal
          bidderOrg={org?.name ?? 'Your organisation'}
          bidderName={me?.name ?? 'Authorised Officer'}
          onClose={() => setBidOpen(false)}
          onDone={(b) => {
            setBidOpen(false);
            logEvent('Submitted sealed tender bid', 'connect', `${b.tenderRef} · locked until ${b.openingAt}`);
            toast(`Sealed bid ${b.tenderRef} locked until opening time.`, 'success');
          }}
        />
      )}

      {openedBid && (
        <Modal open onClose={() => setOpenedBid(null)} title="Sealed envelope unsealed" subtitle={`${openedBid.tenderRef} · Hash verified`}>
          <div className="space-y-3 text-[13px]">
            <p className="font-semibold text-ink">{openedBid.tenderTitle}</p>
            <p className="text-ink-soft">Bidder: <strong className="text-ink">{openedBid.bidderOrg}</strong> ({openedBid.bidderName})</p>
            <p className="font-mono text-[15px] font-bold text-moss-700">{openedBid.amountLabel}</p>
            <p className="text-ink-soft leading-relaxed">{openedBid.summary}</p>
            <p className="font-mono text-[11px] text-ink-faint break-all bg-surface-elevated p-2.5 rounded-[10px]">
              SHA-256 commitment: {openedBid.envelopeHash}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function IntakeSubmitModal({
  handle,
  desk,
  senderOrg,
  senderName,
  onClose,
  onDone,
}: {
  handle: VerifiedHandle;
  desk: IntakeDesk;
  senderOrg: string;
  senderName: string;
  onClose: () => void;
  onDone: (sub: IntakeSubmission) => void;
}) {
  const [subject, setSubject] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    setBusy(true);
    try {
      const entry = await submitToIntakeDesk({
        targetHandle: handle.handle,
        targetOrg: handle.orgName,
        deskName: desk.name,
        senderOrg,
        senderName,
        subject,
        ref,
        note,
      });
      onDone(entry);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Submit to ${desk.name}`} subtitle={`${handle.orgName} · ${handle.handle}`}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Subject / Filing title" req>
          <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Q1 Vendor Invoice or Transcript Check" required />
        </Field>
        <Field label="Your reference number">
          <input className="input font-mono" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. ORG/FIN/2027/014" />
        </Field>
        <Field label="Cover note">
          <textarea className="input !py-2 min-h-[84px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Summary of enclosed documents or verification request…" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || !subject.trim()}>
            <IcSend size={14} /> {busy ? 'Sealing…' : 'Dispatch & get receipt'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SealedBidModal({
  bidderOrg,
  bidderName,
  onClose,
  onDone,
}: {
  bidderOrg: string;
  bidderName: string;
  onClose: () => void;
  onDone: (b: SealedBid) => void;
}) {
  const defaultOpen = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16);
  const [tenderRef, setTenderRef] = useState('');
  const [tenderTitle, setTenderTitle] = useState('');
  const [targetHandle, setTargetHandle] = useState(VERIFIED_DIRECTORY[0].handle);
  const [amountLabel, setAmountLabel] = useState('');
  const [summary, setSummary] = useState('');
  const [openingAt, setOpeningAt] = useState(defaultOpen);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenderRef.trim() || !tenderTitle.trim() || !amountLabel.trim()) return;
    setBusy(true);
    try {
      const b = await submitSealedBid({
        tenderRef,
        tenderTitle,
        targetHandle,
        bidderOrg,
        bidderName,
        amountLabel,
        summary,
        openingAt: new Date(openingAt).toISOString(),
      });
      onDone(b);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Submit sealed digital bid" subtitle="Time-locked with SHA-256 commitment until official opening">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Tender reference" req>
            <input className="input font-mono uppercase" value={tenderRef} onChange={(e) => setTenderRef(e.target.value)} placeholder="FMW/TEN/2027/008" required />
          </Field>
          <Field label="Procuring handle" req>
            <select className="input" value={targetHandle} onChange={(e) => setTargetHandle(e.target.value)}>
              {VERIFIED_DIRECTORY.map((v) => <option key={v.id} value={v.handle}>{v.handle} ({v.orgName})</option>)}
            </select>
          </Field>
        </div>
        <Field label="Tender title" req>
          <input className="input" value={tenderTitle} onChange={(e) => setTenderTitle(e.target.value)} placeholder="e.g. Rehabilitation of Registry Annex" required />
        </Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Bid amount (hidden until opening)" req>
            <input className="input font-mono" value={amountLabel} onChange={(e) => setAmountLabel(e.target.value)} placeholder="₦12,500,000.00" required />
          </Field>
          <Field label="Official bid-opening timestamp" req>
            <input type="datetime-local" className="input" value={openingAt} onChange={(e) => setOpeningAt(e.target.value)} required />
          </Field>
        </div>
        <Field label="Technical summary / compliance notes">
          <textarea className="input !py-2 min-h-[76px]" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Warranty, delivery timeline, tax & CAC compliance…" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || !tenderRef.trim() || !tenderTitle.trim() || !amountLabel.trim()}>
            <IcLock size={14} /> {busy ? 'Locking…' : 'Seal & lock envelope'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DispatchReceiptModal({ receipt, onClose }: { receipt: IntakeSubmission; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Immutable dispatch receipt" subtitle={`${receipt.receiptNo} · ${fmtDateTime(receipt.submittedAt)}`}>
      <div className="space-y-3 text-[12.5px]">
        <div className="rounded-[12px] border border-moss-600/30 bg-moss-50/60 p-3.5 space-y-1.5">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-moss-700">Chain-of-custody verified</p>
          <p className="text-[14px] font-semibold text-ink">{receipt.subject}</p>
          <p className="text-ink-soft">Delivered to <strong className="text-ink">{receipt.targetOrg}</strong> ({receipt.deskName})</p>
          {receipt.ref && <p className="font-mono text-[11px] text-ink-soft">Sender ref: {receipt.ref}</p>}
        </div>
        <div className="bg-surface-elevated border border-line-soft rounded-[10px] p-3">
          <p className="cx-kicker mb-1">SHA-256 Receipt Hash</p>
          <p className="font-mono text-[11px] text-ink break-all">{receipt.receiptHash}</p>
        </div>
        <div className="flex justify-end gap-2">
          <CopyActionButton text={`${receipt.receiptNo} | ${receipt.targetHandle} | SHA-256: ${receipt.receiptHash}`} label="Copy proof" copiedLabel="Copied" />
          <button type="button" className="btn-primary btn-sm" onClick={onClose}>Done</button>
        </div>
      </div>
    </Modal>
  );
}
