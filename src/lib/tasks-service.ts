/* Server-backed tasks, notes and notifications (Stage 4A). Pure async functions: no React, no local store.
   Every change goes through a database function that checks permission and tenancy and writes the audit trail.
   The client only displays what the server returns. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { CommentItem, NoteItem, NoteVisibility, NotificationItem, Priority, Route, TaskItem, TaskStatus } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Plain-language versions of the messages the task and note functions raise. */
export function taskError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this task while you were working. It has been reloaded, so try again.';
  if (t.includes('only create tasks for yourself') || t.includes('only assign tasks to yourself')) return 'You can create and assign tasks for yourself. Assigning work to others needs the task manager permission.';
  if (t.includes('not an active member')) return 'That person is not an active member of this organisation.';
  if (t.includes('task not found')) return 'That task is not available to you.';
  if (t.includes('note not found') || t.includes('only the author')) return 'Only the author can change that note.';
  if (t.includes('choose the department')) return 'Choose the department to share with.';
  if (t.includes('invalid task') || t.includes('invalid note')) return 'Check the details and try again.';
  if (t.includes('unknown department')) return 'That department is not part of this organisation.';
  return undefined;
}

const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: taskError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

/* ── tasks ── */
const mapTask = (r: Row): TaskItem => ({
  id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), title: s(r.title), description: s(r.description),
  assigneeId: o(r.assignee_id), createdById: s(r.created_by), departmentId: o(r.department_id),
  priority: s(r.priority) as Priority, dueDate: o(r.due_date), status: s(r.status) as TaskStatus,
  relatedType: o(r.related_type) as TaskItem['relatedType'], relatedId: o(r.related_id), completedAt: o(r.completed_at),
  archived: !!r.archived, createdAt: s(r.created_at), rowVersion: Number(r.row_version ?? 1),
});

export async function listTasks(orgId: string): Promise<Result<TaskItem[]>> {
  const { data, error } = await supabase().from('tasks').select('*').eq('org_id', orgId).order('updated_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map(mapTask) };
}

export async function listTaskComments(orgId: string): Promise<Result<CommentItem[]>> {
  const { data, error } = await supabase().from('task_comments').select('id,org_id,task_id,author_id,text,created_at')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((c) => ({ id: s(c.id), orgId: s(c.org_id), targetType: 'task' as const, targetId: s(c.task_id), userId: s(c.author_id), text: s(c.text), at: s(c.created_at) })) };
}

export async function createTask(orgId: string, t: Partial<TaskItem> & Pick<TaskItem, 'title'>): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('create_task', {
    p_org: orgId, p_title: t.title, p_description: t.description ?? '', p_assignee: t.assigneeId ?? null, p_department: t.departmentId ?? null,
    p_priority: t.priority ?? 'Routine', p_due: t.dueDate ?? null, p_related_type: t.relatedType ?? null, p_related_id: t.relatedId ?? null,
  });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The task could not be created.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].task_id), ref: s(r.data[0].ref) } };
}

export async function updateTask(task: TaskItem, patch: Partial<TaskItem>): Promise<Result<number>> {
  return rpc<number>('update_task', {
    p_task: task.id, p_expected: task.rowVersion ?? 1, p_status: patch.status ?? null, p_title: patch.title ?? null, p_description: patch.description ?? null,
    p_assignee: patch.assigneeId ?? null, p_clear_assignee: 'assigneeId' in patch && !patch.assigneeId, p_priority: patch.priority ?? null,
    p_due: patch.dueDate ?? null, p_clear_due: 'dueDate' in patch && !patch.dueDate, p_archived: patch.archived ?? null,
  });
}

export const commentTask = (taskId: string, text: string) => rpc<string>('comment_task', { p_task: taskId, p_text: text });

/* ── notes ── */
const mapNote = (r: Row): NoteItem => ({
  id: s(r.id), orgId: s(r.org_id), authorId: s(r.author_id), title: s(r.title), body: s(r.body),
  visibility: s(r.visibility) as NoteVisibility, departmentId: o(r.department_id), pinned: !!r.pinned,
  remindAt: o(r.remind_at), reminded: !!r.reminded, done: !!r.done, createdAt: s(r.created_at), updatedAt: s(r.updated_at),
});

export async function listNotes(orgId: string): Promise<Result<NoteItem[]>> {
  const { data, error } = await supabase().from('notes').select('*').eq('org_id', orgId).order('updated_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map(mapNote) };
}

export const saveNote = (orgId: string, n: { id?: string; title: string; body: string; visibility: NoteVisibility; departmentId?: string; remindAt?: string; pinned?: boolean }) =>
  rpc<string>('save_note', {
    p_org: orgId, p_id: n.id ?? null, p_title: n.title, p_body: n.body, p_visibility: n.visibility,
    p_department: n.departmentId ?? null, p_remind_at: n.remindAt ?? null, p_pinned: n.pinned ?? null,
  });
export const setNoteFlags = (id: string, f: { pinned?: boolean; done?: boolean; reminded?: boolean }) =>
  rpc('set_note_flags', { p_id: id, p_pinned: f.pinned ?? null, p_done: f.done ?? null, p_reminded: f.reminded ?? null });
export const fireNoteReminders = (orgId: string) => rpc<number>('fire_note_reminders', { p_org: orgId });
export const deleteNote = (id: string) => rpc('delete_note', { p_id: id });

/* ── notifications ── */
export const mapNotification = (r: Row): NotificationItem => ({
  id: s(r.id), orgId: s(r.org_id), userId: s(r.user_id), category: s(r.category) as NotificationItem['category'],
  title: s(r.title), body: s(r.body), at: s(r.created_at), read: !!r.read_at, link: (r.link ?? undefined) as Route | undefined,
});
export async function listNotifications(orgId: string, userId: string): Promise<Result<NotificationItem[]>> {
  const { data, error } = await supabase().from('notifications').select('*').eq('org_id', orgId).eq('user_id', userId)
    .order('created_at', { ascending: false }).limit(200);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map(mapNotification) };
}
/** One notification by id, for an emailed or pushed link. Row-level security means it is only returned to its recipient. */
export async function getNotification(id: string): Promise<Result<NotificationItem | null>> {
  const { data, error } = await supabase().from('notifications').select('*').eq('id', id).maybeSingle();
  if (error) return fail(error);
  return { ok: true, data: data ? mapNotification(data as Row) : null };
}
export const markNotificationsRead = (orgId: string, id?: string) => rpc<number>('mark_notifications_read', { p_org: orgId, p_id: id ?? null });
