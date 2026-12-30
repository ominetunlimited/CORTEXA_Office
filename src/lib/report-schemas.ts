/* ==========================================================================
   CORTEXA OFFICE — UNIVERSAL REPORT SCHEMA ENGINE & COMPILER
   --------------------------------------------------------------------------
   Accommodates ANY type of institutional report across every sector and
   cadence (Minutes, Monthly, Quarterly, Semi-Annual, Annual, Narrative,
   Field Visit, Audit, Incident, Procurement, Handover, Board Pack, or any
   user-defined Custom schema).

   The compiler reads real records from the active workspace DB for the
   chosen date range / period and populates editable structured sections.
   Designed to map directly onto Supabase `report_schemas` & `compiled_reports`
   in the main CORTEXA_Office repository.
   ========================================================================== */

import type { DB } from './types';
import type { OrgPosture } from './office-schemas';

export type ReportCadence =
  | 'adhoc'
  | 'meeting'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semi-annual'
  | 'annual'
  | 'narrative';

export type ReportCategory =
  | 'Minutes'
  | 'Operational'
  | 'Executive'
  | 'Narrative'
  | 'Financial'
  | 'Compliance'
  | 'Field'
  | 'Custom';

export type ReportSectionKind =
  | 'narrative'
  | 'bullets'
  | 'metrics'
  | 'table'
  | 'decisions'
  | 'attendees'
  | 'checklist'
  | 'signatures';

export type DataPullSource =
  | 'correspondence'
  | 'documents'
  | 'tasks'
  | 'meetings'
  | 'finance'
  | 'approvals'
  | 'matters'
  | 'assets';

export interface ReportSectionSchema {
  key: string;
  title: string;
  kind: ReportSectionKind;
  required?: boolean;
  prompt: string;
  dataSource?: DataPullSource;
  columns?: string[];
  defaultItems?: string[];
}

export interface ReportSchema {
  id: string;
  code: string;
  name: string;
  category: ReportCategory;
  defaultCadence: ReportCadence;
  description: string;
  postures: (OrgPosture | 'all')[];
  approvalRequired: boolean;
  retentionYears: number;
  dataSources: DataPullSource[];
  sections: ReportSectionSchema[];
  isSystem?: boolean;
  enabled?: boolean;
  createdBy?: string;
  createdAt: string;
}

export interface CompiledMetric {
  label: string;
  value: string | number;
  note?: string;
}

export interface CompiledSection {
  key: string;
  title: string;
  kind: ReportSectionKind;
  text: string;
  metrics?: CompiledMetric[];
  rows?: string[][];
  columns?: string[];
}

export interface CompiledReportRecord {
  id: string;
  orgId: string;
  ref: string;
  schemaId: string;
  schemaName: string;
  category: ReportCategory;
  title: string;
  cadence: ReportCadence;
  periodLabel: string;
  periodFrom: string;
  periodTo: string;
  departmentId?: string;
  status: 'Draft' | 'In Review' | 'Approved' | 'Archived';
  sections: CompiledSection[];
  authorId: string;
  authorName: string;
  approvedByName?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const REPORT_CADENCES: { value: ReportCadence; label: string; short: string }[] = [
  { value: 'meeting', label: 'Per meeting / sitting', short: 'Meeting' },
  { value: 'weekly', label: 'Weekly', short: 'Weekly' },
  { value: 'monthly', label: 'Monthly', short: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly', short: 'Quarterly' },
  { value: 'semi-annual', label: 'Semi-annual (6 months)', short: 'Semi-annual' },
  { value: 'annual', label: 'Annual / Full year', short: 'Annual' },
  { value: 'narrative', label: 'Narrative / Donor impact', short: 'Narrative' },
  { value: 'adhoc', label: 'Ad-hoc / As needed', short: 'Ad-hoc' },
];

export const REPORT_CATEGORIES: ReportCategory[] = [
  'Minutes', 'Operational', 'Executive', 'Narrative', 'Financial', 'Compliance', 'Field', 'Custom',
];

export const DATA_PULL_LABELS: Record<DataPullSource, string> = {
  correspondence: 'Correspondence register',
  documents: 'Document vault',
  tasks: 'Tasks & actions',
  meetings: 'Meetings & sittings',
  finance: 'Finance ledger',
  approvals: 'Approvals queue',
  matters: 'Matters & case files',
  assets: 'Assets register',
};

const SCHEMAS_KEY = 'cortexa.report.schemas.v1';
const COMPILED_KEY = 'cortexa.report.compiled.v1';
export const REPORT_SCHEMA_EVENT = 'cortexa:report-schemas-changed';

function emit() {
  try { window.dispatchEvent(new CustomEvent(REPORT_SCHEMA_EVENT)); } catch { /* ignore */ }
}

export const BUILTIN_REPORT_SCHEMAS: ReportSchema[] = [
  {
    id: 'rs_minutes',
    code: 'MIN',
    name: 'Meeting Minutes',
    category: 'Minutes',
    defaultCadence: 'meeting',
    description: 'Formal record of attendance, agenda deliberations, resolutions, and assigned action points.',
    postures: ['all'],
    approvalRequired: true,
    retentionYears: 15,
    dataSources: ['meetings', 'tasks'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'attendance', title: 'Attendance & Apologies', kind: 'attendees', required: true, prompt: 'List present members, observers, and recorded apologies.', dataSource: 'meetings' },
      { key: 'opening', title: 'Opening & Confirmation of Previous Minutes', kind: 'narrative', prompt: 'Note quorum confirmation, opening remarks, and matters arising from the prior sitting.' },
      { key: 'deliberations', title: 'Key Deliberations', kind: 'bullets', required: true, prompt: 'Capture agenda discussions concisely without attributing confidential remarks outside protocol.' },
      { key: 'resolutions', title: 'Resolutions & Decisions Adopted', kind: 'decisions', required: true, prompt: 'Number each adopted resolution clearly with mover/approver where applicable.' },
      { key: 'actions', title: 'Action Register', kind: 'table', columns: ['Action Item', 'Owner', 'Due Date', 'Status'], dataSource: 'tasks', prompt: 'Assign every action point to a named officer and target date.' },
      { key: 'signoff', title: 'Chair & Secretary Sign-off', kind: 'signatures', prompt: 'Signed as a true record of proceedings.' },
    ],
  },
  {
    id: 'rs_monthly',
    code: 'MON',
    name: 'Monthly Operational Report',
    category: 'Operational',
    defaultCadence: 'monthly',
    description: 'Departmental or organisation-wide monthly summary pulling correspondence, tasks, documents, and expenditure.',
    postures: ['all'],
    approvalRequired: true,
    retentionYears: 7,
    dataSources: ['correspondence', 'documents', 'tasks', 'meetings', 'finance', 'approvals'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'summary', title: 'Executive Summary', kind: 'narrative', required: true, prompt: 'Highlight the month’s headline achievements, operational pace, and critical escalations.' },
      { key: 'metrics', title: 'Register & Activity Figures', kind: 'metrics', dataSource: 'correspondence', prompt: 'Live figures compiled from workspace records for the selected month.' },
      { key: 'deliverables', title: 'Key Deliverables Completed', kind: 'bullets', prompt: 'List completed milestones, dispatched outputs, and major approvals.' },
      { key: 'challenges', title: 'Bottlenecks & Risks', kind: 'bullets', prompt: 'Call out overdue deadlines, resource gaps, or policy blockers requiring leadership action.' },
      { key: 'next_month', title: 'Priorities for Next Month', kind: 'checklist', prompt: 'Top concrete priorities committed for the coming month.' },
    ],
  },
  {
    id: 'rs_quarterly',
    code: 'QTR',
    name: 'Quarterly Board & Executive Report',
    category: 'Executive',
    defaultCadence: 'quarterly',
    description: 'Structured 90-day strategic review covering governance metrics, finance burn, open matters, and board decisions.',
    postures: ['all'],
    approvalRequired: true,
    retentionYears: 10,
    dataSources: ['correspondence', 'documents', 'tasks', 'meetings', 'finance', 'approvals', 'matters', 'assets'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'overview', title: 'Quarter-in-Review Overview', kind: 'narrative', required: true, prompt: 'Frame overall institutional performance against quarterly targets.' },
      { key: 'kpi', title: 'Institutional Performance Snapshot', kind: 'metrics', dataSource: 'finance', prompt: 'Consolidated figures pulled across registry, workflow, and finance.' },
      { key: 'finance_note', title: 'Financial Performance & Budget Utilisation', kind: 'narrative', dataSource: 'finance', prompt: 'Summarise income, expenditure trends, variances, and cash position.' },
      { key: 'matters_risk', title: 'Strategic Matters & Risk Register', kind: 'table', columns: ['Matter / Risk', 'Severity', 'Owner', 'Mitigation'], dataSource: 'matters', prompt: 'List active matters requiring board awareness or formal directive.' },
      { key: 'decisions_req', title: 'Board Decisions Requested', kind: 'decisions', prompt: 'Specify approvals, policy updates, or budget virements required.' },
      { key: 'signoff', title: 'Executive Sign-off', kind: 'signatures', prompt: 'Prepared and verified prior to circulation.' },
    ],
  },
  {
    id: 'rs_annual',
    code: 'ANN',
    name: 'Annual Institutional Report',
    category: 'Executive',
    defaultCadence: 'annual',
    description: 'Full-year statutory and stakeholder publication combining leadership foreword, audited metrics, impact, and outlook.',
    postures: ['all'],
    approvalRequired: true,
    retentionYears: 25,
    dataSources: ['correspondence', 'documents', 'tasks', 'meetings', 'finance', 'matters', 'assets'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'foreword', title: 'Executive Foreword', kind: 'narrative', required: true, prompt: 'Message from the head of institution reflecting on the year.' },
      { key: 'highlights', title: 'Year-at-a-Glance Metrics', kind: 'metrics', dataSource: 'documents', prompt: 'Full-year register, delivery, and financial metrics.' },
      { key: 'programmes', title: 'Core Achievements by Unit', kind: 'narrative', prompt: 'Synthesise major unit accomplishments, partnerships, and milestones.' },
      { key: 'financials', title: 'Financial Stewardship Summary', kind: 'narrative', dataSource: 'finance', prompt: 'Present full-year inflows, expenditures, reserves, and audit posture.' },
      { key: 'governance', title: 'Governance, Compliance & Staff', kind: 'narrative', prompt: 'Summarise meetings held, policy reforms, staffing, and audit outcomes.' },
      { key: 'outlook', title: 'Strategic Outlook for Coming Year', kind: 'bullets', prompt: 'Key objectives and investment priorities for the next fiscal year.' },
    ],
  },
  {
    id: 'rs_narrative',
    code: 'NAR',
    name: 'Narrative & Impact Report',
    category: 'Narrative',
    defaultCadence: 'narrative',
    description: 'Human-centred storytelling format tailored for donors, regulators, partners, and public accountability.',
    postures: ['ngo', 'government', 'education', 'healthcare', 'all'],
    approvalRequired: true,
    retentionYears: 10,
    dataSources: ['documents', 'tasks', 'meetings', 'finance'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'context', title: 'Background & Context', kind: 'narrative', required: true, prompt: 'Explain the need, target community/audience, and reporting period.' },
      { key: 'progress', title: 'Activities & Implementation Narrative', kind: 'narrative', required: true, prompt: 'Describe what took place, who was reached, and how delivery progressed.' },
      { key: 'reach', title: 'Output Indicators', kind: 'metrics', dataSource: 'tasks', prompt: 'Quantitative milestones achieved during this reporting window.' },
      { key: 'stories', title: 'Case Stories & Qualitative Feedback', kind: 'narrative', prompt: 'Include verifiable stories, stakeholder quotes, or observed outcomes.' },
      { key: 'lessons', title: 'Lessons Learned & Adaptations', kind: 'bullets', prompt: 'Record what worked well and what should be adjusted.' },
      { key: 'budget_narrative', title: 'Value for Money & Burn Commentary', kind: 'narrative', dataSource: 'finance', prompt: 'Connect financial expenditure directly to narrative results.' },
    ],
  },
  {
    id: 'rs_field',
    code: 'FLD',
    name: 'Field Visit & Inspection Report',
    category: 'Field',
    defaultCadence: 'adhoc',
    description: 'On-site monitoring, facility inspection, or mission debrief with observations, compliance checks, and follow-ups.',
    postures: ['government', 'ngo', 'healthcare', 'manufacturing', 'all'],
    approvalRequired: false,
    retentionYears: 7,
    dataSources: ['tasks', 'assets'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'mission', title: 'Mission Details & Objectives', kind: 'narrative', required: true, prompt: 'Site visited, dates, team members, and purpose of inspection.' },
      { key: 'findings', title: 'Site Observations & Findings', kind: 'bullets', required: true, prompt: 'Objective observations verified on site.' },
      { key: 'compliance', title: 'Compliance Checklist', kind: 'checklist', prompt: 'Safety, documentation, staffing, and equipment checks.' },
      { key: 'recommendations', title: 'Corrective Actions', kind: 'table', columns: ['Finding', 'Recommendation', 'Responsible', 'Deadline'], prompt: 'Specific remediation steps.' },
    ],
  },
  {
    id: 'rs_audit',
    code: 'AUD',
    name: 'Audit & Compliance Report',
    category: 'Compliance',
    defaultCadence: 'quarterly',
    description: 'Internal control review, exception register, policy adherence, and management response tracker.',
    postures: ['government', 'private', 'healthcare', 'ngo', 'all'],
    approvalRequired: true,
    retentionYears: 15,
    dataSources: ['finance', 'approvals', 'documents', 'correspondence'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'scope', title: 'Audit Scope & Methodology', kind: 'narrative', required: true, prompt: 'Specify records sampled, policies tested, and exclusions.' },
      { key: 'stats', title: 'Control Sampling Metrics', kind: 'metrics', dataSource: 'approvals', prompt: 'Counts from approvals, correspondence, and financial ledger.' },
      { key: 'exceptions', title: 'Exceptions & Control Gaps', kind: 'table', columns: ['Reference', 'Risk Rating', 'Finding', 'Management Response'], prompt: 'Document every variance clearly.' },
      { key: 'opinion', title: 'Conclusion & Assurance Opinion', kind: 'narrative', prompt: 'State overall compliance posture and follow-up date.' },
    ],
  },
  {
    id: 'rs_procurement',
    code: 'PRO',
    name: 'Procurement & Evaluation Report',
    category: 'Financial',
    defaultCadence: 'adhoc',
    description: 'Bid opening, vendor scoring matrix, value-for-money justification, and award recommendation.',
    postures: ['government', 'private', 'ngo', 'manufacturing', 'all'],
    approvalRequired: true,
    retentionYears: 10,
    dataSources: ['finance', 'documents'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'solicitation', title: 'Solicitation Background', kind: 'narrative', required: true, prompt: 'Tender reference, budget ceiling, and deadline details.' },
      { key: 'bids', title: 'Vendor Comparison Matrix', kind: 'table', columns: ['Vendor', 'Quoted Amount', 'Technical Score', 'Compliance'], prompt: 'List all responsive and non-responsive bids.' },
      { key: 'award', title: 'Award Recommendation', kind: 'decisions', required: true, prompt: 'Name recommended bidder with clear justification.' },
      { key: 'signoff', title: 'Evaluation Committee Sign-off', kind: 'signatures', prompt: 'Signatures of committee members and observer.' },
    ],
  },
  {
    id: 'rs_handover',
    code: 'HND',
    name: 'Staff Handover & Exit Report',
    category: 'Operational',
    defaultCadence: 'adhoc',
    description: 'Formal continuity brief transferring open matters, files, assets, keys, and stakeholder contacts to a successor.',
    postures: ['all'],
    approvalRequired: true,
    retentionYears: 10,
    dataSources: ['tasks', 'matters', 'documents', 'assets'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    sections: [
      { key: 'summary', title: 'Role & Portfolio Summary', kind: 'narrative', required: true, prompt: 'Outline core responsibilities, standing committees, and current status.' },
      { key: 'open_items', title: 'Pending Files & Open Tasks', kind: 'table', columns: ['File / Task', 'Status', 'Urgency', 'Next Step'], dataSource: 'tasks', prompt: 'Items requiring immediate successor attention.' },
      { key: 'assets_returned', title: 'Assets & Access Clearance Checklist', kind: 'checklist', prompt: 'Confirm return of devices, keys, access tokens, and chat/Connect offboarding.' },
      { key: 'signoff', title: 'Outgoing, Successor & Supervisor Sign-off', kind: 'signatures', prompt: 'Verified transfer of custody.' },
    ],
  },
  {
    id: 'rs_incident',
    code: 'INC',
    name: 'Incident, Safety & Risk Brief',
    category: 'Compliance',
    defaultCadence: 'adhoc',
    description: 'Structured root-cause record for operational, security, clinical, or workplace incidents with containment actions.',
    postures: ['healthcare', 'manufacturing', 'government', 'private', 'all'],
    approvalRequired: true,
    retentionYears: 15,
    dataSources: ['matters', 'tasks'],
    isSystem: true,
    enabled: true,
    createdAt: '2026-12-01T00:00:00Z',
    sections: [
      { key: 'details', title: 'Incident Chronology', kind: 'narrative', required: true, prompt: 'What happened, date/time, location, and people/systems impacted.' },
      { key: 'containment', title: 'Immediate Containment Taken', kind: 'bullets', required: true, prompt: 'List actions completed to stabilise safety or data security.' },
      { key: 'root_cause', title: 'Root Cause & Contributing Factors', kind: 'narrative', prompt: 'Evidence-backed analysis without blame.' },
      { key: 'preventive', title: 'Preventive Action Plan', kind: 'table', columns: ['Action', 'Owner', 'Due Date', 'Verification'], prompt: 'Steps to prevent recurrence.' },
    ],
  },
];

export function loadReportSchemas(): ReportSchema[] {
  try {
    const raw = localStorage.getItem(SCHEMAS_KEY);
    const custom = raw ? (JSON.parse(raw) as ReportSchema[]) : [];
    const mergedMap = new Map<string, ReportSchema>();
    BUILTIN_REPORT_SCHEMAS.forEach((s) => mergedMap.set(s.id, s));
    custom.forEach((s) => mergedMap.set(s.id, s));
    return Array.from(mergedMap.values());
  } catch {
    return BUILTIN_REPORT_SCHEMAS;
  }
}

export function saveReportSchema(schema: ReportSchema): ReportSchema[] {
  const current = loadReportSchemas();
  const next = current.some((s) => s.id === schema.id)
    ? current.map((s) => (s.id === schema.id ? schema : s))
    : [schema, ...current];
  try {
    // Store custom schemas plus any modified system schema flags
    const overrides = next.filter((s) => {
      const base = BUILTIN_REPORT_SCHEMAS.find((b) => b.id === s.id);
      if (!base) return true;
      return JSON.stringify(base) !== JSON.stringify(s);
    });
    localStorage.setItem(SCHEMAS_KEY, JSON.stringify(overrides));
    emit();
  } catch { /* ignore */ }
  return next;
}

export function deleteCustomReportSchema(id: string): ReportSchema[] {
  const next = loadReportSchemas().filter((s) => s.id !== id || s.isSystem);
  try {
    const overrides = next.filter((s) => {
      const base = BUILTIN_REPORT_SCHEMAS.find((b) => b.id === s.id);
      if (!base) return true;
      return JSON.stringify(base) !== JSON.stringify(s);
    });
    localStorage.setItem(SCHEMAS_KEY, JSON.stringify(overrides));
    emit();
  } catch { /* ignore */ }
  return next;
}

export function loadCompiledReports(orgId?: string): CompiledReportRecord[] {
  try {
    const raw = localStorage.getItem(COMPILED_KEY);
    const list = raw ? (JSON.parse(raw) as CompiledReportRecord[]) : [];
    return orgId ? list.filter((r) => r.orgId === orgId) : list;
  } catch {
    return [];
  }
}

export function saveCompiledReport(record: CompiledReportRecord): CompiledReportRecord[] {
  let list: CompiledReportRecord[] = [];
  try {
    const raw = localStorage.getItem(COMPILED_KEY);
    list = raw ? (JSON.parse(raw) as CompiledReportRecord[]) : [];
  } catch { list = []; }
  const next = list.some((r) => r.id === record.id)
    ? list.map((r) => (r.id === record.id ? record : r))
    : [record, ...list];
  try {
    localStorage.setItem(COMPILED_KEY, JSON.stringify(next));
    emit();
  } catch { /* ignore */ }
  return next;
}

export function deleteCompiledReport(id: string): void {
  try {
    const raw = localStorage.getItem(COMPILED_KEY);
    const list = raw ? (JSON.parse(raw) as CompiledReportRecord[]) : [];
    localStorage.setItem(COMPILED_KEY, JSON.stringify(list.filter((r) => r.id !== id)));
    emit();
  } catch { /* ignore */ }
}

export function suggestedDateRange(cadence: ReportCadence): { from: string; to: string; label: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (cadence === 'weekly') {
    const start = new Date(now.getTime() - 6 * 86400000);
    return { from: iso(start), to: iso(now), label: `Week ending ${iso(now)}` };
  }
  if (cadence === 'monthly') {
    return { from: iso(new Date(y, m, 1)), to: iso(now), label: now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) };
  }
  if (cadence === 'quarterly') {
    const q = Math.floor(m / 3);
    return { from: iso(new Date(y, q * 3, 1)), to: iso(now), label: `Q${q + 1} ${y}` };
  }
  if (cadence === 'semi-annual') {
    const h = m < 6 ? 0 : 1;
    return { from: iso(new Date(y, h * 6, 1)), to: iso(now), label: `H${h + 1} ${y}` };
  }
  if (cadence === 'annual') {
    return { from: iso(new Date(y, 0, 1)), to: iso(now), label: `FY ${y}` };
  }
  if (cadence === 'meeting') {
    return { from: iso(now), to: iso(now), label: `Sitting · ${iso(now)}` };
  }
  return { from: iso(new Date(y, m - 1, 1)), to: iso(now), label: `${iso(new Date(y, m - 1, 1))} to ${iso(now)}` };
}

function inRange(isoDate: string | undefined, from: string, to: string): boolean {
  if (!isoDate) return false;
  const day = isoDate.slice(0, 10);
  return day >= from && day <= to;
}

/* Compiles a report from REAL records in the active workspace DB */
export function compileReportFromSchema(params: {
  db: DB;
  orgId: string;
  schema: ReportSchema;
  title: string;
  cadence: ReportCadence;
  periodLabel: string;
  from: string;
  to: string;
  departmentId?: string;
  authorId: string;
  authorName: string;
  fmtMoney: (n: number) => string;
}): CompiledReportRecord {
  const { db, orgId, schema, title, cadence, periodLabel, from, to, departmentId, authorId, authorName, fmtMoney } = params;
  const deptMatch = (id?: string) => !departmentId || id === departmentId;

  const corr = db.correspondence.filter((c) => c.orgId === orgId && !c.archived && deptMatch(c.departmentId) && inRange(c.dateReceived, from, to));
  const corrIn = corr.filter((c) => c.direction === 'incoming').length;
  const corrOut = corr.filter((c) => c.direction === 'outgoing').length;
  const docs = db.documents.filter((d) => d.orgId === orgId && !d.archived && deptMatch(d.departmentId) && inRange(d.updatedAt, from, to));
  const tasks = db.tasks.filter((t) => t.orgId === orgId && !t.archived && deptMatch(t.departmentId) && (inRange(t.createdAt, from, to) || inRange(t.completedAt, from, to) || inRange(t.dueDate, from, to)));
  const tasksDone = tasks.filter((t) => t.status === 'Completed').length;
  const tasksOpen = tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status)).length;
  const meetings = db.meetings.filter((m) => m.orgId === orgId && !m.archived && inRange(m.date, from, to));
  const fin = db.finance.filter((f) => f.orgId === orgId && deptMatch(f.departmentId) && !['Rejected', 'Cancelled', 'Draft'].includes(f.status) && inRange(f.date, from, to));
  const income = fin.filter((f) => f.kind === 'income').reduce((s, f) => s + f.amount, 0);
  const spend = fin.filter((f) => f.kind === 'expenditure').reduce((s, f) => s + f.amount, 0);
  const approvals = db.approvals.filter((a) => a.orgId === orgId && inRange(a.createdAt, from, to));
  const matters = db.matters.filter((m) => m.orgId === orgId && !m.archived && deptMatch(m.departmentId));
  const assets = db.assets.filter((a) => a.orgId === orgId);

  const allMetrics: CompiledMetric[] = [
    { label: 'Correspondence logged', value: corr.length, note: `${corrIn} in · ${corrOut} out` },
    { label: 'Documents updated', value: docs.length },
    { label: 'Tasks completed', value: tasksDone, note: `${tasksOpen} open` },
    { label: 'Meetings held / scheduled', value: meetings.length },
    { label: 'Income recognised', value: fmtMoney(income) },
    { label: 'Expenditure committed', value: fmtMoney(spend) },
    { label: 'Net position', value: fmtMoney(income - spend) },
    { label: 'Approvals initiated', value: approvals.length },
  ];

  const userName = (id?: string) => db.users.find((u) => u.id === id)?.name ?? 'Unassigned';

  const sections: CompiledSection[] = schema.sections.map((sec) => {
    if (sec.kind === 'metrics') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `Auto-compiled from ${periodLabel} (${from} to ${to}).`,
        metrics: allMetrics,
      };
    }
    if (sec.kind === 'attendees' && sec.dataSource === 'meetings') {
      const m = meetings[0];
      const names = m ? m.participantIds.map((pid) => `- ${userName(pid)}`).join('\n') : '';
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: names || sec.prompt,
      };
    }
    if (sec.kind === 'table' && sec.dataSource === 'tasks') {
      const rows = tasks.slice(0, 8).map((t) => [t.title, userName(t.assigneeId), t.dueDate?.slice(0, 10) ?? '—', t.status]);
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: '',
        columns: sec.columns ?? ['Item', 'Owner', 'Due', 'Status'],
        rows: rows.length ? rows : [['Add action item', 'Assign officer', 'YYYY-MM-DD', 'Open']],
      };
    }
    if (sec.kind === 'table' && sec.dataSource === 'matters') {
      const rows = matters.slice(0, 6).map((m) => [m.title, String(m.security), userName(m.ownerId), String(m.status)]);
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: '',
        columns: sec.columns ?? ['Matter', 'Severity', 'Owner', 'Status'],
        rows: rows.length ? rows : [['No active matters in scope', '—', '—', '—']],
      };
    }
    if (sec.kind === 'table') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: '',
        columns: sec.columns ?? ['Item', 'Details', 'Owner', 'Status'],
        rows: [new Array((sec.columns ?? ['Item', 'Details', 'Owner', 'Status']).length).fill('')],
      };
    }
    if (sec.kind === 'narrative' && sec.dataSource === 'finance') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `During ${periodLabel} (${from} to ${to}), ${fin.length} posted financial entry/entries were recorded. Recognised income totalled ${fmtMoney(income)} against committed expenditure of ${fmtMoney(spend)}, leaving a net balance of ${fmtMoney(income - spend)}.\n\nAdd commentary on variances, funding commitments, or upcoming disbursements here.`,
      };
    }
    if (sec.kind === 'narrative' && sec.key === 'summary' || sec.key === 'overview' || sec.key === 'foreword') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `Period: ${periodLabel} (${from} to ${to}). The register logged ${corr.length} correspondence item(s), updated ${docs.length} document(s), completed ${tasksDone} task(s) (${tasksOpen} still open), and held ${meetings.length} meeting(s). ${assets.length} institutional asset(s) are tracked on the register.\n\nExpand this summary with strategic highlights and key recommendations.`,
      };
    }
    if (sec.kind === 'checklist') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `[ ] Confirm all register records are filed\n[ ] Verify pending approvals and escalations\n[ ] ${sec.prompt}`,
      };
    }
    if (sec.kind === 'decisions') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `1. Decision / Resolution: ${sec.prompt}`,
      };
    }
    if (sec.kind === 'signatures') {
      return {
        key: sec.key,
        title: sec.title,
        kind: sec.kind,
        text: `Prepared by: ${authorName}   Date: ${new Date().toISOString().slice(0, 10)}\nReviewed / Approved by: ______________________   Date: ____________`,
      };
    }
    return {
      key: sec.key,
      title: sec.title,
      kind: sec.kind,
      text: '',
    };
  });

  const existingCount = loadCompiledReports(orgId).length + 1;
  return {
    id: `crep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orgId,
    ref: `RPT/${schema.code}/${new Date().getFullYear()}/${String(existingCount).padStart(3, '0')}`,
    schemaId: schema.id,
    schemaName: schema.name,
    category: schema.category,
    title: title.trim() || `${schema.name} — ${periodLabel}`,
    cadence,
    periodLabel,
    periodFrom: from,
    periodTo: to,
    departmentId,
    status: 'Draft',
    sections,
    authorId,
    authorName,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function compiledReportToMarkdown(r: CompiledReportRecord, orgName?: string): string {
  const lines: string[] = [
    `# ${r.title}`,
    `${orgName ? `${orgName} · ` : ''}${r.ref} · ${r.schemaName} · ${r.periodLabel} (${r.periodFrom} to ${r.periodTo})`,
    `Status: ${r.status} · Prepared by: ${r.authorName}`,
    '',
  ];
  r.sections.forEach((s) => {
    lines.push(`## ${s.title}`);
    if (s.metrics?.length) {
      s.metrics.forEach((m) => lines.push(`- **${m.label}**: ${m.value}${m.note ? ` (${m.note})` : ''}`));
      lines.push('');
    }
    if (s.rows?.length && s.columns?.length) {
      lines.push(`| ${s.columns.join(' | ')} |`);
      lines.push(`| ${s.columns.map(() => '---').join(' | ')} |`);
      s.rows.forEach((row) => lines.push(`| ${row.join(' | ')} |`));
      lines.push('');
    }
    if (s.text) {
      lines.push(s.text, '');
    }
  });
  return lines.join('\n');
}
