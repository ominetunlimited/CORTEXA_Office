/* ==========================================================================
   CORTEXA OFFICE — ADAPTIVE FINANCIAL RECORD SCHEMAS
   --------------------------------------------------------------------------
   Allows Finance to record EVERY type of financial record depending on the
   office posture (Government, Private, NGO/Donor, Healthcare, Education,
   Manufacturing, Hybrid) — plus user-defined custom record types.

   Examples:
   - Government: Payment Voucher, Appropriation / Vote Release, Imprest &
     Retirement, Revenue Remittance, Contract Certificate
   - Private: Tax Invoice, Purchase Order, Payroll Run, Expense Claim,
     Dividend / Equity Entry, Receivable / Payable, Bank Reconciliation
   - NGO / Donor: Grant Receipt, Sub-Award Disbursement, In-Kind Contribution,
     Per Diem / Advance, Cost-Share Entry
   - Healthcare: Patient Billing, HMO / Insurance Claim, Pharmacy Procurement,
     Capitation Receipt
   - Education: Tuition / Fee Receipt, Scholarship / Bursary, Research Grant,
     Capital Project Vote
   - Manufacturing: Raw Material PO, Work-in-Progress Cost, Freight & Customs,
     Sales Dispatch Invoice
   ========================================================================== */

import { LOCAL_SUITES } from './suites';
import type { OrgPosture } from './office-schemas';

export type FinanceDirection = 'inflow' | 'outflow' | 'neutral';

export interface FinanceCustomField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select';
  required?: boolean;
  options?: string[];
  placeholder?: string;
}

export interface FinanceRecordSchema {
  id: string;
  code: string;
  name: string;
  direction: FinanceDirection;
  postures: (OrgPosture | 'all')[];
  description: string;
  partyLabel: string;
  requiresApproval: boolean;
  taxApplicable?: boolean;
  defaultCategory: string;
  fields: FinanceCustomField[];
  isSystem?: boolean;
  enabled?: boolean;
}

export interface ExtendedFinanceRecord {
  id: string;
  orgId: string;
  ref: string;
  schemaId: string;
  schemaCode: string;
  schemaName: string;
  direction: FinanceDirection;
  party: string;
  description: string;
  amount: number;
  taxAmount?: number;
  date: string;
  departmentId?: string;
  category: string;
  status: 'Draft' | 'Submitted' | 'Approved' | 'Posted' | 'Rejected';
  customValues: Record<string, string>;
  recordedById: string;
  recordedByName: string;
  createdAt: string;
}

const FIN_SCHEMAS_KEY = 'cortexa.finance.schemas.v1';
const FIN_RECORDS_KEY = 'cortexa.finance.records.v1';
export const FIN_SCHEMA_EVENT = 'cortexa:finance-schemas-changed';

function emit() {
  try { window.dispatchEvent(new CustomEvent(FIN_SCHEMA_EVENT)); } catch { /* ignore */ }
}

export const BUILTIN_FINANCE_SCHEMAS: FinanceRecordSchema[] = [
  // Universal
  {
    id: 'fs_payment_voucher',
    code: 'PV',
    name: 'Payment Voucher',
    direction: 'outflow',
    postures: ['government', 'ngo', 'education', 'healthcare', 'all'],
    description: 'Formal payment authorisation with vote/account code and payee certification.',
    partyLabel: 'Payee',
    requiresApproval: true,
    taxApplicable: true,
    defaultCategory: 'Operational Disbursement',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'vote_code', label: 'Vote / Account Code', type: 'text', required: true, placeholder: 'e.g. 22020101' },
      { key: 'payment_mode', label: 'Payment Mode', type: 'select', options: ['Bank Transfer', 'Treasury Single Account', 'Cheque', 'Cash'] },
      { key: 'supporting_ref', label: 'Supporting Memo / Ref', type: 'text', placeholder: 'e.g. MEMO/2026/014' },
    ],
  },
  {
    id: 'fs_receipt_voucher',
    code: 'RV',
    name: 'Receipt / Revenue Remittance',
    direction: 'inflow',
    postures: ['government', 'all'],
    description: 'Official receipt acknowledging revenue collected, remitted, or deposited.',
    partyLabel: 'Payer / Source',
    requiresApproval: false,
    defaultCategory: 'Revenue Collection',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'treasury_ref', label: 'Treasury / Bank Ref', type: 'text', required: true, placeholder: 'e.g. RRR-882104' },
      { key: 'revenue_head', label: 'Revenue Head', type: 'text', placeholder: 'e.g. Statutory Fees' },
    ],
  },
  // Government
  {
    id: 'fs_appropriation',
    code: 'APP',
    name: 'Appropriation & Vote Release',
    direction: 'inflow',
    postures: ['government'],
    description: 'Budgetary allocation or quarterly warrant release from central treasury.',
    partyLabel: 'Issuing Treasury / Ministry',
    requiresApproval: true,
    defaultCategory: 'Government Allocation',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'warrant_no', label: 'Warrant Number', type: 'text', required: true, placeholder: 'e.g. WAR/Q4/2026/09' },
      { key: 'fiscal_quarter', label: 'Fiscal Quarter', type: 'select', options: ['Q1', 'Q2', 'Q3', 'Q4', 'Supplementary'] },
    ],
  },
  {
    id: 'fs_imprest',
    code: 'IMP',
    name: 'Imprest & Retirement',
    direction: 'neutral',
    postures: ['government', 'ngo', 'education'],
    description: 'Track cash advances issued to officers and verified retirement receipts.',
    partyLabel: 'Custodian Officer',
    requiresApproval: true,
    defaultCategory: 'Imprest',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'imprest_stage', label: 'Stage', type: 'select', options: ['Issued', 'Retired in Full', 'Partial Return', 'Overdue'] },
      { key: 'retirement_due', label: 'Retirement Due Date', type: 'date' },
    ],
  },
  // Private / Corporate
  {
    id: 'fs_purchase_order',
    code: 'PO',
    name: 'Purchase Order',
    direction: 'outflow',
    postures: ['private', 'manufacturing', 'healthcare', 'government', 'all'],
    description: 'Formal procurement commitment sent to a supplier prior to invoicing.',
    partyLabel: 'Vendor / Supplier',
    requiresApproval: true,
    taxApplicable: true,
    defaultCategory: 'Procurement',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'po_number', label: 'PO Number', type: 'text', required: true, placeholder: 'e.g. PO-2026-041' },
      { key: 'delivery_date', label: 'Expected Delivery', type: 'date' },
      { key: 'terms', label: 'Payment Terms', type: 'select', options: ['Net 15', 'Net 30', 'Net 60', 'Milestone', 'Advance 50%'] },
    ],
  },
  {
    id: 'fs_payroll',
    code: 'PAY',
    name: 'Payroll & Statutory Deductions',
    direction: 'outflow',
    postures: ['private', 'government', 'ngo', 'healthcare', 'education', 'manufacturing', 'all'],
    description: 'Monthly staff salary batch including pension, PAYE tax, and statutory remittances.',
    partyLabel: 'Payroll Batch / Period',
    requiresApproval: true,
    defaultCategory: 'Personnel & Payroll',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'pay_period', label: 'Pay Period', type: 'text', required: true, placeholder: 'e.g. December 2026' },
      { key: 'headcount', label: 'Staff Headcount', type: 'number', placeholder: 'e.g. 24' },
      { key: 'tax_remitted', label: 'Statutory Tax / Pension', type: 'number', placeholder: '0' },
    ],
  },
  {
    id: 'fs_journal',
    code: 'JRN',
    name: 'Journal & Bank Reconciliation',
    direction: 'neutral',
    postures: ['private', 'all'],
    description: 'Double-entry adjustment, accrual, depreciation, or bank statement reconciliation.',
    partyLabel: 'Account / Bank',
    requiresApproval: true,
    defaultCategory: 'Reconciliation',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'debit_account', label: 'Debit Account', type: 'text', required: true, placeholder: 'e.g. 1100 Cash at Bank' },
      { key: 'credit_account', label: 'Credit Account', type: 'text', required: true, placeholder: 'e.g. 4000 Service Revenue' },
    ],
  },
  // NGO / Donor
  {
    id: 'fs_grant_receipt',
    code: 'GRT',
    name: 'Grant Tranche & Donor Receipt',
    direction: 'inflow',
    postures: ['ngo', 'education', 'healthcare'],
    description: 'Restricted or unrestricted donor grant disbursement tied to a project agreement.',
    partyLabel: 'Donor / Funder',
    requiresApproval: true,
    defaultCategory: 'Grant Funding',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'donor_code', label: 'Grant / Donor Code', type: 'text', required: true, placeholder: 'e.g. WAHT-2026-04' },
      { key: 'restriction', label: 'Fund Restriction', type: 'select', options: ['Restricted', 'Unrestricted', 'Matching / Cost-share'] },
      { key: 'reporting_due', label: 'Next Donor Report Due', type: 'date' },
    ],
  },
  {
    id: 'fs_subaward',
    code: 'SUB',
    name: 'Sub-Award / Field Disbursement',
    direction: 'outflow',
    postures: ['ngo'],
    description: 'Downstream transfer to implementing partner organisations or field offices.',
    partyLabel: 'Implementing Partner',
    requiresApproval: true,
    defaultCategory: 'Sub-Grants',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'agreement_ref', label: 'Sub-Grant Ref', type: 'text', required: true, placeholder: 'e.g. SGA-012' },
      { key: 'tranche', label: 'Tranche', type: 'select', options: ['Tranche 1', 'Tranche 2', 'Tranche 3', 'Final Settlement'] },
    ],
  },
  {
    id: 'fs_inkind',
    code: 'INK',
    name: 'In-Kind Contribution',
    direction: 'neutral',
    postures: ['ngo', 'healthcare', 'education'],
    description: 'Non-cash donated goods, equipment, volunteer hours, or waived venue costs.',
    partyLabel: 'Contributor',
    requiresApproval: false,
    defaultCategory: 'In-Kind Support',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'valuation_basis', label: 'Valuation Basis', type: 'text', required: true, placeholder: 'Fair market quote / invoice' },
    ],
  },
  // Healthcare
  {
    id: 'fs_hmo_claim',
    code: 'HMO',
    name: 'Patient Billing & HMO Claim',
    direction: 'inflow',
    postures: ['healthcare'],
    description: 'Clinical encounter bill or insurance capitation / fee-for-service claim.',
    partyLabel: 'Insurer / HMO / Patient',
    requiresApproval: false,
    defaultCategory: 'Clinical Revenue',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'claim_id', label: 'Claim / Encounter ID', type: 'text', required: true, placeholder: 'e.g. CLM-44021' },
      { key: 'claim_status', label: 'Claim Status', type: 'select', options: ['Submitted', 'Verified', 'Disputed', 'Settled'] },
    ],
  },
  // Education
  {
    id: 'fs_tuition',
    code: 'TUI',
    name: 'Tuition, Fees & Scholarship Ledger',
    direction: 'inflow',
    postures: ['education'],
    description: 'Student tuition receipts, exam fees, lab levies, or bursary offsets.',
    partyLabel: 'Student / Cohort',
    requiresApproval: false,
    defaultCategory: 'Tuition & Fees',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'session', label: 'Academic Session / Term', type: 'text', required: true, placeholder: 'e.g. 2026/2027 Term 1' },
      { key: 'fee_type', label: 'Fee Type', type: 'select', options: ['Tuition', 'Examination', 'Hostel / Boarding', 'Scholarship Waiver', 'Research Levy'] },
    ],
  },
  // Manufacturing
  {
    id: 'fs_wip_freight',
    code: 'MFG',
    name: 'Raw Material / WIP / Freight Cost',
    direction: 'outflow',
    postures: ['manufacturing'],
    description: 'Production input batches, customs duties, freight logistics, and plant maintenance.',
    partyLabel: 'Supplier / Carrier',
    requiresApproval: true,
    taxApplicable: true,
    defaultCategory: 'Cost of Production',
    isSystem: true,
    enabled: true,
    fields: [
      { key: 'batch_no', label: 'Production Batch / Waybill', type: 'text', required: true, placeholder: 'e.g. BATCH-772' },
      { key: 'cost_type', label: 'Cost Type', type: 'select', options: ['Raw Materials', 'Work-in-Progress', 'Freight & Customs', 'Plant Maintenance'] },
    ],
  },
];

export function loadFinanceSchemas(): FinanceRecordSchema[] {
  try {
    const raw = localStorage.getItem(FIN_SCHEMAS_KEY);
    const custom = raw ? (JSON.parse(raw) as FinanceRecordSchema[]) : [];
    const map = new Map<string, FinanceRecordSchema>();
    BUILTIN_FINANCE_SCHEMAS.forEach((s) => map.set(s.id, s));
    custom.forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  } catch {
    return BUILTIN_FINANCE_SCHEMAS;
  }
}

export function saveFinanceSchema(schema: FinanceRecordSchema): FinanceRecordSchema[] {
  const cur = loadFinanceSchemas();
  const next = cur.some((s) => s.id === schema.id)
    ? cur.map((s) => (s.id === schema.id ? schema : s))
    : [schema, ...cur];
  try {
    const overrides = next.filter((s) => {
      const base = BUILTIN_FINANCE_SCHEMAS.find((b) => b.id === s.id);
      return !base || JSON.stringify(base) !== JSON.stringify(s);
    });
    localStorage.setItem(FIN_SCHEMAS_KEY, JSON.stringify(overrides));
    emit();
  } catch { /* ignore */ }
  return next;
}

export function loadExtendedFinanceRecords(orgId?: string): ExtendedFinanceRecord[] {
  if (!LOCAL_SUITES) return []; // never mix sample rows into a live organisation's figures
  try {
    const raw = localStorage.getItem(FIN_RECORDS_KEY);
    const all = raw ? (JSON.parse(raw) as ExtendedFinanceRecord[]) : [];
    if (all.length === 0 && (!orgId || orgId === 'org_demo')) {
      const seeded: ExtendedFinanceRecord[] = [
        {
          id: 'efr_1',
          orgId: 'org_demo',
          ref: 'PV/2026/001',
          schemaId: 'fs_payment_voucher',
          schemaCode: 'PV',
          schemaName: 'Payment Voucher',
          direction: 'outflow',
          party: 'Meridian Logistics Ltd',
          description: 'Q4 field outreach vehicle hire & fuel voucher',
          amount: 1450000,
          taxAmount: 108750,
          date: new Date(Date.now() - 86400000 * 6).toISOString().slice(0, 10),
          category: 'Operational Disbursement',
          status: 'Approved',
          customValues: { vote_code: '22020104', payment_mode: 'Bank Transfer', supporting_ref: 'MEMO/2026/019' },
          recordedById: 'u_12',
          recordedByName: 'Blessing Okoro',
          createdAt: new Date(Date.now() - 86400000 * 6).toISOString(),
        },
        {
          id: 'efr_2',
          orgId: 'org_demo',
          ref: 'GRT/2026/002',
          schemaId: 'fs_grant_receipt',
          schemaCode: 'GRT',
          schemaName: 'Grant Tranche & Donor Receipt',
          direction: 'inflow',
          party: 'West Africa Health Trust',
          description: 'Tranche 2 regional records modernisation grant',
          amount: 8500000,
          date: new Date(Date.now() - 86400000 * 14).toISOString().slice(0, 10),
          category: 'Grant Funding',
          status: 'Posted',
          customValues: { donor_code: 'WAHT-2026-04', restriction: 'Restricted', reporting_due: '2027-01-31' },
          recordedById: 'u_6',
          recordedByName: 'Chinedu Umeh',
          createdAt: new Date(Date.now() - 86400000 * 14).toISOString(),
        },
        {
          id: 'efr_3',
          orgId: 'org_demo',
          ref: 'PAY/2026/003',
          schemaId: 'fs_payroll',
          schemaCode: 'PAY',
          schemaName: 'Payroll & Statutory Deductions',
          direction: 'outflow',
          party: 'December 2026 Staff Payroll',
          description: 'Monthly net salaries, pension, and PAYE statutory remittance',
          amount: 4200000,
          date: new Date(Date.now() - 86400000 * 3).toISOString().slice(0, 10),
          category: 'Personnel & Payroll',
          status: 'Approved',
          customValues: { pay_period: 'December 2026', headcount: '20', tax_remitted: '680000' },
          recordedById: 'u_6',
          recordedByName: 'Chinedu Umeh',
          createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        },
      ];
      localStorage.setItem(FIN_RECORDS_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return orgId ? all.filter((r) => r.orgId === orgId) : all;
  } catch {
    return [];
  }
}

export function addExtendedFinanceRecord(rec: Omit<ExtendedFinanceRecord, 'id' | 'ref' | 'createdAt'>): ExtendedFinanceRecord[] {
  const existing = loadExtendedFinanceRecords();
  const num = existing.filter((r) => r.schemaCode === rec.schemaCode).length + 1;
  const full: ExtendedFinanceRecord = {
    ...rec,
    id: `efr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ref: `${rec.schemaCode}/${new Date().getFullYear()}/${String(num).padStart(3, '0')}`,
    createdAt: new Date().toISOString(),
  };
  const next = [full, ...existing];
  try {
    localStorage.setItem(FIN_RECORDS_KEY, JSON.stringify(next));
    emit();
  } catch { /* ignore */ }
  return next;
}

export function updateExtendedFinanceStatus(id: string, status: ExtendedFinanceRecord['status']): void {
  const next = loadExtendedFinanceRecords().map((r) => (r.id === id ? { ...r, status } : r));
  try {
    localStorage.setItem(FIN_RECORDS_KEY, JSON.stringify(next));
    emit();
  } catch { /* ignore */ }
}

export function recommendedFinanceSchemas(posture: OrgPosture): FinanceRecordSchema[] {
  const all = loadFinanceSchemas().filter((s) => s.enabled !== false);
  return all.filter((s) => s.postures.includes('all') || s.postures.includes(posture));
}
