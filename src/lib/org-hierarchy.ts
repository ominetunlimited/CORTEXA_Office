import type { Role, SecurityLevel } from './types';

/* ==========================================================================
   CORTEXA OFFICE — FLEXIBLE MULTI-TIER POSITIONS, HIERARCHY & DELEGATION
   --------------------------------------------------------------------------
   Real offices have multiple executives, directors, deputies, assistants,
   managers, officers, specialists, and support staff across distinct grade
   levels, reporting lines, approval limits, clearances, and acting cover.
   Preserves the 8 base `Role` values for Supabase RLS compatibility while
   allowing unlimited custom titles, grades, and hierarchy depth.
   ========================================================================== */

export const ORG_HIERARCHY_EVENT = 'cortexa:org-hierarchy-changed';

export type PositionFamily =
  | 'Governance & Board'
  | 'Executive Leadership'
  | 'Directorate & Management'
  | 'Secretariat & Support'
  | 'Professional & Specialist'
  | 'Operations & Frontline';

export const POSITION_FAMILIES: PositionFamily[] = [
  'Governance & Board',
  'Executive Leadership',
  'Directorate & Management',
  'Secretariat & Support',
  'Professional & Specialist',
  'Operations & Frontline',
];

export type AuthorityTier = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const AUTHORITY_TIER_META: Record<AuthorityTier, { label: string; short: string; description: string }> = {
  1: { label: 'Tier 1 · Apex / Principal', short: 'T1 Apex', description: 'Final institutional authority (CEO, Minister, Governor, Perm. Sec., VC, CMD, Board Chair).' },
  2: { label: 'Tier 2 · Senior Executive', short: 'T2 Senior Exec', description: 'C-Suite, Executive Director, Deputy Governor, Director-General, DVC, Chief of Staff.' },
  3: { label: 'Tier 3 · Director / Divisional Head', short: 'T3 Director', description: 'Full Director, VP, Dean, Head of Division overseeing whole directorates or budgets.' },
  4: { label: 'Tier 4 · Deputy / Assistant Director', short: 'T4 Deputy Dir', description: 'Deputy Director, Assistant Director, GM, AGM, Head of Department, Controller.' },
  5: { label: 'Tier 5 · Manager / Principal Officer', short: 'T5 Manager', description: 'Senior Manager, Principal Officer, Unit Head, Branch Manager, Team Lead.' },
  6: { label: 'Tier 6 · Officer / Specialist', short: 'T6 Officer', description: 'Senior Officer, Officer I/II, Secretary, Analyst, Legal Counsel, Accountant, Auditor.' },
  7: { label: 'Tier 7 · Support / Frontline / Trainee', short: 'T7 Support', description: 'Clerk, Receptionist, Storekeeper, Technician, Driver, Security, Intern, Volunteer.' },
};

export interface OrgPosition {
  id: string;
  code: string;
  title: string;
  family: PositionFamily;
  tier: AuthorityTier;
  gradeLabel: string; // e.g. GL 17, GL 14, Band E1, VP, L4
  baseRole: Role;
  department: string;
  reportsToId?: string;
  approvalLimit: number | null; // null = unlimited; 0 = no monetary approval authority
  clearance: SecurityLevel;
  canMinute: boolean;
  canSignOfficialDocs: boolean;
  canDelegateActing: boolean;
  isExecutiveOffice: boolean;
  seatCapacity: number; // allows multiple people to hold the same position (e.g. 4 Deputy Directors)
  assignedUserIds: string[];
  holderNames: string[]; // optional display names when staff accounts are not yet linked
  executiveAssistantName?: string;
  notes?: string;
}

export interface ActingDelegation {
  id: string;
  positionId: string;
  positionTitle: string;
  principalName: string;
  actingPersonName: string;
  reason: string;
  scope: 'Full Authority' | 'Approvals & Minuting' | 'Correspondence Only' | 'Meetings & Briefs';
  startDate: string;
  endDate: string;
  active: boolean;
}

export type HierarchyPresetKey = 'government' | 'corporate' | 'education' | 'healthcare' | 'ngo';

export interface OrgHierarchyState {
  presetUsed: HierarchyPresetKey | 'custom';
  currency: string;
  positions: OrgPosition[];
  delegations: ActingDelegation[];
  updatedAt: string;
}

function keyFor(orgId?: string) {
  return `cortexa.org-hierarchy.v1.${orgId || 'org_demo'}`;
}

function emit() {
  try { window.dispatchEvent(new CustomEvent(ORG_HIERARCHY_EVENT)); } catch { /* ignore */ }
}

function isoDate(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

export const HIERARCHY_PRESETS: Record<HierarchyPresetKey, { label: string; description: string; positions: () => OrgPosition[] }> = {
  government: {
    label: 'Government / Ministry',
    description: 'Minister → Perm. Sec. → Directors → Deputy & Assistant Directors → Principal/Senior Officers → Support (GL 17–04).',
    positions: () => [
      { id: 'pos_gov_1', code: 'EXEC-MIN', title: 'Hon. Minister / Executive Chair', family: 'Executive Leadership', tier: 1, gradeLabel: 'Cabinet / Apex', baseRole: 'Executive', department: 'Office of the Minister', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Principal Office Holder'], executiveAssistantName: 'Chief of Staff / Principal Secretary' },
      { id: 'pos_gov_2', code: 'EXEC-PS', title: 'Permanent Secretary / Chief Accounting Officer', family: 'Executive Leadership', tier: 2, gradeLabel: 'GL 17+', baseRole: 'Executive', department: 'Office of the Perm. Sec.', reportsToId: 'pos_gov_1', approvalLimit: 50000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Accounting Officer'], executiveAssistantName: 'Confidential Secretary I' },
      { id: 'pos_gov_3', code: 'DIR-ADM', title: 'Director of Administration & HR', family: 'Directorate & Management', tier: 3, gradeLabel: 'GL 17', baseRole: 'Executive', department: 'Administration & HR', reportsToId: 'pos_gov_2', approvalLimit: 10000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Director (Admin)'] },
      { id: 'pos_gov_4', code: 'DIR-FIN', title: 'Director of Finance & Accounts', family: 'Directorate & Management', tier: 3, gradeLabel: 'GL 17', baseRole: 'Executive', department: 'Finance & Accounts', reportsToId: 'pos_gov_2', approvalLimit: 15000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Director (Finance)'] },
      { id: 'pos_gov_5', code: 'DIR-OPS', title: 'Director of Operations & Planning', family: 'Directorate & Management', tier: 3, gradeLabel: 'GL 17', baseRole: 'Executive', department: 'Operations & Planning', reportsToId: 'pos_gov_2', approvalLimit: 10000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Director (Operations)'] },
      { id: 'pos_gov_6', code: 'DIR-LGL', title: 'Director of Legal Services', family: 'Directorate & Management', tier: 3, gradeLabel: 'GL 17', baseRole: 'Executive', department: 'Legal & Compliance', reportsToId: 'pos_gov_2', approvalLimit: 5000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: ['Director (Legal)'] },
      { id: 'pos_gov_7', code: 'DD-ADM', title: 'Deputy Director (Administration)', family: 'Directorate & Management', tier: 4, gradeLabel: 'GL 16', baseRole: 'Department Head', department: 'Administration & HR', reportsToId: 'pos_gov_3', approvalLimit: 2500000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 3, assignedUserIds: [], holderNames: [] },
      { id: 'pos_gov_8', code: 'AD-REG', title: 'Assistant Director (Central Registry)', family: 'Directorate & Management', tier: 4, gradeLabel: 'GL 15', baseRole: 'Department Head', department: 'Registry & Records', reportsToId: 'pos_gov_7', approvalLimit: 1000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 4, assignedUserIds: [], holderNames: [] },
      { id: 'pos_gov_9', code: 'SEC-COS', title: 'Principal Executive Secretary / PA', family: 'Secretariat & Support', tier: 5, gradeLabel: 'GL 14', baseRole: 'Secretary', department: 'Executive Secretariat', reportsToId: 'pos_gov_2', approvalLimit: 0, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 4, assignedUserIds: [], holderNames: [] },
      { id: 'pos_gov_10', code: 'OFF-PO', title: 'Principal / Senior Administrative Officer', family: 'Professional & Specialist', tier: 5, gradeLabel: 'GL 12–13', baseRole: 'Staff', department: 'General Administration', reportsToId: 'pos_gov_8', approvalLimit: 250000, clearance: 'Internal', canMinute: true, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 12, assignedUserIds: [], holderNames: [] },
      { id: 'pos_gov_11', code: 'OFF-REC', title: 'Records & Registry Officer I / II', family: 'Professional & Specialist', tier: 6, gradeLabel: 'GL 08–10', baseRole: 'Records Officer', department: 'Registry & Records', reportsToId: 'pos_gov_8', approvalLimit: 0, clearance: 'Confidential', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 10, assignedUserIds: [], holderNames: [] },
      { id: 'pos_gov_12', code: 'SUP-CLK', title: 'Clerical, Reception, Driver & Support Staff', family: 'Operations & Frontline', tier: 7, gradeLabel: 'GL 04–07', baseRole: 'Staff', department: 'Support Services', reportsToId: 'pos_gov_10', approvalLimit: 0, clearance: 'Internal', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 25, assignedUserIds: [], holderNames: [] },
    ],
  },
  corporate: {
    label: 'Corporate / Private',
    description: 'Board → CEO/MD → C-Suite (COO/CFO/CTO) → VPs / Directors → GMs → Managers → Specialists → Support (Band E1–B1).',
    positions: () => [
      { id: 'pos_corp_1', code: 'BRD-CHR', title: 'Board Chair & Non-Executive Directors', family: 'Governance & Board', tier: 1, gradeLabel: 'Board', baseRole: 'Executive', department: 'Board of Directors', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: false, isExecutiveOffice: true, seatCapacity: 7, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_2', code: 'EXEC-CEO', title: 'Chief Executive Officer / Managing Director', family: 'Executive Leadership', tier: 1, gradeLabel: 'Band E1', baseRole: 'Executive', department: 'Executive Office', reportsToId: 'pos_corp_1', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [], executiveAssistantName: 'Executive Assistant to CEO' },
      { id: 'pos_corp_3', code: 'EXEC-COO', title: 'Chief Operating Officer (COO)', family: 'Executive Leadership', tier: 2, gradeLabel: 'Band E2', baseRole: 'Executive', department: 'Operations', reportsToId: 'pos_corp_2', approvalLimit: 25000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_4', code: 'EXEC-CFO', title: 'Chief Financial Officer (CFO)', family: 'Executive Leadership', tier: 2, gradeLabel: 'Band E2', baseRole: 'Executive', department: 'Finance', reportsToId: 'pos_corp_2', approvalLimit: 30000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_5', code: 'DIR-VP', title: 'Vice Presidents & Divisional Directors', family: 'Directorate & Management', tier: 3, gradeLabel: 'Band D1', baseRole: 'Executive', department: 'Business Divisions', reportsToId: 'pos_corp_3', approvalLimit: 10000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 6, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_6', code: 'MGR-GM', title: 'General Managers / Assistant Directors', family: 'Directorate & Management', tier: 4, gradeLabel: 'Band M2', baseRole: 'Department Head', department: 'Departments', reportsToId: 'pos_corp_5', approvalLimit: 3000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 8, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_7', code: 'MGR-LD', title: 'Department Managers & Team Leads', family: 'Directorate & Management', tier: 5, gradeLabel: 'Band M1', baseRole: 'Department Head', department: 'Units', reportsToId: 'pos_corp_6', approvalLimit: 750000, clearance: 'Internal', canMinute: true, canSignOfficialDocs: false, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 15, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_8', code: 'SEC-EA', title: 'Executive Assistants & Secretariat', family: 'Secretariat & Support', tier: 6, gradeLabel: 'Band S2', baseRole: 'Secretary', department: 'Executive Office', reportsToId: 'pos_corp_2', approvalLimit: 0, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 5, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_9', code: 'PRO-SPC', title: 'Analysts, Engineers, Counsel & Officers', family: 'Professional & Specialist', tier: 6, gradeLabel: 'Band P1–P2', baseRole: 'Staff', department: 'Core Teams', reportsToId: 'pos_corp_7', approvalLimit: 0, clearance: 'Internal', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 40, assignedUserIds: [], holderNames: [] },
      { id: 'pos_corp_10', code: 'OPS-SUP', title: 'Front Desk, Logistics, Interns & Trainees', family: 'Operations & Frontline', tier: 7, gradeLabel: 'Band B1', baseRole: 'Staff', department: 'Operations Support', reportsToId: 'pos_corp_7', approvalLimit: 0, clearance: 'Internal', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 20, assignedUserIds: [], holderNames: [] },
    ],
  },
  education: {
    label: 'University / Education',
    description: 'VC → DVCs → Registrar / Bursar / Librarian → Deans → HODs → Faculty → Admin & Support.',
    positions: () => [
      { id: 'pos_edu_1', code: 'EXEC-VC', title: 'Vice-Chancellor / Provost / Rector', family: 'Executive Leadership', tier: 1, gradeLabel: 'Principal', baseRole: 'Executive', department: 'Chancellery', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_2', code: 'EXEC-DVC', title: 'Deputy Vice-Chancellor (Academic / Admin)', family: 'Executive Leadership', tier: 2, gradeLabel: 'DVC', baseRole: 'Executive', department: 'Executive Office', reportsToId: 'pos_edu_1', approvalLimit: 15000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 2, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_3', code: 'DIR-REG', title: 'Registrar (Chief Administrative Officer)', family: 'Directorate & Management', tier: 3, gradeLabel: 'Principal Officer', baseRole: 'Executive', department: 'Registry', reportsToId: 'pos_edu_1', approvalLimit: 5000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_4', code: 'DIR-BUR', title: 'Bursar / Chief Finance Officer', family: 'Directorate & Management', tier: 3, gradeLabel: 'Principal Officer', baseRole: 'Executive', department: 'Bursary', reportsToId: 'pos_edu_1', approvalLimit: 10000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_5', code: 'DIR-DEAN', title: 'Deans of Faculties & Directors of Institutes', family: 'Directorate & Management', tier: 4, gradeLabel: 'Dean / Dir', baseRole: 'Department Head', department: 'Faculties', reportsToId: 'pos_edu_2', approvalLimit: 2000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 10, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_6', code: 'MGR-HOD', title: 'Heads of Department (HODs)', family: 'Directorate & Management', tier: 5, gradeLabel: 'HOD', baseRole: 'Department Head', department: 'Academic Depts', reportsToId: 'pos_edu_5', approvalLimit: 500000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 25, assignedUserIds: [], holderNames: [] },
      { id: 'pos_edu_7', code: 'PRO-FAC', title: 'Lecturers, Researchers & Faculty Officers', family: 'Professional & Specialist', tier: 6, gradeLabel: 'Academic', baseRole: 'Staff', department: 'Faculties', reportsToId: 'pos_edu_6', approvalLimit: 0, clearance: 'Internal', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 100, assignedUserIds: [], holderNames: [] },
    ],
  },
  healthcare: {
    label: 'Hospital / Healthcare',
    description: 'CMD → Clinical/Admin/Nursing Directors → Dept Consultants → Matrons & Officers → Frontline Staff.',
    positions: () => [
      { id: 'pos_med_1', code: 'EXEC-CMD', title: 'Chief Medical Director (CMD)', family: 'Executive Leadership', tier: 1, gradeLabel: 'CMD', baseRole: 'Executive', department: 'Executive Office', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_med_2', code: 'DIR-CLN', title: 'Director of Clinical Services', family: 'Executive Leadership', tier: 2, gradeLabel: 'Director', baseRole: 'Executive', department: 'Clinical Services', reportsToId: 'pos_med_1', approvalLimit: 10000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_med_3', code: 'DIR-NRS', title: 'Director of Nursing Services', family: 'Directorate & Management', tier: 3, gradeLabel: 'Director', baseRole: 'Executive', department: 'Nursing', reportsToId: 'pos_med_2', approvalLimit: 3000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_med_4', code: 'DIR-ADM', title: 'Director of Administration & Pharmacy', family: 'Directorate & Management', tier: 3, gradeLabel: 'Director', baseRole: 'Executive', department: 'Administration', reportsToId: 'pos_med_1', approvalLimit: 5000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 2, assignedUserIds: [], holderNames: [] },
      { id: 'pos_med_5', code: 'DD-HD', title: 'Consultant Heads & Chief Matrons', family: 'Directorate & Management', tier: 4, gradeLabel: 'Consultant', baseRole: 'Department Head', department: 'Wards & Units', reportsToId: 'pos_med_2', approvalLimit: 1000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 12, assignedUserIds: [], holderNames: [] },
      { id: 'pos_med_6', code: 'PRO-MO', title: 'Medical Officers, Pharmacists & Nurses', family: 'Professional & Specialist', tier: 6, gradeLabel: 'Clinical', baseRole: 'Staff', department: 'Clinical Care', reportsToId: 'pos_med_5', approvalLimit: 0, clearance: 'Confidential', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 80, assignedUserIds: [], holderNames: [] },
    ],
  },
  ngo: {
    label: 'NGO / Foundation',
    description: 'Board of Trustees → Executive Director → Deputy ED → Programme/Finance/MEAL Directors → Managers → Field Officers.',
    positions: () => [
      { id: 'pos_ngo_1', code: 'BRD-TRS', title: 'Board of Trustees / Chair', family: 'Governance & Board', tier: 1, gradeLabel: 'Governance', baseRole: 'Executive', department: 'Board', approvalLimit: null, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: false, isExecutiveOffice: true, seatCapacity: 9, assignedUserIds: [], holderNames: [] },
      { id: 'pos_ngo_2', code: 'EXEC-ED', title: 'Executive Director / Country Director', family: 'Executive Leadership', tier: 2, gradeLabel: 'ED', baseRole: 'Executive', department: 'Executive Office', reportsToId: 'pos_ngo_1', approvalLimit: 25000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_ngo_3', code: 'DIR-PRG', title: 'Deputy ED / Programme Directors', family: 'Directorate & Management', tier: 3, gradeLabel: 'Director', baseRole: 'Executive', department: 'Programmes', reportsToId: 'pos_ngo_2', approvalLimit: 8000000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 4, assignedUserIds: [], holderNames: [] },
      { id: 'pos_ngo_4', code: 'DIR-FIN', title: 'Finance, Grants & Compliance Director', family: 'Directorate & Management', tier: 3, gradeLabel: 'Director', baseRole: 'Executive', department: 'Finance & Grants', reportsToId: 'pos_ngo_2', approvalLimit: 10000000, clearance: 'Highly Confidential', canMinute: true, canSignOfficialDocs: true, canDelegateActing: true, isExecutiveOffice: true, seatCapacity: 1, assignedUserIds: [], holderNames: [] },
      { id: 'pos_ngo_5', code: 'MGR-PM', title: 'Programme Managers & MEAL Leads', family: 'Directorate & Management', tier: 5, gradeLabel: 'Manager', baseRole: 'Department Head', department: 'Field Operations', reportsToId: 'pos_ngo_3', approvalLimit: 1500000, clearance: 'Confidential', canMinute: true, canSignOfficialDocs: false, canDelegateActing: true, isExecutiveOffice: false, seatCapacity: 10, assignedUserIds: [], holderNames: [] },
      { id: 'pos_ngo_6', code: 'PRO-FO', title: 'Field Officers, Analysts & Volunteers', family: 'Operations & Frontline', tier: 6, gradeLabel: 'Officer', baseRole: 'Staff', department: 'Field Operations', reportsToId: 'pos_ngo_5', approvalLimit: 0, clearance: 'Internal', canMinute: false, canSignOfficialDocs: false, canDelegateActing: false, isExecutiveOffice: false, seatCapacity: 40, assignedUserIds: [], holderNames: [] },
    ],
  },
};

function defaultState(): OrgHierarchyState {
  const positions = HIERARCHY_PRESETS.government.positions();
  return {
    presetUsed: 'government',
    currency: 'NGN',
    positions,
    delegations: [
      {
        id: 'del_1',
        positionId: 'pos_gov_5',
        positionTitle: 'Director of Operations & Planning',
        principalName: 'Director (Operations)',
        actingPersonName: 'Deputy Director (Planning)',
        reason: 'Official regional duty travel',
        scope: 'Approvals & Minuting',
        startDate: isoDate(0),
        endDate: isoDate(7),
        active: true,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function loadOrgHierarchy(orgId?: string): OrgHierarchyState {
  try {
    const raw = localStorage.getItem(keyFor(orgId));
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<OrgHierarchyState>;
    return {
      presetUsed: parsed.presetUsed ?? 'custom',
      currency: parsed.currency ?? 'NGN',
      positions: Array.isArray(parsed.positions) && parsed.positions.length ? parsed.positions : defaultState().positions,
      delegations: Array.isArray(parsed.delegations) ? parsed.delegations : [],
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return defaultState();
  }
}

export function saveOrgHierarchy(orgId: string | undefined, next: OrgHierarchyState): void {
  try {
    localStorage.setItem(keyFor(orgId), JSON.stringify({ ...next, updatedAt: new Date().toISOString() }));
    emit();
  } catch { /* ignore */ }
}

export function formatApprovalLimit(limit: number | null, currency = 'NGN'): string {
  if (limit === null) return 'Unlimited';
  if (limit <= 0) return 'No monetary limit';
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(limit);
  } catch {
    return `${currency} ${limit.toLocaleString()}`;
  }
}
