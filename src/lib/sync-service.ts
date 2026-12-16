/* Stage 9A: sends queued changes to the server (`sync_apply`) and turns the answer into something the outbox understands.
   The server runs the same permission and tenancy checks as the online screens, again, at the moment the change arrives. */
import { supabase } from './supabase';
import { friendly } from './identity';
import { taskError } from './tasks-service';
import type { ApplyOutcome, Op } from './outbox';
import type { NoteVisibility, TaskItem } from './types';

const NETWORK = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out|abort/i;

export async function applyOp(op: Op): Promise<ApplyOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'network' };
  let res: { data: unknown; error: { message?: string; code?: string } | null; status?: number };
  try {
    res = (await supabase().rpc('sync_apply', { p_org: op.orgId, p_op: op.id, p_kind: op.kind, p_args: op.args, p_client_at: op.clientAt })) as typeof res;
  } catch { return { kind: 'network' }; }
  const { data, error } = res;
  if (error) {
    const msg = error.message ?? '';
    if (NETWORK.test(msg)) return { kind: 'network' };
    if (res.status === 401 || /jwt|not authenticated/i.test(msg)) return { kind: 'auth' };
    if (error.code === '42501') return { kind: 'rejected', error: 'You no longer have access to do this in this organisation, so the change was not applied.' };
    if (error.code === '22023' || error.code === 'P0002') return { kind: 'rejected', error: taskError(msg) ?? friendly(msg) ?? 'The server could not accept this change.' };
    return { kind: 'transient', error: friendly(msg) ?? 'The server is busy. It will be tried again.' };
  }
  const d = (data ?? {}) as { status?: string; result?: Record<string, unknown> };
  const result = d.result ?? {};
  const why = typeof result.error === 'string' ? (taskError(result.error) ?? friendly(result.error) ?? result.error) : undefined;
  if (d.status === 'applied') return { kind: 'applied', result };
  if (d.status === 'conflict') return { kind: 'conflict', error: why, current: result.current as Record<string, unknown> | undefined };
  return { kind: 'rejected', error: why ?? 'The server did not accept this change.' };
}

/* ── building operations from what the screens know ──────────────────── */

const iso = (v?: string) => (v ? new Date(v).toISOString() : undefined);

export function taskCreateArgs(t: Partial<TaskItem> & Pick<TaskItem, 'title'>): Record<string, unknown> {
  return { title: t.title, description: t.description ?? '', assignee: t.assigneeId ?? null, department: t.departmentId ?? null, priority: t.priority ?? 'Routine',
    due: iso(t.dueDate) ?? null, related_type: t.relatedType ?? null, related_id: t.relatedId ?? null };
}

export function taskUpdateArgs(task: TaskItem, patch: Partial<TaskItem>): Record<string, unknown> {
  return { task: task.id, expected: task.rowVersion ?? 1, status: patch.status ?? null, title: patch.title ?? null, description: patch.description ?? null,
    assignee: patch.assigneeId ?? null, clear_assignee: 'assigneeId' in patch && !patch.assigneeId, priority: patch.priority ?? null,
    due: iso(patch.dueDate) ?? null, clear_due: 'dueDate' in patch && !patch.dueDate, archived: patch.archived ?? null };
}

export function noteSaveArgs(n: { id?: string; base?: string; title: string; body: string; visibility: NoteVisibility; departmentId?: string; remindAt?: string; pinned?: boolean }): Record<string, unknown> {
  return { id: n.id ?? null, base: n.base ?? null, title: n.title, body: n.body, visibility: n.visibility, department: n.departmentId ?? null, remind_at: n.remindAt ?? null, pinned: n.pinned ?? null };
}

/** A short plain-words description of a change, for the sync panel. */
export function describeOp(op: Op): string { return op.label; }

/** Fields where the person's change and the server's copy differ, for the conflict screen. */
export function conflictRows(op: Op): { field: string; mine: string; theirs: string }[] {
  const cur = op.current ?? {};
  const rows: { field: string; mine: string; theirs: string }[] = [];
  const add = (field: string, mine: unknown, theirs: unknown) => {
    if (mine === null || mine === undefined || mine === '') return;
    const m = String(mine), t = theirs === null || theirs === undefined || theirs === '' ? 'not set' : String(theirs);
    if (m !== t) rows.push({ field, mine: m, theirs: t });
  };
  const a = op.args;
  if (op.kind === 'task.update') {
    add('Status', a.status, cur.status); add('Title', a.title, cur.title); add('Description', a.description, cur.description);
    add('Priority', a.priority, cur.priority); add('Due date', a.due, cur.due_date);
    if (a.archived === true) rows.push({ field: 'Archive', mine: 'Archive this task', theirs: cur.archived ? 'Already archived' : 'Not archived' });
  } else if (op.kind === 'note.save') {
    add('Title', a.title, cur.title); add('Text', a.body, cur.body); add('Shared with', a.visibility, cur.visibility);
  }
  return rows;
}
