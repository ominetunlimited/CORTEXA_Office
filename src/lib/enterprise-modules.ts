/* ==========================================================================
   CORTEXA OFFICE — ENTERPRISE MODULES STORE
   --------------------------------------------------------------------------
   Local-first persistent state (with additive Supabase SQL migration target
   in supabase/migrations/20270117160000_enterprise_modules_additive.sql) for:
     1. Contracts Lifecycle & Obligations Register
     2. Project Management (Projects, Milestones, Risks)
     3. Procurement & Vendor Management (Requisitions, Vendors, Purchase Orders, GRNs)
     4. Human Resources Administration (Staff Profiles, Leave, Recruitment, Appraisals, Training)
     5. External Collaboration Workspaces (local preview sync alongside live Connect backend)
   ========================================================================== */

export const ENTERPRISE_EVENT = 'cortexa:enterprise-change';
const KEY = 'cortexa.enterprise.v1';

/* ── 1. Contracts ────────────────────────────────────────────────────── */
export type ContractStatus = 'Draft' | 'In Review' | 'Active' | 'Expiring Soon' | 'Renewed' | 'Expired' | 'Terminated';
export type ContractKind = 'Service Agreement' | 'Supply Contract' | 'Consultancy' | 'Lease / Tenancy' | 'MOU / Partnership' | 'NDA' | 'Grant Agreement' | 'Maintenance / SLA' | 'Employment' | 'Other';

export interface ContractObligation {
  id: string;
  title: string;
  dueDate: string;
  owner: string;
  done: boolean;
}

export interface ContractRecord {
  id: string;
  orgId: string;
  ref: string;
  title: string;
  kind: ContractKind;
  counterparty: string;
  counterpartyContact?: string;
  departmentName: string;
  ownerName: string;
  currency: string;
  value: number;
  startDate: string;
  endDate: string;
  autoRenew: boolean;
  noticeDays: number;
  status: ContractStatus;
  summary: string;
  linkedDocIds: string[];
  obligations: ContractObligation[];
  createdAt: string;
  updatedAt: string;
}

/* ── 2. Project Management ───────────────────────────────────────────── */
export type ProjectHealth = 'On Track' | 'At Risk' | 'Delayed' | 'Completed' | 'On Hold';

export interface ProjectMilestone {
  id: string;
  title: string;
  dueDate: string;
  owner: string;
  status: 'Planned' | 'In Progress' | 'Completed' | 'Blocked';
}

export interface ProjectRisk {
  id: string;
  title: string;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  mitigation: string;
  status: 'Open' | 'Mitigated' | 'Closed';
}

export interface ProjectRecord {
  id: string;
  orgId: string;
  code: string;
  title: string;
  departmentName: string;
  managerName: string;
  sponsorName?: string;
  startDate: string;
  endDate: string;
  currency: string;
  budget: number;
  spent: number;
  progress: number;
  health: ProjectHealth;
  objective: string;
  team: string[];
  linkedDocIds: string[];
  milestones: ProjectMilestone[];
  risks: ProjectRisk[];
  createdAt: string;
  updatedAt: string;
}

/* ── 3. Procurement ──────────────────────────────────────────────────── */
export type RequisitionStatus = 'Draft' | 'Submitted' | 'Approved' | 'RFQ Issued' | 'Ordered' | 'Received' | 'Rejected';
export type VendorStatus = 'Approved' | 'Under Review' | 'Preferred' | 'Suspended';

export interface VendorRecord {
  id: string;
  orgId: string;
  name: string;
  category: string;
  contactName: string;
  email: string;
  phone?: string;
  taxId?: string;
  rating: number;
  status: VendorStatus;
  createdAt: string;
}

export interface ProcurementQuote {
  id: string;
  vendorId: string;
  vendorName: string;
  amount: number;
  deliveryDays: number;
  selected: boolean;
  note?: string;
}

export interface ProcurementRequest {
  id: string;
  orgId: string;
  ref: string;
  title: string;
  departmentName: string;
  requestedBy: string;
  currency: string;
  estimatedAmount: number;
  neededBy: string;
  justification: string;
  status: RequisitionStatus;
  poNumber?: string;
  grnNumber?: string;
  selectedVendorName?: string;
  quotes: ProcurementQuote[];
  linkedDocIds: string[];
  createdAt: string;
  updatedAt: string;
}

/* ── 4. Human Resources Administration ───────────────────────────────── */
export type LeaveType = 'Annual' | 'Sick' | 'Maternity / Paternity' | 'Study' | 'Compassionate' | 'Unpaid';
export type LeaveStatus = 'Pending' | 'Approved' | 'Declined' | 'Cancelled';

export interface HrEmployeeProfile {
  id: string;
  orgId: string;
  staffNo: string;
  fullName: string;
  jobTitle: string;
  departmentName: string;
  employmentType: 'Full-time' | 'Part-time' | 'Contract' | 'Intern' | 'Consultant';
  grade: string;
  hireDate: string;
  email: string;
  phone?: string;
  annualLeaveBalance: number;
  status: 'Active' | 'On Leave' | 'Probation' | 'Notice' | 'Exited';
}

export interface HrLeaveRequest {
  id: string;
  orgId: string;
  employeeName: string;
  departmentName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reliefOfficer?: string;
  reason: string;
  status: LeaveStatus;
  decidedBy?: string;
  createdAt: string;
}

export interface HrJobOpening {
  id: string;
  orgId: string;
  code: string;
  title: string;
  departmentName: string;
  employmentType: string;
  openings: number;
  closingDate: string;
  applicantsCount: number;
  stage: 'Draft' | 'Open' | 'Shortlisting' | 'Interviewing' | 'Offer' | 'Filled' | 'Closed';
  createdAt: string;
}

export interface HrAppraisalRecord {
  id: string;
  orgId: string;
  employeeName: string;
  departmentName: string;
  period: string;
  reviewerName: string;
  score: number; // 1..5
  summary: string;
  status: 'Self-review' | 'Manager review' | 'Completed';
  createdAt: string;
}

export interface HrTrainingRecord {
  id: string;
  orgId: string;
  title: string;
  provider: string;
  employeeName: string;
  date: string;
  hours: number;
  certificateRef?: string;
  status: 'Planned' | 'In Progress' | 'Completed';
  createdAt: string;
}

/* ── 5. Local External Collaboration Workspaces (Preview / Demo) ─────── */
export interface LocalConnectWorkspace {
  id: string;
  orgId: string;
  title: string;
  partnerName: string;
  partnerEmail: string;
  role: 'Lead' | 'Reviewer' | 'Observer';
  purpose: string;
  status: 'Open' | 'Completed' | 'Archived';
  expiresAt?: string;
  sharedDocIds: string[];
  comments: { id: string; author: string; text: string; at: string; kind: 'comment' | 'minute' | 'decision' }[];
  actions: { id: string; title: string; owner: string; dueDate?: string; done: boolean }[];
  createdAt: string;
  updatedAt: string;
}

export interface EnterpriseState {
  contracts: ContractRecord[];
  projects: ProjectRecord[];
  vendors: VendorRecord[];
  procurements: ProcurementRequest[];
  employees: HrEmployeeProfile[];
  leaveRequests: HrLeaveRequest[];
  jobOpenings: HrJobOpening[];
  appraisals: HrAppraisalRecord[];
  trainings: HrTrainingRecord[];
  connectWorkspaces: LocalConnectWorkspace[];
}

export const eid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

function emptyState(): EnterpriseState {
  return {
    contracts: [],
    projects: [],
    vendors: [],
    procurements: [],
    employees: [],
    leaveRequests: [],
    jobOpenings: [],
    appraisals: [],
    trainings: [],
    connectWorkspaces: [],
  };
}

function seedForDemo(orgId: string): EnterpriseState {
  const now = new Date().toISOString();
  return {
    contracts: [
      {
        id: 'ctr_seed_1', orgId, ref: 'CTR/2026/001', title: 'Managed Connectivity & Fibre SLA',
        kind: 'Maintenance / SLA', counterparty: 'MainOne / Equinix West Africa', counterpartyContact: 'enterprise@example.org',
        departmentName: 'IT & Infrastructure', ownerName: 'Administration', currency: 'NGN', value: 4800000,
        startDate: addDaysIso(-120), endDate: addDaysIso(28), autoRenew: true, noticeDays: 30,
        status: 'Expiring Soon', summary: 'Primary dual-path office internet connectivity with 99.8% uptime guarantee and 4-hour fault response.',
        linkedDocIds: [],
        obligations: [
          { id: 'ob_1', title: 'Quarterly uptime compliance review', dueDate: addDaysIso(10), owner: 'IT Lead', done: false },
          { id: 'ob_2', title: 'Issue renewal decision notice', dueDate: addDaysIso(14), owner: 'Registry / Admin', done: false },
        ],
        createdAt: now, updatedAt: now,
      },
      {
        id: 'ctr_seed_2', orgId, ref: 'CTR/2026/002', title: 'External Statutory Audit Engagement',
        kind: 'Consultancy', counterparty: 'Kolawole & Partners Chartered Accountants',
        departmentName: 'Finance & Accounts', ownerName: 'Finance Desk', currency: 'NGN', value: 3250000,
        startDate: addDaysIso(-30), endDate: addDaysIso(150), autoRenew: false, noticeDays: 30,
        status: 'Active', summary: 'Annual statutory financial audit, management letter, and regulatory filing verification.',
        linkedDocIds: [],
        obligations: [
          { id: 'ob_3', title: 'Submit trial balance & bank reconciliations', dueDate: addDaysIso(21), owner: 'Accountant', done: true },
          { id: 'ob_4', title: 'Draft management letter review', dueDate: addDaysIso(65), owner: 'Executive Director', done: false },
        ],
        createdAt: now, updatedAt: now,
      },
    ],
    projects: [
      {
        id: 'prj_seed_1', orgId, code: 'PRJ/2026/01', title: 'Digital Registry & Paperless Archive Rollout',
        departmentName: 'Registry & Records', managerName: 'Records Officer', sponsorName: 'Executive Desk',
        startDate: addDaysIso(-45), endDate: addDaysIso(75), currency: 'NGN', budget: 6500000, spent: 2800000,
        progress: 58, health: 'On Track',
        objective: 'Digitise active correspondence jackets, index physical cabinet locations, and migrate historical files.',
        team: ['Records Officer', 'IT Support', 'Secretary Desk'],
        linkedDocIds: [],
        milestones: [
          { id: 'ms_1', title: 'Cabinet taxonomy & colour-code scheme approved', dueDate: addDaysIso(-20), owner: 'Registry Lead', status: 'Completed' },
          { id: 'ms_2', title: 'Batch scan & OCR active policy files', dueDate: addDaysIso(18), owner: 'Records Officer', status: 'In Progress' },
          { id: 'ms_3', title: 'Staff handover & retention schedule training', dueDate: addDaysIso(55), owner: 'HR & Admin', status: 'Planned' },
        ],
        risks: [
          { id: 'rk_1', title: 'Backlog of legacy handwritten minutes requiring QA', severity: 'Medium', mitigation: 'Schedule dedicated weekend scanning team with spot-check rubric.', status: 'Open' },
        ],
        createdAt: now, updatedAt: now,
      },
    ],
    vendors: [
      {
        id: 'vnd_seed_1', orgId, name: 'Apex Office Systems Ltd', category: 'IT & Office Equipment',
        contactName: 'Tunde Bakare', email: 'sales@apexoffice.example', phone: '+234 800 000 0101',
        taxId: 'TIN-20449812', rating: 4.6, status: 'Preferred', createdAt: now,
      },
      {
        id: 'vnd_seed_2', orgId, name: 'Kolawole & Partners', category: 'Audit & Advisory',
        contactName: 'Amina Yusuf', email: 'audit@kp.example', phone: '+234 800 000 0102',
        taxId: 'TIN-11874420', rating: 4.9, status: 'Approved', createdAt: now,
      },
    ],
    procurements: [
      {
        id: 'prc_seed_1', orgId, ref: 'REQ/2026/014', title: 'High-Speed Duplex Document Scanner (Registry)',
        departmentName: 'Registry & Records', requestedBy: 'Records Officer', currency: 'NGN',
        estimatedAmount: 950000, neededBy: addDaysIso(14),
        justification: 'Replace aged flatbed unit to accelerate daily correspondence digitisation.',
        status: 'RFQ Issued', selectedVendorName: 'Apex Office Systems Ltd',
        quotes: [
          { id: 'qt_1', vendorId: 'vnd_seed_1', vendorName: 'Apex Office Systems Ltd', amount: 920000, deliveryDays: 5, selected: true, note: '2-year warranty included' },
        ],
        linkedDocIds: [], createdAt: now, updatedAt: now,
      },
    ],
    employees: [
      {
        id: 'emp_seed_1', orgId, staffNo: 'STF-001', fullName: 'Adaeze Okonkwo', jobTitle: 'Records & Registry Officer',
        departmentName: 'Registry & Records', employmentType: 'Full-time', grade: 'GL 10', hireDate: '2024-03-01',
        email: 'registry@org.example', annualLeaveBalance: 18, status: 'Active',
      },
      {
        id: 'emp_seed_2', orgId, staffNo: 'STF-002', fullName: 'Ibrahim Musa', jobTitle: 'Senior Accountant',
        departmentName: 'Finance & Accounts', employmentType: 'Full-time', grade: 'GL 12', hireDate: '2022-09-12',
        email: 'finance@org.example', annualLeaveBalance: 12, status: 'Active',
      },
    ],
    leaveRequests: [
      {
        id: 'lv_seed_1', orgId, employeeName: 'Adaeze Okonkwo', departmentName: 'Registry & Records',
        leaveType: 'Annual', startDate: addDaysIso(10), endDate: addDaysIso(16), days: 5,
        reliefOfficer: 'Secretary Desk', reason: 'Scheduled annual family leave.', status: 'Pending', createdAt: now,
      },
    ],
    jobOpenings: [
      {
        id: 'job_seed_1', orgId, code: 'REC/2026/03', title: 'Procurement & Compliance Assistant',
        departmentName: 'Procurement', employmentType: 'Full-time', openings: 1,
        closingDate: addDaysIso(21), applicantsCount: 14, stage: 'Shortlisting', createdAt: now,
      },
    ],
    appraisals: [
      {
        id: 'apr_seed_1', orgId, employeeName: 'Ibrahim Musa', departmentName: 'Finance & Accounts',
        period: 'FY 2026 H2', reviewerName: 'Executive Director', score: 4.5,
        summary: 'Consistently delivered timely monthly reconciliations and zero audit queries.',
        status: 'Completed', createdAt: now,
      },
    ],
    trainings: [
      {
        id: 'trn_seed_1', orgId, title: 'Data Protection & Records Governance Workshop',
        provider: 'Institutional Governance Academy', employeeName: 'Adaeze Okonkwo',
        date: addDaysIso(30), hours: 8, status: 'Planned', createdAt: now,
      },
    ],
    connectWorkspaces: [
      {
        id: 'cws_seed_1', orgId, title: 'Q1 Grant Reporting & Compliance Review',
        partnerName: 'MISEREOR Partner Desk', partnerEmail: 'grants@partner.example',
        role: 'Lead', purpose: 'Shared workspace for draft narrative reports, financial attachments, and partner review minutes.',
        status: 'Open', expiresAt: addDaysIso(60), sharedDocIds: [],
        comments: [
          { id: 'cc_1', author: 'Executive Desk', text: 'Shared workspace opened. Please review attached programme summary before Friday.', at: now, kind: 'minute' },
        ],
        actions: [
          { id: 'ca_1', title: 'Confirm receipt of Q1 expenditure summary', owner: 'Partner Desk', dueDate: addDaysIso(5), done: false },
        ],
        createdAt: now, updatedAt: now,
      },
    ],
  };
}

export function loadEnterprise(orgId?: string): EnterpriseState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EnterpriseState>;
      return {
        contracts: Array.isArray(parsed.contracts) ? parsed.contracts : [],
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
        procurements: Array.isArray(parsed.procurements) ? parsed.procurements : [],
        employees: Array.isArray(parsed.employees) ? parsed.employees : [],
        leaveRequests: Array.isArray(parsed.leaveRequests) ? parsed.leaveRequests : [],
        jobOpenings: Array.isArray(parsed.jobOpenings) ? parsed.jobOpenings : [],
        appraisals: Array.isArray(parsed.appraisals) ? parsed.appraisals : [],
        trainings: Array.isArray(parsed.trainings) ? parsed.trainings : [],
        connectWorkspaces: Array.isArray(parsed.connectWorkspaces) ? parsed.connectWorkspaces : [],
      };
    }
  } catch { /* ignore storage errors */ }
  if (orgId) {
    const seeded = seedForDemo(orgId);
    saveEnterprise(seeded);
    return seeded;
  }
  return emptyState();
}

export function saveEnterprise(next: EnterpriseState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* quota */ }
  try {
    window.dispatchEvent(new CustomEvent(ENTERPRISE_EVENT));
  } catch { /* non-browser */ }
}

export function updateEnterprise(mutator: (draft: EnterpriseState) => void, orgId?: string): EnterpriseState {
  const state = loadEnterprise(orgId);
  mutator(state);
  saveEnterprise(state);
  return state;
}

export const defaultDate = todayIso;
export const futureDate = addDaysIso;
