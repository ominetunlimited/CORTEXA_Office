/* Server-backed finance (Stage 6B): transactions, budgets, vendors and invoices. Pure async functions.
   Permission, four-eyes and budget rules live in the database functions; this file only calls them. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { BudgetLine, FinanceTxn, Invoice, InvoiceStatus, Vendor, ExpStatus } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const n = (v: unknown) => Number(v ?? 0);

export function finError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('you recorded')) return 'You cannot decide a transaction you recorded. Another authorised officer must approve it.';
  if (t.includes('mark paid what you approved')) return 'You cannot mark paid what you approved. Another finance officer must record the payment.';
  if (t.includes('invoice you registered')) return 'You cannot approve an invoice you registered.';
  if (t.includes('invoice you approved')) return 'You cannot pay an invoice you approved.';
  if (t.includes('exceed the budget')) return 'Approving this would take the budget line over its allocation. Raise the allocation or reduce the amount first.';
  if (t.includes('reason when rejecting')) return 'Give a reason when rejecting a transaction.';
  if (t.includes('not waiting for a decision')) return 'This transaction has already been decided. It has been reloaded.';
  if (t.includes('only an approved transaction')) return 'Only an approved transaction can be marked paid.';
  if (t.includes('can no longer be cancelled')) return 'This transaction can no longer be cancelled.';
  if (t.includes('does not apply to this invoice')) return 'That step does not apply to the invoice in its present state. It has been reloaded.';
  if (t.includes('only expenditure')) return 'Only expenditure is charged to a budget line.';
  if (t.includes('invalid amount')) return 'Enter an amount greater than zero.';
  if (t.includes('invalid transaction')) return 'Check the transaction. A payee or source, a description and an amount are required.';
  if (t.includes('invalid budget')) return 'Check the budget line. A category, a year and a non-negative allocation are required.';
  if (t.includes('invalid vendor')) return 'Check the vendor. A name is required.';
  if (t.includes('already exists')) return 'That record already exists.';
  if (t.includes('due date cannot be before')) return 'The due date cannot be before the invoice date.';
  if (t.includes('unknown department') || t.includes('unknown vendor') || t.includes('unknown budget') || t.includes('unknown expense')) return 'That reference is not part of this organisation.';
  if (t.includes('not found')) return 'That record is not available to you.';
  if (t.includes('not allowed')) return 'Your role cannot do that. Recording belongs to finance officers, approval to authorised executives, and auditors can only read.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: finError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

export async function listFinance(orgId: string): Promise<Result<FinanceTxn[]>> {
  const { data, error } = await supabase().from('finance_txns').select('*').eq('org_id', orgId).order('txn_date', { ascending: false }).order('created_at', { ascending: false }).limit(3000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), kind: s(r.kind) as FinanceTxn['kind'], date: s(r.txn_date), party: s(r.party), description: s(r.description), amount: n(r.amount),
    currency: s(r.currency), departmentId: o(r.department_id), category: s(r.category), budgetId: o(r.budget_id), paymentMethod: o(r.payment_method), status: s(r.status) as ExpStatus,
    requestedById: o(r.requested_by), approvedById: o(r.approved_by), paidById: o(r.paid_by), notes: o(r.notes), decisionNote: o(r.decision_note), createdAt: s(r.created_at), rowVersion: n(r.row_version) || 1,
  })) };
}
export async function listBudgets(orgId: string): Promise<Result<BudgetLine[]>> {
  const { data, error } = await supabase().from('budget_lines').select('*').eq('org_id', orgId).order('year', { ascending: false }).limit(2000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({ id: s(r.id), orgId: s(r.org_id), year: n(r.year), departmentId: o(r.department_id), category: s(r.category), allocated: n(r.allocated), rowVersion: n(r.row_version) || 1 })) };
}
export async function listVendors(orgId: string): Promise<Result<Vendor[]>> {
  const { data, error } = await supabase().from('vendors').select('*').eq('org_id', orgId).order('name').limit(2000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), name: s(r.name), contactPerson: o(r.contact_person), email: o(r.email), phone: o(r.phone), address: o(r.address), category: s(r.category),
    status: s(r.status) as Vendor['status'], notes: o(r.notes), createdAt: s(r.created_at), rowVersion: n(r.row_version) || 1,
  })) };
}
export async function listInvoices(orgId: string): Promise<Result<Invoice[]>> {
  const { data, error } = await supabase().from('invoices').select('*').eq('org_id', orgId).order('invoice_date', { ascending: false }).limit(3000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), vendorId: o(r.vendor_id), date: s(r.invoice_date), dueDate: o(r.due_date), amount: n(r.amount), currency: s(r.currency),
    status: s(r.status) as InvoiceStatus, expenseId: o(r.expense_id), registeredById: o(r.registered_by), approvedById: o(r.approved_by), createdAt: s(r.created_at), rowVersion: n(r.row_version) || 1,
  })) };
}

export interface TxnInput { kind: 'income' | 'expenditure'; date?: string; party: string; description: string; amount: number; departmentId?: string; category: string; budgetId?: string; paymentMethod?: string; notes?: string }
export async function recordTxn(orgId: string, t: TxnInput): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('record_finance_txn', { p_org: orgId, p_kind: t.kind, p_date: t.date || null, p_party: t.party, p_description: t.description, p_amount: t.amount,
    p_department: t.departmentId ?? null, p_category: t.category, p_budget: t.budgetId ?? null, p_method: t.paymentMethod ?? null, p_notes: t.notes ?? null });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The transaction could not be recorded.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].txn_id), ref: s(r.data[0].txn_ref) } };
}
export const setTxnStatus = (t: FinanceTxn, status: ExpStatus, note?: string) => rpc<number>('set_finance_status', { p_id: t.id, p_expected: t.rowVersion ?? 1, p_status: status, p_note: note ?? null });
export const createBudget = async (orgId: string, b: { year: number; departmentId?: string; category: string; allocated: number }) =>
  rpc<string>('create_budget_line', { p_org: orgId, p_year: b.year, p_department: b.departmentId ?? null, p_category: b.category, p_allocated: b.allocated });
export const createVendor = (orgId: string, v: { name: string; contactPerson?: string; email?: string; phone?: string; address?: string; category: string; notes?: string }) =>
  rpc<string>('create_vendor', { p_org: orgId, p_name: v.name, p_contact: v.contactPerson ?? null, p_email: v.email ?? null, p_phone: v.phone ?? null, p_address: v.address ?? null, p_category: v.category, p_notes: v.notes ?? null });
export const updateVendorRow = (v: Vendor, p: Partial<Vendor>) => {
  const m = { ...v, ...p };
  return rpc<number>('update_vendor', { p_id: v.id, p_expected: v.rowVersion ?? 1, p_name: m.name, p_contact: m.contactPerson ?? null, p_email: m.email ?? null, p_phone: m.phone ?? null,
    p_address: m.address ?? null, p_category: m.category, p_status: m.status, p_notes: m.notes ?? null });
};
export async function registerInvoiceRow(orgId: string, i: { vendorId?: string; date: string; dueDate?: string; amount: number; expenseId?: string }): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('register_invoice', { p_org: orgId, p_vendor: i.vendorId ?? null, p_date: i.date, p_due: i.dueDate ?? null, p_amount: i.amount, p_expense: i.expenseId ?? null });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The invoice could not be registered.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].invoice_id), ref: s(r.data[0].invoice_ref) } };
}
export const setInvoiceStatusRow = (i: Invoice, status: InvoiceStatus) => rpc<number>('set_invoice_status', { p_id: i.id, p_expected: i.rowVersion ?? 1, p_status: status });
