import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { EmptyState, Field, Modal } from './ui';
import { IcPlus, IcDownload, IcFile, IcCheck, IcSearch, IcTrash } from './icons';
import { cx, download, fmtDate } from '../lib/utils';
import { brandInitials, loadOrgBranding } from '../lib/org-branding';
import {
  REPORT_CADENCES,
  REPORT_CATEGORIES,
  REPORT_SCHEMA_EVENT,
  DATA_PULL_LABELS,
  loadReportSchemas,
  saveReportSchema,
  deleteCustomReportSchema,
  loadCompiledReports,
  saveCompiledReport,
  deleteCompiledReport,
  suggestedDateRange,
  compileReportFromSchema,
  compiledReportToMarkdown,
  type ReportCadence,
  type ReportCategory,
  type ReportSchema,
  type ReportSectionKind,
  type DataPullSource,
  type CompiledReportRecord,
  type CompiledSection,
} from '../lib/report-schemas';

export function ReportSchemaStudio() {
  const { db, me, org, departments, fmtMoney, toast, canUser } = useStore();
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [catFilter, setCatFilter] = useState<string>('All');
  const [subView, setSubView] = useState<'compile' | 'schemas' | 'library'>('library');
  const [compilingSchema, setCompilingSchema] = useState<ReportSchema | null>(null);
  const [creatingSchema, setCreatingSchema] = useState(false);
  const [viewingReport, setViewingReport] = useState<CompiledReportRecord | null>(null);

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1);
    window.addEventListener(REPORT_SCHEMA_EVENT, onChange);
    return () => window.removeEventListener(REPORT_SCHEMA_EVENT, onChange);
  }, []);

  const schemas = useMemo(() => loadReportSchemas(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const compiled = useMemo(() => loadCompiledReports(me?.orgId), [me?.orgId, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredSchemas = schemas.filter((s) => {
    if (catFilter !== 'All' && s.category !== catFilter) return false;
    if (!q.trim()) return true;
    const qq = q.toLowerCase();
    return s.name.toLowerCase().includes(qq) || s.description.toLowerCase().includes(qq) || s.code.toLowerCase().includes(qq);
  });

  const canManageSchemas = canUser('manageOrg') || canUser('approve') || me?.role === 'Organisation Admin' || me?.role === 'Super Admin';

  return (
    <div className="space-y-4">
      {/* Studio Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-surface-elevated border border-line" role="tablist">
          {([
            ['library', `Compiled reports (${compiled.length})`],
            ['schemas', `Report schemas (${schemas.length})`],
            ['compile', 'Quick compile'],
          ] as ['library' | 'schemas' | 'compile', string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subView === id}
              onClick={() => setSubView(id)}
              className={cx(
                'px-3 py-1.5 text-[12px] font-medium rounded-[8px] cursor-pointer transition-colors whitespace-nowrap',
                subView === id ? 'bg-card text-ink shadow-xs' : 'text-ink-faint hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="btn-ghost" onClick={() => setCreatingSchema(true)}>
            <IcPlus size={14} /> New report schema
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setCompilingSchema(schemas[1] ?? schemas[0])}
          >
            <IcPlus size={14} /> Compile report
          </button>
        </div>
      </div>

      {/* 1. Quick Compile Picker */}
      {subView === 'compile' && (
        <div className="card p-5 space-y-4">
          <div>
            <h3 className="font-display font-bold text-[15px] text-ink">Choose a report type to compile</h3>
            <p className="text-[12.5px] text-ink-faint mt-0.5">
              Every schema automatically pulls real records from your workspace for the period you pick — meeting minutes, monthly, quarterly, annual, narrative, inspection, audit, or custom.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {schemas.filter((s) => s.enabled !== false).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setCompilingSchema(s)}
                className="text-left p-4 rounded-[12px] border border-line bg-surface-elevated/35 hover:bg-surface-elevated hover:border-pine-600/60 transition-colors cursor-pointer"
              >
                <p className="text-[10.5px] font-mono text-ink-faint uppercase tracking-[0.08em]">
                  {s.code} · {s.category} · {s.defaultCadence}
                </p>
                <p className="text-[13.5px] font-semibold text-ink mt-1">{s.name}</p>
                <p className="text-[11.5px] text-ink-soft mt-1 line-clamp-2">{s.description}</p>
                <p className="text-[11px] font-mono text-pine-600 mt-2.5">
                  {s.sections.length} sections → Compile
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. Report Schemas Registry */}
      {subView === 'schemas' && (
        <div className="space-y-3">
          <div className="card p-3 flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 h-[36px] rounded-[9px] border border-line bg-surface-elevated/50">
              <IcSearch size={14} className="text-ink-faint shrink-0" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search report schemas (e.g. minutes, quarterly, narrative, audit)…"
                className="bg-transparent border-0 outline-none text-[12.5px] text-ink w-full placeholder:text-ink-faint"
              />
            </div>
            <select className="input !w-auto !py-1.5 text-[12.5px]" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="All">All categories</option>
              {REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="card divide-y divide-line-soft overflow-hidden">
            {filteredSchemas.map((s) => (
              <div key={s.id} className="p-4 flex flex-wrap items-start gap-3">
                <div className="min-w-[220px] flex-1">
                  <p className="text-[11px] font-mono text-ink-faint">
                    {s.code} · {s.category} · {s.defaultCadence} · {s.retentionYears}yr retention
                    {!s.isSystem && ' · Custom'}
                  </p>
                  <p className="text-[14px] font-semibold text-ink mt-0.5">{s.name}</p>
                  <p className="text-[12px] text-ink-soft mt-0.5 leading-snug">{s.description}</p>
                  <p className="text-[11px] text-ink-faint mt-1.5">
                    Sections: {s.sections.map((sec) => sec.title).join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" className="btn-primary btn-sm" onClick={() => setCompilingSchema(s)}>
                    Compile
                  </button>
                  {!s.isSystem && canManageSchemas && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-clay-600"
                      onClick={() => { deleteCustomReportSchema(s.id); toast('Custom schema removed'); }}
                      aria-label={`Delete ${s.name}`}
                    >
                      <IcTrash size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Compiled Reports Library */}
      {subView === 'library' && (
        compiled.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<IcFile size={20} />}
              title="No compiled reports yet"
              body="Pick any schema — Meeting Minutes, Monthly, Quarterly, Annual, Narrative, Field Inspection, Audit, or your own Custom schema — to compile live figures from the register."
            >
              <button type="button" className="btn-primary" onClick={() => setSubView('compile')}>Choose a report type</button>
            </EmptyState>
          </div>
        ) : (
          <div className="card divide-y divide-line-soft overflow-hidden">
            {compiled.map((r) => (
              <div
                key={r.id}
                className="p-4 flex flex-wrap items-center gap-3 hover:bg-surface-elevated/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setViewingReport(r)}
                  className="flex-1 min-w-[220px] text-left cursor-pointer"
                >
                  <p className="text-[11px] font-mono text-ink-faint">
                    {r.ref} · {r.schemaName} · {r.periodLabel} · {r.status}
                  </p>
                  <p className="text-[14px] font-semibold text-ink mt-0.5">{r.title}</p>
                  <p className="text-[11.5px] text-ink-soft mt-0.5">
                    {fmtDate(r.periodFrom)} to {fmtDate(r.periodTo)} · Prepared by {r.authorName}
                  </p>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => {
                      download(`${r.ref.replace(/\//g, '-')}.md`, compiledReportToMarkdown(r, org?.name), 'text/markdown');
                      toast('Report exported as Markdown');
                    }}
                  >
                    <IcDownload size={13} /> Export
                  </button>
                  <button type="button" className="btn-primary btn-sm" onClick={() => setViewingReport(r)}>
                    Open
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Compile Modal */}
      {compilingSchema && me && (
        <CompileFromSchemaModal
          schema={compilingSchema}
          allSchemas={schemas}
          departments={departments}
          onClose={() => setCompilingSchema(null)}
          onCompile={(chosen, title, cadence, label, from, to, deptId) => {
            const draft = compileReportFromSchema({
              db,
              orgId: me.orgId,
              schema: chosen,
              title,
              cadence,
              periodLabel: label,
              from,
              to,
              departmentId: deptId || undefined,
              authorId: me.id,
              authorName: me.name,
              fmtMoney,
            });
            saveCompiledReport(draft);
            setCompilingSchema(null);
            setViewingReport(draft);
            setSubView('library');
            toast(`${chosen.name} compiled from live records`);
          }}
        />
      )}

      {/* Report Viewer / Editor */}
      {viewingReport && (
        <CompiledReportModal
          report={viewingReport}
          orgName={org?.name}
          canApprove={canUser('approve') || canUser('manageOrg')}
          onClose={() => setViewingReport(null)}
          onSave={(updated) => { saveCompiledReport(updated); setViewingReport(updated); toast('Report saved'); }}
          onDelete={(id) => { deleteCompiledReport(id); setViewingReport(null); toast('Draft deleted'); }}
        />
      )}

      {/* Custom Schema Creator */}
      {creatingSchema && (
        <CreateSchemaModal
          onClose={() => setCreatingSchema(false)}
          onSave={(s) => {
            saveReportSchema(s);
            setCreatingSchema(false);
            setSubView('schemas');
            toast(`Report schema "${s.name}" created`);
          }}
        />
      )}
    </div>
  );
}

function CompileFromSchemaModal({
  schema,
  allSchemas,
  departments,
  onClose,
  onCompile,
}: {
  schema: ReportSchema;
  allSchemas: ReportSchema[];
  departments: { id: string; name: string }[];
  onClose: () => void;
  onCompile: (s: ReportSchema, title: string, cadence: ReportCadence, label: string, from: string, to: string, deptId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState(schema.id);
  const chosen = allSchemas.find((s) => s.id === selectedId) ?? schema;
  const [cadence, setCadence] = useState<ReportCadence>(chosen.defaultCadence);
  const range = useMemo(() => suggestedDateRange(cadence), [cadence]);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [label, setLabel] = useState(range.label);
  const [title, setTitle] = useState(`${chosen.name} — ${range.label}`);
  const [deptId, setDeptId] = useState('');

  const switchCadence = (next: ReportCadence) => {
    setCadence(next);
    const r = suggestedDateRange(next);
    setFrom(r.from); setTo(r.to); setLabel(r.label);
    setTitle(`${chosen.name} — ${r.label}`);
  };

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-lg"
      title="Compile report from live register"
      subtitle="Figures, open items, and meeting rosters are pulled automatically into an editable draft."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!from || !to || to < from}
            onClick={() => onCompile(chosen, title, cadence, label || `${from} to ${to}`, from, to, deptId)}
          >
            Compile draft
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Report schema" req>
          <select
            className="input"
            value={selectedId}
            onChange={(e) => {
              const s = allSchemas.find((x) => x.id === e.target.value) ?? schema;
              setSelectedId(s.id);
              const r = suggestedDateRange(s.defaultCadence);
              setCadence(s.defaultCadence);
              setFrom(r.from); setTo(r.to); setLabel(r.label);
              setTitle(`${s.name} — ${r.label}`);
            }}
          >
            {allSchemas.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.category})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cadence / Period type">
            <select className="input" value={cadence} onChange={(e) => switchCadence(e.target.value as ReportCadence)}>
              {REPORT_CADENCES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Department scope">
            <select className="input" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
              <option value="">Whole organisation</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Report title" req>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" req><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To" req error={to < from ? 'End date precedes start.' : undefined}><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Period label">
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Q4 2026 or FY 2026" />
        </Field>
      </div>
    </Modal>
  );
}

function CompiledReportModal({
  report,
  orgName,
  canApprove,
  onClose,
  onSave,
  onDelete,
}: {
  report: CompiledReportRecord;
  orgName?: string;
  canApprove: boolean;
  onClose: () => void;
  onSave: (r: CompiledReportRecord) => void;
  onDelete: (id: string) => void;
}) {
  const { me } = useStore();
  const [title, setTitle] = useState(report.title);
  const [sections, setSections] = useState<CompiledSection[]>(report.sections);
  const locked = report.status === 'Approved' || report.status === 'Archived';

  const updateText = (idx: number, val: string) => {
    setSections((prev) => prev.map((s, i) => (i === idx ? { ...s, text: val } : s)));
  };

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-3xl"
      title={report.title}
      subtitle={`${report.ref} · ${report.schemaName} · ${report.periodLabel} · ${report.status}`}
      footer={
        <>
          <button
            type="button"
            className="btn-ghost mr-auto"
            onClick={() => download(`${report.ref.replace(/\//g, '-')}.md`, compiledReportToMarkdown({ ...report, title, sections }, orgName), 'text/markdown')}
          >
            <IcDownload size={13} /> Download Markdown
          </button>
          {!locked && (
            <button type="button" className="btn-ghost !text-clay-600" onClick={() => onDelete(report.id)}>
              Delete draft
            </button>
          )}
          {!locked && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onSave({ ...report, title: title.trim() || report.title, sections, updatedAt: new Date().toISOString() })}
            >
              Save draft
            </button>
          )}
          {!locked && canApprove && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => onSave({
                ...report,
                title: title.trim() || report.title,
                sections,
                status: 'Approved',
                approvedByName: me?.name ?? 'Authorised Officer',
                approvedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              })}
            >
              <IcCheck size={14} /> Approve &amp; freeze
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
        </>
      }
    >
      <div className="space-y-4">
        {!locked && (
          <Field label="Title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        )}
        <div className="doc-canvas rounded-[12px] border border-line p-5 space-y-5 max-h-[55vh] overflow-y-auto font-doc">
          {(() => {
            const b = loadOrgBranding();
            if (b.placements.reports === false) return null;
            const displayOrg = b.name || orgName || 'Organisation';
            return (
              <header className="flex items-center gap-3 pb-3.5 border-b-2" style={{ borderColor: b.accent || '#0b8cd0' }}>
                {(b.logo || displayOrg) && (
                  <span className="w-10 h-10 rounded-lg bg-white border border-line grid place-items-center overflow-hidden shrink-0 font-display font-bold text-[12px]" style={{ color: b.accent || '#0b8cd0' }}>
                    {b.logo ? <img src={b.logo} alt={displayOrg} className="w-full h-full object-contain p-1" /> : brandInitials(displayOrg)}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-display font-bold text-[14px] leading-tight truncate">{displayOrg}</p>
                  <p className="font-sans text-[11px] opacity-70 truncate">{report.periodLabel} · {report.schemaName}</p>
                </div>
              </header>
            );
          })()}
          {sections.map((sec, idx) => (
            <section key={sec.key} className="space-y-2 pb-4 border-b border-line-soft last:border-0 last:pb-0">
              <h4 className="font-display font-bold text-[13.5px] uppercase tracking-[0.04em]">{idx + 1}. {sec.title}</h4>
              {sec.metrics?.length && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-2">
                  {sec.metrics.map((m) => (
                    <div key={m.label} className="rounded-[9px] border border-line-soft p-2.5">
                      <p className="text-[10px] font-sans opacity-70">{m.label}</p>
                      <p className="text-[15px] font-bold font-mono tabular-nums mt-0.5">{m.value}</p>
                      {m.note && <p className="text-[10px] font-sans opacity-60">{m.note}</p>}
                    </div>
                  ))}
                </div>
              )}
              {sec.rows?.length && sec.columns?.length && (
                <div className="overflow-x-auto my-2">
                  <table className="w-full text-[12px] font-sans border-collapse">
                    <thead>
                      <tr className="border-b border-line">
                        {sec.columns.map((c) => <th key={c} className="text-left py-1.5 pr-3 font-semibold">{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.map((row, ri) => (
                        <tr key={ri} className="border-b border-line-soft last:border-0">
                          {row.map((cell, ci) => <td key={ci} className="py-1.5 pr-3">{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {locked ? (
                <p className="text-[13.5px] whitespace-pre-wrap leading-relaxed">{sec.text || '—'}</p>
              ) : (
                <textarea
                  className="w-full rounded-[9px] border border-line bg-transparent px-3 py-2 text-[13.5px] leading-relaxed outline-none focus:border-pine-600"
                  rows={sec.kind === 'narrative' ? 4 : 3}
                  value={sec.text}
                  onChange={(e) => updateText(idx, e.target.value)}
                  placeholder="Write section commentary…"
                />
              )}
            </section>
          ))}
        </div>
        {report.approvedAt && (
          <p className="text-[11.5px] text-ink-faint">
            Approved &amp; frozen by {report.approvedByName} on {fmtDate(report.approvedAt)}.
          </p>
        )}
      </div>
    </Modal>
  );
}

function CreateSchemaModal({ onClose, onSave }: { onClose: () => void; onSave: (s: ReportSchema) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<ReportCategory>('Custom');
  const [cadence, setCadence] = useState<ReportCadence>('monthly');
  const [description, setDescription] = useState('');
  const [retention, setRetention] = useState(7);
  const [dataSource, setDataSource] = useState<DataPullSource>('correspondence');
  const [sectionTitle, setSectionTitle] = useState('');
  const [sectionKind, setSectionKind] = useState<ReportSectionKind>('narrative');
  const [sections, setSections] = useState<{ title: string; kind: ReportSectionKind }[]>([
    { title: 'Executive Summary', kind: 'narrative' },
    { title: 'Key Figures', kind: 'metrics' },
    { title: 'Recommendations & Actions', kind: 'bullets' },
  ]);

  const addSec = () => {
    if (!sectionTitle.trim()) return;
    setSections((prev) => [...prev, { title: sectionTitle.trim(), kind: sectionKind }]);
    setSectionTitle('');
  };

  const valid = name.trim().length >= 3 && sections.length > 0;
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-xl"
      title="Create custom report schema"
      subtitle="Define any institutional report structure once — staff can compile it repeatedly with live figures."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!valid}
            onClick={() => onSave({
              id: `rs_custom_${Date.now()}`,
              code: (code.trim() || name.trim().slice(0, 3)).toUpperCase().slice(0, 4),
              name: name.trim(),
              category,
              defaultCadence: cadence,
              description: description.trim() || `Custom ${category.toLowerCase()} report template.`,
              postures: ['all'],
              approvalRequired: true,
              retentionYears: retention,
              dataSources: [dataSource],
              enabled: true,
              createdAt: new Date().toISOString(),
              sections: sections.map((sec, idx) => ({
                key: `sec_${idx}_${sec.title.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 14)}`,
                title: sec.title,
                kind: sec.kind,
                prompt: `Complete ${sec.title.toLowerCase()}.`,
                dataSource: sec.kind === 'metrics' || sec.kind === 'table' ? dataSource : undefined,
              })),
            })}
          >
            Save schema
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Report type name" req>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Clinic Ward Census, Security Sitrep" />
          </Field>
          <Field label="Code">
            <input className="input uppercase font-mono" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="SIT" />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Category">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value as ReportCategory)}>
              {REPORT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Default cadence">
            <select className="input" value={cadence} onChange={(e) => setCadence(e.target.value as ReportCadence)}>
              {REPORT_CADENCES.map((c) => <option key={c.value} value={c.value}>{c.short}</option>)}
            </select>
          </Field>
          <Field label="Retention (yrs)">
            <input type="number" min={1} max={50} className="input" value={retention} onChange={(e) => setRetention(Number(e.target.value) || 7)} />
          </Field>
        </div>
        <Field label="Primary live data pull">
          <select className="input" value={dataSource} onChange={(e) => setDataSource(e.target.value as DataPullSource)}>
            {Object.entries(DATA_PULL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Description">
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="When should staff use this report?" />
        </Field>
        <div className="pt-2 border-t border-line-soft space-y-2">
          <p className="text-[11.5px] font-semibold text-ink">Report sections ({sections.length})</p>
          <div className="space-y-1.5">
            {sections.map((sec, i) => (
              <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-[8px] bg-surface-elevated/60 text-[12px]">
                <span className="text-ink font-medium">{i + 1}. {sec.title} <span className="text-ink-faint font-mono text-[10.5px]">· {sec.kind}</span></span>
                <button type="button" className="text-clay-600 text-[11px] cursor-pointer" onClick={() => setSections((p) => p.filter((_, idx) => idx !== i))}>Remove</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input className="input flex-1" value={sectionTitle} onChange={(e) => setSectionTitle(e.target.value)} placeholder="Add section title…" />
            <select className="input !w-auto" value={sectionKind} onChange={(e) => setSectionKind(e.target.value as ReportSectionKind)}>
              <option value="narrative">Narrative</option>
              <option value="bullets">Bullets</option>
              <option value="metrics">Live metrics</option>
              <option value="table">Table</option>
              <option value="decisions">Decisions</option>
              <option value="attendees">Attendees</option>
              <option value="checklist">Checklist</option>
              <option value="signatures">Signatures</option>
            </select>
            <button type="button" className="btn-ghost" onClick={addSec}>Add</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
