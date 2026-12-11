import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal, EmptyState } from '../components/ui';
import { IcPlus, IcCheck, IcDownload } from '../components/icons';
import { download, fmtDate } from '../lib/utils';
import type { ExecutiveReport, ReportPeriodKind, ReportSection } from '../lib/types';

/* Executive reports: compiled from the organisation's own records, edited as a draft, approved by someone other than the author, then frozen. */
const KINDS: ReportPeriodKind[] = ['Monthly', 'Quarterly', 'Biannual', 'Annual', 'Custom'];
const toISO = (d: Date) => d.toISOString().slice(0, 10);

export function ExecReports() {
  const { db, me, users, canUser, compileReport, approveReport, archiveReport } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [compiling, setCompiling] = useState(false);
  const reports = useMemo(() => db.reports.filter((r) => r.orgId === me?.orgId).sort((a, b) => b.periodTo.localeCompare(a.periodTo)), [db.reports, me]);
  const canCompile = canUser('approve') || canUser('manageOrg');
  const name = (id?: string) => users.find((u) => u.id === id)?.name ?? 'Unknown';
  const sel = reports.find((r) => r.id === open);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="text-[12.5px] text-ink-soft flex-1">Each report is compiled from the organisation's real records for the period you choose. Add your commentary, then another authorised officer approves it. Once approved it is frozen.</p>
        {canCompile && <button className="btn-primary" onClick={() => setCompiling(true)}><IcPlus size={14} /> Compile report</button>}
      </div>
      {reports.length === 0 ? <EmptyState icon={<IcCheck size={20} />} title="No executive reports yet" body={canCompile ? 'Compile the first report for a month, quarter or year.' : 'Reports prepared by the executive office appear here once you are authorised to read them.'} /> : (
        <div className="card divide-y divide-line-soft">
          {reports.map((r) => (
            <button key={r.id} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-line-soft/40 cursor-pointer" data-report={r.ref} onClick={() => setOpen(r.id)}>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold text-ink truncate">{r.title}</p>
                <p className="text-[11.5px] text-ink-faint">{r.ref} · {r.periodLabel} · prepared by {name(r.createdBy)}</p>
              </div>
              <span className={`chip ${r.status === 'Approved' ? 'bg-moss-100 text-moss-700' : r.status === 'Archived' ? 'bg-line-soft text-ink-soft' : 'bg-brass-100 text-brass-700'}`}>{r.status === 'Draft' ? 'Draft' : r.status}</span>
            </button>
          ))}
        </div>
      )}
      {compiling && <CompileModal onClose={() => setCompiling(false)} onSave={(v) => { compileReport(v); setCompiling(false); }} />}
      {sel && <ReportModal report={sel} name={name} canApprove={canUser('approve') && sel.createdBy !== me?.id} onClose={() => setOpen(null)} onApprove={() => approveReport(sel.id)} onArchive={() => archiveReport(sel.id)} />}
    </div>
  );
}

function CompileModal({ onClose, onSave }: { onClose: () => void; onSave: (v: { title: string; kind: ReportPeriodKind; from: string; to: string; label?: string }) => void }) {
  const now = new Date(); const y = now.getFullYear();
  const [title, setTitle] = useState(''); const [kind, setKind] = useState<ReportPeriodKind>('Quarterly');
  const [from, setFrom] = useState(toISO(new Date(y, now.getMonth() - (now.getMonth() % 3), 1))); const [to, setTo] = useState(toISO(now)); const [label, setLabel] = useState('');
  return (
    <Modal open onClose={onClose} title="Compile a report" subtitle="The figures are counted from your records for this period. You can add commentary before it is approved."
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!title.trim() || !from || !to || to < from} onClick={() => onSave({ title: title.trim(), kind, from, to, label: label.trim() || undefined })}>Compile draft</button></>}>
      <div className="space-y-3">
        <Field label="Title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Quarterly report to the Board" /></Field>
        <Field label="Period type"><select className="input" value={kind} onChange={(e) => setKind(e.target.value as ReportPeriodKind)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" req><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To" req error={to < from ? 'The end cannot be before the start.' : undefined}><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Period label" hint="Optional, for example Q3 2026 or FY 2026."><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function ReportModal({ report, name, canApprove, onClose, onApprove, onArchive }: { report: ExecutiveReport; name: (id?: string) => string; canApprove: boolean; onClose: () => void; onApprove: () => void; onArchive: () => void }) {
  const { saveReport, canUser, me } = useStore();
  const [title, setTitle] = useState(report.title);
  const [secs, setSecs] = useState<ReportSection[]>(report.sections);
  const draft = report.status === 'Draft';
  const canEdit = draft && (report.createdBy === me?.id || canUser('manageOrg'));
  const dirty = title !== report.title || JSON.stringify(secs) !== JSON.stringify(report.sections);
  const exportTxt = () => download(`${report.ref.replace(/\//g, '-')}.txt`, [`${report.title}`, `${report.ref} · ${report.periodLabel} (${report.periodFrom} to ${report.periodTo})`, `Status: ${report.status}`, '', ...secs.flatMap((s) => [s.label.toUpperCase(), s.body || '(no commentary)', ''])].join('\n'), 'text/plain');
  return (
    <Modal open onClose={onClose} w="max-w-2xl" title={report.title} subtitle={`${report.ref} · ${report.periodLabel} · ${fmtDate(report.periodFrom)} to ${fmtDate(report.periodTo)}`}
      footer={<>
        <button className="btn-ghost mr-auto" onClick={exportTxt}><IcDownload size={13} /> Download</button>
        {canEdit && <button className="btn-ghost" disabled={!dirty || !title.trim()} onClick={() => saveReport(report.id, title.trim(), secs)}>Save draft</button>}
        {draft && canApprove && <button className="btn-primary" disabled={dirty} title={dirty ? 'Save your changes before approving' : undefined} onClick={() => { onApprove(); onClose(); }}>Approve and freeze</button>}
        {report.status === 'Approved' && (canUser('approve') || canUser('manageOrg')) && <button className="btn-ghost" onClick={() => { onArchive(); onClose(); }}>Archive</button>}
        <button className="btn-ghost" onClick={onClose}>Close</button></>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 items-center text-[12px] text-ink-soft">
          <span className={`chip ${report.status === 'Approved' ? 'bg-moss-100 text-moss-700' : report.status === 'Archived' ? 'bg-line-soft text-ink-soft' : 'bg-brass-100 text-brass-700'}`}>{report.status}</span>
          <span>Prepared by {name(report.createdBy)}</span>
          {report.approvedAt && <span>· approved by {name(report.approvedBy)} on {fmtDate(report.approvedAt)}</span>}
        </div>
        {draft && !canApprove && report.createdBy === me?.id && <p className="text-[12px] text-ink-faint">You prepared this draft, so another authorised officer must approve it.</p>}
        {canEdit && <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>}
        {secs.map((s, i) => (
          <div key={s.key}>
            <p className="label">{s.label}</p>
            {canEdit && s.key === 'highlights'
              ? <textarea className="input" rows={4} value={s.body} placeholder="Add your commentary on the period." onChange={(e) => setSecs(secs.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
              : <p className="text-[13px] text-ink whitespace-pre-wrap">{s.body || <span className="text-ink-faint">No commentary.</span>}</p>}
          </div>
        ))}
        {report.snapshot && <p className="text-[11px] text-ink-faint pt-2 border-t border-line-soft">Frozen on approval. The figures above were compiled on {fmtDate(report.snapshot.compiledAt)} and cannot be altered.</p>}
      </div>
    </Modal>
  );
}
