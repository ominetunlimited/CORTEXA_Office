import { LOCAL_SUITES } from '../lib/suites';
import { OpenInEditor } from '../components/OpenInEditor';
import React, { useEffect, useMemo, useState } from 'react';
import { useStore, canSee } from '../lib/store';
import { PageHead, EmptyState, Confirm, Seg, Toggle, Modal, Field, CompletionBanner } from '../components/ui';
import {
  REGISTRY_EVENT,
  loadRegistry,
  toggleArchiveLegalHold,
  requestDisposalCert,
  coSignDisposalCert,
  type DisposalCertificate,
} from '../lib/registry-suite';
import { cx, relTime, fmtDate } from '../lib/utils';
import { IcArchive, IcRestore, IcShield, IcEnvelope, IcFile, IcSeal, IcUsers, IcCheckSquare, IcLock, IcStamp, IcCheck, IcX } from '../components/icons';

type Kind = 'all' | 'correspondence' | 'document' | 'matter' | 'meeting' | 'task';

interface Row {
  kind: Exclude<Kind, 'all'>;
  id: string;
  ref: string;
  title: string;
  meta: string;
  at: string;
  retentionYears: number;
  retentionBasis: string;
}

function retentionFor(kind: Row['kind'], rawMeta: string): { years: number; basis: string } {
  const lower = rawMeta.toLowerCase();
  if (lower.includes('financ') || lower.includes('voucher') || lower.includes('7 year')) {
    return { years: 7, basis: '7 years · Financial records schedule' };
  }
  if (lower.includes('circular') || lower.includes('3 year') || kind === 'task') {
    return { years: 3, basis: '3 years · Routine operational schedule' };
  }
  if (kind === 'meeting') return { years: 10, basis: '10 years · Statutory governance minutes' };
  return { years: 10, basis: '10 years · Correspondence & matters schedule' };
}

function retentionCountdown(atIso: string, years: number): { label: string; expired: boolean } {
  const start = Date.parse(atIso);
  if (Number.isNaN(start)) return { label: `${years} yr retention`, expired: false };
  const target = new Date(start);
  target.setFullYear(target.getFullYear() + years);
  const diffDays = Math.ceil((target.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return { label: `Eligible for disposal review (due ${fmtDate(target.toISOString())})`, expired: true };
  if (diffDays > 365) {
    const yrsLeft = Math.floor(diffDays / 365);
    const mosLeft = Math.floor((diffDays % 365) / 30);
    return { label: `${yrsLeft}y ${mosLeft}m remaining · until ${fmtDate(target.toISOString())}`, expired: false };
  }
  return { label: `${diffDays}d remaining · until ${fmtDate(target.toISOString())}`, expired: false };
}

export function ArchiveView() {
  const { db, me, canUser, restoreRecord, logEvent, toast, backend } = useStore();
  const [kind, setKind] = useState<Kind>('all');
  const [confirmRow, setConfirmRow] = useState<Row | null>(null);
  const [registry, setRegistry] = useState(loadRegistry);
  const [disposalTarget, setDisposalTarget] = useState<Row | null>(null);
  const [disposalReason, setDisposalReason] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setRegistry(loadRegistry());
    window.addEventListener(REGISTRY_EVENT, sync);
    return () => window.removeEventListener(REGISTRY_EVENT, sync);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    db.correspondence
      .filter((c) => c.orgId === me?.orgId && c.archived && canSee(me, c.security))
      .forEach((c) => {
        const meta = `${c.direction} · ${c.type}`;
        const r = retentionFor('correspondence', meta);
        out.push({ kind: 'correspondence', id: c.id, ref: c.ref, title: c.subject, meta, at: c.dateReceived, retentionYears: r.years, retentionBasis: r.basis });
      });
    db.documents
      .filter((d) => d.orgId === me?.orgId && d.archived && canSee(me, d.security))
      .forEach((d) => {
        const meta = `${d.category} · retention ${d.retention}`;
        const r = retentionFor('document', meta);
        out.push({ kind: 'document', id: d.id, ref: d.fileNumber, title: d.title, meta, at: d.updatedAt, retentionYears: r.years, retentionBasis: r.basis });
      });
    db.matters
      .filter((m) => m.orgId === me?.orgId && m.archived && canSee(me, m.security))
      .forEach((m) => {
        const r = retentionFor('matter', m.category);
        out.push({ kind: 'matter', id: m.id, ref: m.fileNumber, title: m.title, meta: m.category, at: m.updatedAt, retentionYears: r.years, retentionBasis: r.basis });
      });
    db.meetings
      .filter((m) => m.orgId === me?.orgId && m.archived)
      .forEach((m) => {
        const meta = `${m.date} · ${m.venue}`;
        const r = retentionFor('meeting', meta);
        out.push({ kind: 'meeting', id: m.id, ref: m.ref, title: m.title, meta, at: m.date, retentionYears: r.years, retentionBasis: r.basis });
      });
    db.tasks
      .filter((t) => t.orgId === me?.orgId && t.archived)
      .forEach((t) => {
        const r = retentionFor('task', t.status);
        out.push({ kind: 'task', id: t.id, ref: t.ref, title: t.title, meta: t.status, at: t.createdAt, retentionYears: r.years, retentionBasis: r.basis });
      });
    return out.filter((r) => kind === 'all' || r.kind === kind).sort((a, b) => b.at.localeCompare(a.at));
  }, [db, me, kind]);

  const legalHoldCount = rows.filter((r) => Boolean(registry.legalHolds[`${r.kind}:${r.id}`])).length;
  const certs = useMemo(
    () => registry.disposals.filter((d) => !me?.orgId || d.orgId === me.orgId),
    [registry.disposals, me?.orgId],
  );
  const pendingCerts = certs.filter((c) => c.status === 'pending').length;

  const ICONS: Record<Row['kind'], React.ReactNode> = {
    correspondence: <IcEnvelope size={15} />, document: <IcFile size={15} />, matter: <IcSeal size={15} />,
    meeting: <IcUsers size={15} />, task: <IcCheckSquare size={15} />,
  };

  const handleToggleHold = (r: Row, on: boolean) => {
    toggleArchiveLegalHold(r.kind, r.id, on, me?.name ?? 'Authorised officer', on ? 'Litigation / audit preservation hold' : '');
    logEvent(on ? 'Placed legal hold' : 'Released legal hold', r.kind, r.ref);
    toast(on ? `Legal hold placed on ${r.ref} — disposal frozen` : `Legal hold released on ${r.ref}`, on ? 'info' : 'success');
  };

  const submitDisposalRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposalTarget || !me) return;
    requestDisposalCert({
      orgId: me.orgId,
      recordKind: disposalTarget.kind,
      recordId: disposalTarget.id,
      recordRef: disposalTarget.ref,
      recordTitle: disposalTarget.title,
      retentionBasis: disposalTarget.retentionBasis,
      reason: disposalReason.trim() || 'Retention period elapsed; submitted for dual-officer destruction sign-off.',
      byId: me.id,
      byName: me.name,
    });
    logEvent('Requested disposal certificate', disposalTarget.kind, disposalTarget.ref);
    setBanner(`Disposal certificate requested for ${disposalTarget.ref}. A second distinct officer must co-sign before destruction is authorised.`);
    setDisposalTarget(null);
    setDisposalReason('');
  };

  const handleCoSign = (cert: DisposalCertificate, approve: boolean) => {
    if (!me) return;
    coSignDisposalCert(cert.id, me.id, me.name, approve);
    logEvent(approve ? 'Co-signed disposal certificate' : 'Rejected disposal certificate', cert.recordKind, cert.recordRef);
    if (approve) {
      setBanner(`Disposal certificate for ${cert.recordRef} is now dual-signed and certified (${cert.requestedByName} + ${me.name}).`);
    } else {
      toast(`Disposal request for ${cert.recordRef} rejected — record stays archived.`, 'info');
    }
  };

  return (
    <div className="space-y-4">
      <PageHead kicker="Institutional archive" title="Archive & retention"
        sub={LOCAL_SUITES ? 'Records are never destroyed silently. Apply Legal Holds to freeze records or issue dual-signed Disposal Certificates.' : 'Records are never destroyed silently. Archived records stay searchable and restorable.'}>
        <Seg value={kind} onChange={setKind} options={[
          { v: 'all', label: 'All' }, { v: 'correspondence', label: 'Corr.' }, { v: 'document', label: 'Docs' },
          { v: 'matter', label: 'Matters' }, { v: 'meeting', label: 'Meetings' }, { v: 'task', label: 'Tasks' },
        ]} />
      </PageHead>

      {banner && (
        <CompletionBanner
          title="Disposal governance updated"
          detail={banner}
          action={
            <button type="button" className="btn-ghost btn-sm" onClick={() => setBanner(null)}>
              Dismiss
            </button>
          }
        />
      )}

      <div className="grid md:grid-cols-3 gap-3">
        <div className="card p-4 md:col-span-2 flex gap-3">
          <span className="text-brass-600 mt-0.5"><IcShield size={18} /></span>
          <div>
            {!LOCAL_SUITES ? <>
              <p className="text-[13px] font-semibold text-ink">No retention schedule yet</p>
              <p className="text-[12px] text-ink-soft mt-1 leading-relaxed">Archived records are kept until someone with the right permission removes them. Nothing is deleted automatically, and records under legal hold cannot be deleted.</p>
            </> : backend ? <>
              <p className="text-[13px] font-semibold text-ink">Legal hold &amp; dual-officer disposal protection</p>
              <p className="text-[12px] text-ink-soft mt-1 leading-relaxed">Archived records are kept until someone with the right permission completes review. Nothing is deleted automatically, and records under Legal Hold cannot be disposed or removed.</p>
            </> : <>
              <p className="text-[13px] font-semibold text-ink">Retention schedule &amp; dual-signed destruction</p>
              <p className="text-[12px] text-ink-soft mt-1 leading-relaxed">
                Correspondence &amp; matters — <span className="font-semibold">10 years</span> after closure · Financial records — <span className="font-semibold">7 years</span> ·
                Routine circulars &amp; tasks — <span className="font-semibold">3 years</span>. Disposal requires a <span className="font-semibold">2-officer Disposal Certificate</span> (initiator + independent co-signer), and Legal Hold freezes any item immediately.
              </p>
            </>}
          </div>
        </div>
        <div className="card p-4 bg-pine-900 border-pine-800 sidebar-texture flex flex-col justify-between">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-brass-400">Archive ledger</p>
            <p className="font-display font-extrabold text-[30px] text-white mt-1 leading-none">{rows.length}</p>
          </div>
          {LOCAL_SUITES && <p className="text-[11.5px] text-pine-200 mt-2">
            {legalHoldCount} on legal hold · {pendingCerts} disposal cert{pendingCerts === 1 ? '' : 's'} pending
          </p>}
        </div>
      </div>

      {/* Dual-Signed Disposal Certificates Register */}
      {LOCAL_SUITES && certs.length > 0 && (
        <section className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-line-soft flex items-center justify-between gap-2 bg-surface-elevated/45">
            <p className="text-[12.5px] font-semibold text-ink flex items-center gap-1.5">
              <IcStamp size={14} className="text-pine-600" /> Disposal certificates (dual-officer sign-off)
            </p>
            <span className="font-mono text-[10.5px] text-ink-faint">{certs.length} total</span>
          </div>
          <div className="divide-y divide-line-soft">
            {certs.map((cert) => {
              const isSelf = me?.id === cert.requestedById;
              return (
                <div key={cert.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="ref text-pine-700 font-semibold">{cert.recordRef}</span>
                      <span className={cx(
                        'chip',
                        cert.status === 'certified' ? 'bg-moss-100 text-moss-700' : cert.status === 'rejected' ? 'bg-clay-100 text-clay-700' : 'bg-brass-100 text-brass-700',
                      )}>
                        {cert.status === 'certified' ? 'Dual-signed & certified' : cert.status === 'rejected' ? 'Rejected' : 'Awaiting co-signer'}
                      </span>
                    </div>
                    <p className="text-[13px] font-medium text-ink mt-0.5 truncate">{cert.recordTitle}</p>
                    <p className="text-[11px] text-ink-faint mt-0.5">
                      Initiated by {cert.requestedByName} ({fmtDate(cert.requestedAt)})
                      {cert.coSignedByName && ` · ${cert.status === 'certified' ? 'Co-signed' : 'Declined'} by ${cert.coSignedByName}`}
                      {' · '}{cert.retentionBasis}
                    </p>
                    <p className="text-[11.5px] text-ink-soft mt-0.5 italic">&ldquo;{cert.reason}&rdquo;</p>
                  </div>
                  {cert.status === 'pending' && canUser('archive') && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelf ? (
                        <span className="font-mono text-[10.5px] text-ink-faint border border-line rounded-md px-2.5 py-1">
                          Needs 2nd officer
                        </span>
                      ) : (
                        <>
                          <button type="button" className="btn-primary btn-sm" onClick={() => handleCoSign(cert, true)}>
                            <IcCheck size={12} /> Co-sign destruction
                          </button>
                          <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => handleCoSign(cert, false)}>
                            <IcX size={12} /> Decline
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {rows.length === 0 ? (
        <div className="card"><EmptyState icon={<IcArchive size={20} />} title="The archive is empty"
          body="Closed records move here when archived by authorised officers. Nothing is ever deleted without explicit approval." /></div>
      ) : (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {rows.map((r) => {
            const hold = LOCAL_SUITES ? registry.legalHolds[`${r.kind}:${r.id}`] : undefined;
            const countdown = retentionCountdown(r.at, r.retentionYears);
            const activeCert = certs.find((c) => c.recordKind === r.kind && c.recordId === r.id && c.status !== 'rejected');
            return (
              <div key={r.kind + r.id} data-record={r.title} data-ref={r.ref} className={cx('flex flex-wrap items-center gap-3 px-4 py-3', hold && 'bg-clay-50/45')}>
                <span className={cx(
                  'w-8 h-8 rounded-md flex items-center justify-center shrink-0',
                  hold ? 'bg-clay-100 text-clay-700' : 'bg-line-soft text-ink-soft',
                )}>
                  {hold ? <IcLock size={14} /> : ICONS[r.kind]}
                </span>
                <div className="min-w-[200px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium text-ink truncate">{r.title}</p>
                    {hold && (
                      <span className="font-mono text-[9.5px] uppercase tracking-[0.08em] px-1.5 py-0.5 rounded bg-clay-100 text-clay-700 border border-clay-300 font-semibold">
                        Legal hold
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-faint mt-0.5">
                    <span className="ref">{r.ref}</span> · {r.meta} · archived around {fmtDate(r.at)}
                  </p>
                  {LOCAL_SUITES && <p className={cx('text-[11px] font-mono mt-0.5', countdown.expired ? 'text-brass-700 font-semibold' : 'text-ink-faint')}>
                    {countdown.label}
                  </p>}
                </div>

                {LOCAL_SUITES && canUser('archive') && (
                  <div className="flex items-center gap-2 shrink-0 pr-2 border-r border-line-soft">
                    <span className="text-[11px] text-ink-soft">Hold</span>
                    <Toggle
                      checked={Boolean(hold)}
                      onChange={(v) => handleToggleHold(r, v)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {r.kind === 'document' && <OpenInEditor docId={r.id} />}
                  {LOCAL_SUITES && canUser('archive') && !hold && !activeCert && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-clay-600"
                      onClick={() => { setDisposalTarget(r); setDisposalReason(''); }}
                    >
                      <IcStamp size={13} /> Request disposal
                    </button>
                  )}
                  {LOCAL_SUITES && activeCert && (
                    <span className="font-mono text-[10px] text-brass-700 px-2 py-1 rounded border border-brass-300 bg-brass-50/70">
                      {activeCert.status === 'certified' ? 'Cert. signed' : 'Disposal pending'}
                    </span>
                  )}
                  {canUser('archive') && (
                    <button className="btn-ghost btn-sm" onClick={() => setConfirmRow(r)}><IcRestore size={13} /> Restore</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={!!disposalTarget}
        onClose={() => setDisposalTarget(null)}
        title="Initiate Disposal Certificate"
        subtitle={disposalTarget ? `${disposalTarget.ref} · ${disposalTarget.retentionBasis}` : undefined}
        w="max-w-md"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setDisposalTarget(null)}>Cancel</button>
            <button type="submit" form="disposal-form" className="btn-danger">Submit for co-signature</button>
          </>
        }
      >
        <form id="disposal-form" onSubmit={submitDisposalRequest} className="space-y-3">
          <div className="rounded-md border border-clay-200 bg-clay-50/70 px-3 py-2.5 text-[12px] text-clay-700 leading-relaxed">
            This does <strong>not</strong> delete the record immediately. A second, independent officer must co-sign this certificate before destruction is authorised.
          </div>
          <Field label="Reason / Statutory authority" req>
            <textarea
              className="textarea"
              rows={3}
              required
              value={disposalReason}
              onChange={(e) => setDisposalReason(e.target.value)}
              placeholder="e.g. Retention schedule elapsed and cleared by Internal Audit & Registry."
            />
          </Field>
        </form>
      </Modal>

      <Confirm open={!!confirmRow} onClose={() => setConfirmRow(null)} title="Restore this record?" tone="primary" confirmLabel="Restore to active register"
        body={<>Restoring returns <span className="font-semibold text-ink">{confirmRow?.title}</span> to the active register with its full history and versions intact. The action is written to the audit trail.</>}
        onConfirm={() => { if (confirmRow) { restoreRecord(confirmRow.kind, confirmRow.id); } }} />
    </div>
  );
}

void cx; void relTime;
