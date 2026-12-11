/* Server-backed executive decisions (Stage 6C). Rules (who may record, who may progress, outcome notes) live in the database. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { ExecutiveDecision } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function decError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('state the decision')) return 'Write the decision before saving it.';
  if (t.includes('deadline cannot be before')) return 'The deadline cannot be before the decision date.';
  if (t.includes('unknown officer')) return 'That officer is not an active member of this organisation.';
  if (t.includes('unknown matter') || t.includes('unknown task')) return 'That reference is not part of this organisation.';
  if (t.includes('say what was done')) return 'Say what was done before completing the decision.';
  if (t.includes('reason for cancelling')) return 'Give a reason for cancelling the decision.';
  if (t.includes('already closed')) return 'This decision is already closed.';
  if (t.includes('only the decision maker')) return 'Only the person who recorded the decision, or an administrator, can cancel it.';
  if (t.includes('does not apply')) return 'That step does not apply to the decision in its present state.';
  if (t.includes('not found')) return 'That decision is not available to you.';
  if (t.includes('not allowed')) return 'Only an authorised approver can record a decision. The responsible officer can progress it.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: decError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};

export async function listDecisions(orgId: string): Promise<Result<ExecutiveDecision[]>> {
  const { data, error } = await supabase().from('exec_decisions').select('*').eq('org_id', orgId).order('decided_on', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), date: s(r.decided_on), executiveId: '', matterId: o(r.matter_id), decision: s(r.decision),
    responsibleId: o(r.responsible_id), deadline: o(r.deadline), status: s(r.status) as ExecutiveDecision['status'], supportingDocIds: [], taskId: o(r.task_id),
    createdAt: s(r.created_at), decidedById: o(r.decided_by), outcomeNote: o(r.outcome_note), rowVersion: Number(r.row_version ?? 1),
  })) };
}

export async function recordDecision(orgId: string, d: { decision: string; date?: string; responsibleId?: string; deadline?: string; matterId?: string; taskId?: string }): Promise<Result<{ id: string; ref: string }>> {
  const { data, error } = await supabase().rpc('record_exec_decision', { p_org: orgId, p_decision: d.decision, p_date: d.date || null, p_responsible: d.responsibleId ?? null, p_deadline: d.deadline || null, p_matter: d.matterId ?? null, p_task: d.taskId ?? null });
  if (error) return fail(error);
  const r = (data as Row[])?.[0];
  if (!r) return { ok: false, error: 'The decision could not be recorded.' };
  return { ok: true, data: { id: s(r.decision_id), ref: s(r.decision_ref) } };
}

export async function setDecisionStatus(d: ExecutiveDecision, status: string, note?: string): Promise<Result<number>> {
  const { data, error } = await supabase().rpc('set_exec_decision_status', { p_id: d.id, p_expected: d.rowVersion ?? 1, p_status: status, p_note: note ?? null });
  if (error) return fail(error);
  return { ok: true, data: data as number };
}
