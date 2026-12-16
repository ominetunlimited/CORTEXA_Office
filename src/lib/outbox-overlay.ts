/* Stage 9A: shows changes that are still waiting on this device on top of what the server last told us.
   Pure functions, no storage and no network, so they can be tested on their own. A record touched here is marked
   `pending` (waiting to be sent) or `conflict` (needs the person's decision) so the screens never present it as saved. */
import type { CommentItem, NoteItem, TaskItem } from './types';
import { isLocalId, localIdFor, type Op } from './outbox';

export interface OverlayInput { tasks: TaskItem[]; notes: NoteItem[]; comments: CommentItem[] }

export function applyOverlay(base: OverlayInput, ops: Op[], me: { id: string; orgId: string }): OverlayInput {
  const tasks = base.tasks.map((t) => ({ ...t }));
  let notes = base.notes.map((n) => ({ ...n }));
  const comments = base.comments.map((c) => ({ ...c }));
  const now = new Date().toISOString();
  const taskIdx = (id: unknown) => tasks.findIndex((t) => t.id === id);
  const noteIdx = (id: unknown) => notes.findIndex((n) => n.id === id);

  for (const op of ops) {
    if (op.orgId !== me.orgId || op.userId !== me.id) continue;
    if (op.state === 'rejected') continue;                 // the server refused it: the screen shows the server's record
    const mark = op.state === 'conflict' ? 'conflict' as const : 'pending' as const;
    const showMine = mark === 'pending' || op.state === 'failed';
    const a = op.args;
    switch (op.kind) {
      case 'task.create': {
        const id = localIdFor(op.id);
        if (tasks.some((t) => t.id === id)) break;
        tasks.unshift({
          id, orgId: op.orgId, ref: 'Waiting to sync', title: String(a.title ?? ''), description: String(a.description ?? ''),
          assigneeId: (a.assignee as string) || undefined, createdById: me.id, departmentId: (a.department as string) || undefined,
          priority: (a.priority as TaskItem['priority']) ?? 'Routine', dueDate: (a.due as string) || undefined, status: 'Not Started',
          relatedType: (a.related_type as TaskItem['relatedType']) || undefined, relatedId: (a.related_id as string) || undefined,
          archived: false, createdAt: op.clientAt, syncState: mark,
        });
        break;
      }
      case 'task.update': {
        const i = taskIdx(a.task);
        if (i < 0) break;
        const t = tasks[i];
        if (showMine) {
          if (typeof a.status === 'string') { t.status = a.status as TaskItem['status']; t.completedAt = a.status === 'Completed' ? (t.completedAt ?? now) : undefined; }
          if (typeof a.title === 'string') t.title = a.title;
          if (typeof a.description === 'string') t.description = a.description;
          if (typeof a.priority === 'string') t.priority = a.priority as TaskItem['priority'];
          if (typeof a.assignee === 'string') t.assigneeId = a.assignee;
          if (a.clear_assignee) t.assigneeId = undefined;
          if (typeof a.due === 'string') t.dueDate = a.due;
          if (a.clear_due) t.dueDate = undefined;
          if (typeof a.archived === 'boolean') t.archived = a.archived;
        }
        t.syncState = mark;
        break;
      }
      case 'task.comment': {
        const id = localIdFor(op.id);
        if (comments.some((c) => c.id === id)) break;
        comments.unshift({ id, orgId: op.orgId, targetType: 'task', targetId: String(a.task), userId: me.id, text: String(a.text ?? ''), at: op.clientAt, syncState: mark });
        break;
      }
      case 'note.save': {
        if (!a.id) {
          const id = localIdFor(op.id);
          if (notes.some((n) => n.id === id)) break;
          notes.unshift({
            id, orgId: op.orgId, authorId: me.id, title: String(a.title ?? ''), body: String(a.body ?? ''), visibility: (a.visibility as NoteItem['visibility']) ?? 'Private',
            departmentId: (a.department as string) || undefined, pinned: !!a.pinned, remindAt: (a.remind_at as string) || undefined,
            createdAt: op.clientAt, updatedAt: op.clientAt, syncState: mark,
          });
        } else {
          const i = noteIdx(a.id);
          if (i < 0) break;
          const n = notes[i];
          if (showMine) {
            n.title = String(a.title ?? ''); n.body = String(a.body ?? ''); n.visibility = (a.visibility as NoteItem['visibility']) ?? n.visibility;
            n.departmentId = (a.department as string) || undefined; n.remindAt = (a.remind_at as string) || undefined;
            if (typeof a.pinned === 'boolean') n.pinned = a.pinned;
          }
          n.syncState = mark;
        }
        break;
      }
      case 'note.flags': {
        const i = noteIdx(a.id);
        if (i < 0) break;
        if (showMine) {
          if (typeof a.pinned === 'boolean') notes[i].pinned = a.pinned;
          if (typeof a.done === 'boolean') notes[i].done = a.done;
        }
        notes[i].syncState = mark;
        break;
      }
      case 'note.delete':
        if (showMine) notes = notes.filter((n) => n.id !== a.id);
        break;
    }
  }
  return { tasks, notes, comments };
}

/** How many records the person is looking at that are not on the server yet. */
export const waitingCount = (ops: Op[]) => ops.filter((o) => o.state === 'pending').length;
export { isLocalId };
