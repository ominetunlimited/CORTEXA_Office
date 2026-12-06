/* Server-backed correspondence register (Stage 4B). Pure async functions: no React, no local store.
   Every change goes through a database function that checks permission, clearance and tenancy and writes
   the audit trail. The client only displays what the server returned. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { CommentItem, Correspondence, CorrStatus, CorrType, DeliveryStatus, DispatchMethod, Priority, ResponseOption, SecurityLevel } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Plain-language versions of the messages the register functions raise. */
export function corrError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this item while you were working. It has been reloaded, so try again.';
  if (t.includes('not cleared')) return 'That is above your clearance level.';
  if (t.includes('not an active member')) return 'That person is not an active member of this organisation.';
  if (t.includes('correspondence not found')) return 'That item is not available to you.';
  if (t.includes('archived item')) return 'An archived item cannot be changed. Restore it first.';
  if (t.includes('unknown department')) return 'That department is not part of this organisation.';
  if (t.includes('invalid correspondence')) return 'Check the details and try again.';
  if (t.includes('not allowed')) return 'Your role cannot do that. Registering, assigning and dispatching belong to the registry.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: corrError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

const mapCorr = (r: Row): Correspondence => ({
  id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), direction: s(r.direction) as Correspondence['direction'],
  externalRef: o(r.external_ref), dateReceived: s(r.date_received), dateOfLetter: o(r.date_of_letter),
  sender: o(r.sender), senderOrg: o(r.sender_org), recipient: s(r.recipient), recipientOrg: o(r.recipient_org),
  subject: s(r.subject), type: s(r.type) as CorrType, departmentId: o(r.department_id), assignedTo: o(r.assigned_to),
  routeToUserId: o(r.route_to), priority: s(r.priority) as Priority, security: s(r.security) as SecurityLevel,
  responseRequired: !!r.response_required, responseDeadline: o(r.response_deadline), responseStatus: o(r.response_status) as ResponseOption | undefined,
  status: s(r.status) as CorrStatus, notes: s(r.notes), attachments: [], matterId: o(r.matter_id),
  dispatchMethod: o(r.dispatch_method) as DispatchMethod | undefined, dispatchDate: o(r.dispatch_date),
  deliveryStatus: o(r.delivery_status) as DeliveryStatus | undefined, authorId: o(r.author_id), relatedCorrId: o(r.related_id),
  archived: !!r.archived, rowVersion: Number(r.row_version ?? 1),
});

export async function listCorrespondence(orgId: string): Promise<Result<Correspondence[]>> {
  const { data, error } = await supabase().from('correspondence').select('*').eq('org_id', orgId).order('date_received', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map(mapCorr) };
}

export async function listCorrComments(orgId: string): Promise<Result<CommentItem[]>> {
  const { data, error } = await supabase().from('correspondence_comments').select('id,org_id,corr_id,author_id,text,created_at')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((c) => ({ id: s(c.id), orgId: s(c.org_id), targetType: 'correspondence' as const, targetId: s(c.corr_id), userId: s(c.author_id), text: s(c.text), at: s(c.created_at) })) };
}

export async function register(orgId: string, c: Partial<Correspondence> & Pick<Correspondence, 'direction' | 'subject' | 'type'>): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('register_correspondence', {
    p_org: orgId, p_direction: c.direction, p_subject: c.subject, p_type: c.type, p_external_ref: c.externalRef ?? null, p_date_of_letter: c.dateOfLetter ?? null,
    p_sender: c.sender ?? null, p_sender_org: c.senderOrg ?? null, p_recipient: c.recipient ?? null, p_recipient_org: c.recipientOrg ?? null,
    p_department: c.departmentId ?? null, p_assigned_to: c.assignedTo ?? null, p_route_to: c.routeToUserId ?? null,
    p_priority: c.priority ?? 'Routine', p_security: c.security ?? 'Internal', p_response_required: c.responseRequired ?? false,
    p_response_deadline: c.responseDeadline ?? null, p_response_status: c.responseStatus ?? null, p_dispatch_method: c.dispatchMethod ?? null,
    p_matter_id: c.matterId ?? null, p_notes: c.notes ?? '',
  });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The item could not be registered.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].correspondence_id), ref: s(r.data[0].ref) } };
}

export const update = (c: Correspondence, p: Partial<Correspondence>) => rpc<number>('update_correspondence', {
  p_id: c.id, p_expected: c.rowVersion ?? 1, p_status: p.status ?? null,
  p_assigned_to: p.assignedTo ?? null, p_clear_assignee: 'assignedTo' in p && !p.assignedTo,
  p_route_to: p.routeToUserId ?? null, p_clear_route: 'routeToUserId' in p && !p.routeToUserId,
  p_response_required: p.responseRequired ?? null, p_response_deadline: p.responseDeadline ?? null, p_clear_deadline: 'responseDeadline' in p && !p.responseDeadline,
  p_response_status: p.responseStatus ?? null, p_delivery_status: p.deliveryStatus ?? null, p_dispatch_method: p.dispatchMethod ?? null,
  p_matter_id: p.matterId ?? null, p_clear_matter: 'matterId' in p && !p.matterId, p_notes: p.notes ?? null,
});

export async function respond(id: string, f: { subject: string; recipient: string; recipientOrg?: string; method: DispatchMethod | undefined; notes?: string }): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('respond_correspondence', { p_id: id, p_subject: f.subject, p_recipient: f.recipient, p_recipient_org: f.recipientOrg ?? null, p_method: f.method ?? 'Email', p_notes: f.notes ?? '' });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The response could not be dispatched.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].correspondence_id), ref: s(r.data[0].ref) } };
}
export const archive = (id: string, on = true) => rpc('archive_correspondence', { p_id: id, p_archive: on });
export const comment = (id: string, text: string) => rpc<string>('comment_correspondence', { p_id: id, p_text: text });
