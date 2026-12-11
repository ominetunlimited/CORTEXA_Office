/* Server-backed workflow pipelines (Stage 7A). Who may act, in what order, and what happens next is decided in the database. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export type StepKind = 'Review' | 'Action' | 'Sign-off' | 'Notify';
export type AssigneeKind = 'role' | 'office' | 'user';
export const STEP_KINDS: StepKind[] = ['Review', 'Action', 'Sign-off', 'Notify'];
export const STEP_HELP: Record<StepKind, string> = {
  Review: 'Look at the document, then complete the step or return it.',
  Action: 'Do something (for example register or file it), then complete the step.',
  'Sign-off': 'A routing decision: complete, reject or return. The person who started the pipeline can never sign off.',
  Notify: 'Tells the people named, then passes on automatically.',
};

export interface WfStepDraft { name: string; kind: StepKind; assigneeKind: AssigneeKind; role?: string; officeId?: string; userId?: string; slaDays?: number }
export interface WfDefinition { id: string; name: string; description?: string; status: 'Draft' | 'Active' | 'Retired'; rowVersion: number; steps: WfStepDraft[] }
export interface WfTask { id: string; instanceId: string; stepNo: number; name: string; kind: StepKind; assigneeKind: AssigneeKind; assigneeLabel?: string; state: string; dueAt?: string; decidedBy?: string; decidedAt?: string; comment?: string }
export interface WfInstance { id: string; ref: string; definitionName: string; documentId: string; title: string; startedBy: string; status: string; currentStep: number; dueAt?: string; startedAt: string; rowVersion: number; tasks: WfTask[] }
export interface WfEvent { id: string; instanceId: string; stepNo?: number; actorId?: string; action: string; comment?: string; at: string }
export interface WfInbox { taskId: string; instanceId: string; ref: string; title: string; stepNo: number; stepName: string; kind: StepKind; dueAt?: string; startedBy: string; documentId: string; pipeline: string; rowVersion: number }
export interface WfRole { key: string; name: string }

export function wfError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('already exists')) return 'A pipeline with that name already exists.';
  if (t.includes('give the pipeline a name')) return 'Give the pipeline a name.';
  if (t.includes('between 1 and 12 steps')) return 'A pipeline needs between 1 and 12 steps.';
  if (t.includes('nobody who can act') || t.includes('nobody')) return 'A step has nobody who can act on it today (or the only person is you, for a sign-off). Check the people, role or office for that step.';
  if (t.includes('already in a running')) return 'This document is already in a running pipeline. Finish or cancel that one first.';
  if (t.includes('not active')) return 'That pipeline is not active. An administrator must activate it first.';
  if (t.includes('no longer waiting')) return 'That step is no longer waiting for action.';
  if (t.includes('not yours to act')) return 'That step is not assigned to you.';
  if (t.includes('cannot sign off your own')) return 'You cannot sign off a pipeline you started.';
  if (t.includes('only a sign-off can reject')) return 'Only a sign-off step can reject. Use Return instead.';
  if (t.includes('say why')) return 'Say why when you reject or return a step.';
  if (t.includes('retired pipeline')) return 'A retired pipeline cannot be edited or reopened.';
  if (t.includes('add at least one step')) return 'Add at least one step first.';
  if (t.includes('already finished')) return 'This pipeline has already finished.';
  if (t.includes('deadline must be in the future')) return 'The deadline must be in the future.';
  if (t.includes('document not found') || t.includes('pipeline not found') || t.includes('task not found')) return 'That item is not available to you.';
  if (t.includes('not allowed')) return 'You are not allowed to do that. Designing pipelines needs an administrator; starting one needs you to own the document or hold routing rights.';
  if (t.includes('step') && (t.includes('unknown') || t.includes('not valid'))) return m.replace(/^error:\s*/i, '');
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: wfError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};

export async function listRoles(orgId: string): Promise<Result<WfRole[]>> {
  const { data, error } = await supabase().from('roles').select('key,name').eq('org_id', orgId).order('name');
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({ key: s(r.key), name: s(r.name) })) };
}

export async function listDefinitions(orgId: string): Promise<Result<WfDefinition[]>> {
  const [d, st] = await Promise.all([
    supabase().from('workflow_definitions').select('*').eq('org_id', orgId).order('name'),
    supabase().from('workflow_def_steps').select('*').eq('org_id', orgId).order('step_no'),
  ]);
  if (d.error) return fail(d.error);
  if (st.error) return fail(st.error);
  const steps = st.data as Row[];
  return { ok: true, data: (d.data as Row[]).map((r) => ({
    id: s(r.id), name: s(r.name), description: o(r.description), status: s(r.status) as WfDefinition['status'], rowVersion: Number(r.row_version ?? 1),
    steps: steps.filter((x) => x.definition_id === r.id).map((x) => ({
      name: s(x.name), kind: s(x.kind) as StepKind, assigneeKind: s(x.assignee_kind) as AssigneeKind, role: o(x.assignee_role), officeId: o(x.assignee_office_id), userId: o(x.assignee_user_id), slaDays: x.sla_days == null ? undefined : Number(x.sla_days),
    })),
  })) };
}

export async function saveDefinition(orgId: string, d: { id?: string; rowVersion?: number; name: string; description?: string; steps: WfStepDraft[] }): Promise<Result<string>> {
  const steps = d.steps.map((x) => ({ name: x.name, kind: x.kind, assignee_kind: x.assigneeKind, role: x.role, office_id: x.officeId, user_id: x.userId, sla_days: x.slaDays ?? null }));
  const { data, error } = await supabase().rpc('save_workflow_definition', { p_org: orgId, p_id: d.id ?? null, p_expected: d.rowVersion ?? null, p_name: d.name, p_description: d.description ?? '', p_steps: steps });
  if (error) return fail(error);
  return { ok: true, data: data as string };
}

export async function setDefinitionStatus(d: WfDefinition, status: WfDefinition['status']): Promise<Result<number>> {
  const { data, error } = await supabase().rpc('set_workflow_status', { p_id: d.id, p_expected: d.rowVersion, p_status: status });
  if (error) return fail(error);
  return { ok: true, data: data as number };
}

export async function listInstances(orgId: string): Promise<Result<WfInstance[]>> {
  const [i, t] = await Promise.all([
    supabase().from('workflow_instances').select('*').eq('org_id', orgId).order('started_at', { ascending: false }).limit(300),
    supabase().from('workflow_tasks').select('*').eq('org_id', orgId).order('step_no').limit(3000),
  ]);
  if (i.error) return fail(i.error);
  if (t.error) return fail(t.error);
  const tasks = t.data as Row[];
  return { ok: true, data: (i.data as Row[]).map((r) => ({
    id: s(r.id), ref: s(r.ref), definitionName: s(r.definition_name), documentId: s(r.document_id), title: s(r.title), startedBy: s(r.started_by), status: s(r.status),
    currentStep: Number(r.current_step ?? 1), dueAt: o(r.due_at), startedAt: s(r.started_at), rowVersion: Number(r.row_version ?? 1),
    tasks: tasks.filter((x) => x.instance_id === r.id).map((x) => ({
      id: s(x.id), instanceId: s(x.instance_id), stepNo: Number(x.step_no), name: s(x.name), kind: s(x.kind) as StepKind, assigneeKind: s(x.assignee_kind) as AssigneeKind,
      state: s(x.state), dueAt: o(x.due_at), decidedBy: o(x.decided_by), decidedAt: o(x.decided_at), comment: o(x.comment),
      assigneeLabel: x.assignee_kind === 'role' ? s(x.assignee_role) : undefined,
    })),
  })) };
}

export async function listEvents(instanceId: string): Promise<Result<WfEvent[]>> {
  const { data, error } = await supabase().from('workflow_events').select('*').eq('instance_id', instanceId).order('at');
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({ id: s(r.id), instanceId: s(r.instance_id), stepNo: r.step_no == null ? undefined : Number(r.step_no), actorId: o(r.actor_id), action: s(r.action), comment: o(r.comment), at: s(r.at) })) };
}

export async function myTasks(orgId: string): Promise<Result<WfInbox[]>> {
  const { data, error } = await supabase().rpc('my_workflow_tasks', { p_org: orgId });
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    taskId: s(r.task_id), instanceId: s(r.instance_id), ref: s(r.ref), title: s(r.title), stepNo: Number(r.step_no), stepName: s(r.step_name), kind: s(r.kind) as StepKind,
    dueAt: o(r.due_at), startedBy: s(r.started_by), documentId: s(r.document_id), pipeline: s(r.pipeline), rowVersion: Number(r.row_version ?? 1),
  })) };
}

export async function startPipeline(definitionId: string, documentId: string, due?: string): Promise<Result<{ id: string; ref: string }>> {
  const { data, error } = await supabase().rpc('start_workflow', { p_definition: definitionId, p_doc: documentId, p_due: due || null });
  if (error) return fail(error);
  const r = (data as Row[])?.[0];
  if (!r) return { ok: false, error: 'The pipeline could not be started.' };
  return { ok: true, data: { id: s(r.instance_id), ref: s(r.ref) } };
}

export async function actOnTask(taskId: string, expected: number, outcome: 'Complete' | 'Reject' | 'Return', comment?: string): Promise<Result<number>> {
  const { data, error } = await supabase().rpc('act_workflow_task', { p_task: taskId, p_expected: expected, p_outcome: outcome, p_comment: comment ?? null });
  if (error) return fail(error);
  return { ok: true, data: data as number };
}

export async function cancelPipeline(instanceId: string): Promise<Result> {
  const { error } = await supabase().rpc('cancel_workflow', { p_instance: instanceId });
  if (error) return fail(error);
  return { ok: true, data: undefined };
}
