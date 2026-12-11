/* Server-backed executive offices and executive reports (Stage 6D). Rules live in the database functions. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { ExecutiveReport, Office, OfficeMemberRole, OfficeType, ReportPeriodKind, ReportSection } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function execError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('code is already used')) return 'That office code is already in use. Choose another.';
  if (t.includes('own sub-office') || t.includes('own parent')) return 'An office cannot sit under itself or one of its own sub-offices.';
  if (t.includes('unknown officer')) return 'That person is not an active member of this organisation.';
  if (t.includes('unknown office')) return 'That office is not part of this organisation.';
  if (t.includes('invalid office')) return 'Check the office. A short plain code (letters, digits, hyphens) and a name are required.';
  if (t.includes('you prepared')) return 'You cannot approve a report you prepared. Another authorised officer must approve it.';
  if (t.includes('approved report cannot be changed')) return 'An approved report is part of the record and can no longer be edited.';
  if (t.includes('not waiting for approval')) return 'This report is not waiting for approval.';
  if (t.includes('only an approved report')) return 'Only an approved report can be archived.';
  if (t.includes('invalid report')) return 'Check the report. A title and a period of up to about two years are required.';
  if (t.includes('not found')) return 'That record is not available to you.';
  if (t.includes('not allowed')) return 'Your role cannot do that.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: execError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

export async function listOffices(orgId: string): Promise<Result<Office[]>> {
  const [of, om] = await Promise.all([
    supabase().from('offices').select('*').eq('org_id', orgId).order('name'),
    supabase().from('office_members').select('office_id,user_id,office_role').eq('org_id', orgId),
  ]);
  if (of.error) return fail(of.error);
  if (om.error) return fail(om.error);
  const members = (om.data as Row[]) ?? [];
  return { ok: true, data: (of.data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), name: s(r.name), code: s(r.code), description: s(r.description), officeType: s(r.office_type) as OfficeType,
    parentOfficeId: o(r.parent_id), headUserId: o(r.head_user_id), status: s(r.status) as Office['status'], createdAt: s(r.created_at), rowVersion: Number(r.row_version ?? 1),
    members: members.filter((m) => m.office_id === r.id).map((m) => ({ userId: s(m.user_id), officeRole: s(m.office_role) as OfficeMemberRole })),
  })) };
}
export const createOffice = (orgId: string, v: { code: string; name: string; officeType: OfficeType; description?: string; parentId?: string; headUserId?: string }) =>
  rpc<string>('create_office', { p_org: orgId, p_code: v.code, p_name: v.name, p_type: v.officeType, p_description: v.description ?? null, p_parent: v.parentId ?? null, p_head: v.headUserId ?? null });
export const updateOffice = (cur: Office, v: { name: string; officeType: OfficeType; description?: string; parentId?: string; headUserId?: string; status: 'Active' | 'Inactive' }) =>
  rpc<number>('update_office', { p_id: cur.id, p_expected: cur.rowVersion ?? 1, p_name: v.name, p_type: v.officeType, p_description: v.description ?? null, p_parent: v.parentId ?? null, p_head: v.headUserId ?? null, p_status: v.status });
export const setOfficeMember = (officeId: string, userId: string, role: OfficeMemberRole) => rpc<null>('set_office_member', { p_office: officeId, p_user: userId, p_role: role });
export const removeOfficeMember = (officeId: string, userId: string) => rpc<null>('remove_office_member', { p_office: officeId, p_user: userId });

export async function listReports(orgId: string): Promise<Result<ExecutiveReport[]>> {
  const { data, error } = await supabase().from('exec_reports').select('*').eq('org_id', orgId).order('period_to', { ascending: false }).limit(500);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => {
    const snap = r.snapshot as { compiled_at?: string; approved_at?: string; approved_by?: string; counts?: Record<string, number> } | null;
    return {
      id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), title: s(r.title), periodKind: s(r.period_kind) as ReportPeriodKind, periodFrom: s(r.period_from), periodTo: s(r.period_to), periodLabel: s(r.period_label),
      status: s(r.status) as ExecutiveReport['status'], autoCompiled: s(r.status) === 'Draft', sections: (Array.isArray(r.sections) ? r.sections : []) as ReportSection[],
      createdBy: s(r.created_by), approvedBy: o(r.approved_by), approvedAt: o(r.approved_at),
      snapshot: snap ? { compiledAt: s(snap.compiled_at), approvedAt: s(snap.approved_at), approvedBy: s(snap.approved_by), sourceDataAt: s(snap.compiled_at), counts: snap.counts ?? {} } : undefined,
      createdAt: s(r.created_at), updatedAt: s(r.updated_at), rowVersion: Number(r.row_version ?? 1),
    } as ExecutiveReport;
  }) };
}
export async function compileReport(orgId: string, v: { title: string; kind: ReportPeriodKind; from: string; to: string; label?: string }): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('compile_exec_report', { p_org: orgId, p_title: v.title, p_kind: v.kind, p_from: v.from, p_to: v.to, p_label: v.label ?? null });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The report could not be compiled.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].report_id), ref: s(r.data[0].report_ref) } };
}
export const saveReport = (cur: ExecutiveReport, title: string, sections: ReportSection[]) => rpc<number>('update_exec_report', { p_id: cur.id, p_expected: cur.rowVersion ?? 1, p_title: title, p_sections: sections });
export const approveReportRow = (cur: ExecutiveReport) => rpc<number>('approve_exec_report', { p_id: cur.id, p_expected: cur.rowVersion ?? 1 });
export const archiveReportRow = (cur: ExecutiveReport) => rpc<number>('archive_exec_report', { p_id: cur.id, p_expected: cur.rowVersion ?? 1 });
