/* Server-backed matters and meetings (Stage 5B). Pure async functions: no React, no local store.
   Every change goes through a database function that checks permission, clearance and tenancy and writes the audit
   trail. Meeting dates and times are the wall-clock values the organiser entered, kept exactly as typed. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { AgendaItem, Matter, MatterEvent, Meeting, ResponseOption, SecurityLevel } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function matterError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('not cleared')) return 'That is above your clearance level.';
  if (t.includes('not an active member')) return 'That person is not an active member of this organisation.';
  if (t.includes('matter not found') || t.includes('meeting not found') || t.includes('record not found')) return 'That record is not available to you.';
  if (t.includes('active matter')) return 'Only an active matter can take new records. Reopen it first.';
  if (t.includes('only the organiser')) return 'Only the organiser can change or complete this meeting.';
  if (t.includes('already closed')) return 'This meeting is already completed or cancelled.';
  if (t.includes('cannot be reopened')) return 'A completed meeting cannot be reopened.';
  if (t.includes('unknown department')) return 'That department is not part of this organisation.';
  if (t.includes('invalid meeting')) return 'Check the meeting details. It must end after it starts, and every participant must belong to this organisation.';
  if (t.includes('invalid matter')) return 'Check the matter details and try again.';
  if (t.includes('not allowed')) return 'Your role cannot do that.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: matterError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}
const hm = (v: unknown) => s(v).slice(0, 5);

export async function listMatters(orgId: string): Promise<Result<Matter[]>> {
  const { data, error } = await supabase().from('matters').select('*, matter_events(id,kind,text,created_at)')
    .eq('org_id', orgId).order('updated_at', { ascending: false }).limit(500);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), fileNumber: s(r.file_number), title: s(r.title), description: s(r.description), category: s(r.category),
    departmentId: o(r.department_id), ownerId: s(r.owner_id), status: s(r.status) as Matter['status'], security: s(r.security) as SecurityLevel,
    retention: s(r.retention) as Matter['retention'], archived: !!r.archived, createdAt: s(r.created_at), updatedAt: s(r.updated_at),
    rowVersion: Number(r.row_version ?? 1),
    events: ((r.matter_events as Row[] | null) ?? []).slice().sort((a, b) => s(a.created_at).localeCompare(s(b.created_at)))
      .map((e): MatterEvent => ({ id: s(e.id), at: s(e.created_at), text: s(e.text), kind: s(e.kind) as MatterEvent['kind'] })),
  } as Matter)) };
}

export async function createMatter(orgId: string, m: Partial<Matter> & Pick<Matter, 'title'>): Promise<Result<{ id: string; fileNumber: string }>> {
  const r = await rpc<Row[]>('create_matter', { p_org: orgId, p_title: m.title, p_description: m.description ?? '', p_category: m.category ?? 'General',
    p_department: m.departmentId ?? null, p_security: m.security ?? 'Internal' });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The matter could not be opened.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].matter_id), fileNumber: s(r.data[0].file_number) } };
}

export const updateMatter = (m: Matter, p: Partial<Matter>) => rpc<number>('update_matter', {
  p_id: m.id, p_expected: m.rowVersion ?? 1, p_status: p.status ?? null, p_title: p.title ?? null, p_description: p.description ?? null,
  p_category: p.category ?? null, p_security: p.security ?? null, p_owner: p.ownerId ?? null,
});

export const linkToMatter = (type: 'correspondence' | 'document' | 'meeting' | 'task', record: string, matter: string) =>
  rpc<null>('link_to_matter', { p_type: type, p_record: record, p_matter: matter });

export async function listMeetings(orgId: string): Promise<Result<Meeting[]>> {
  const { data, error } = await supabase().from('meetings').select('*, meeting_participants(user_id)')
    .eq('org_id', orgId).order('meeting_date', { ascending: true }).limit(500);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), title: s(r.title), date: s(r.meeting_date), startTime: hm(r.start_time), endTime: hm(r.end_time),
    venue: s(r.venue), virtualLink: o(r.virtual_link), organiserId: s(r.organiser_id),
    participantIds: ((r.meeting_participants as Row[] | null) ?? []).map((p) => s(p.user_id)).filter((id) => id !== s(r.organiser_id)),
    externalOrgs: (r.external_orgs as string[] | null) ?? [], description: s(r.description),
    agenda: ((r.agenda as AgendaItem[] | null) ?? []).map((a, i) => ({ id: s(a.id) || `ag${i}`, order: Number(a.order ?? i + 1), text: s(a.text) })),
    status: s(r.status) as Meeting['status'], isInvitation: !!r.is_invitation, response: s(r.response) as ResponseOption,
    relatedCorrId: o(r.related_corr_id), matterId: o(r.matter_id), minutesDocId: o(r.minutes_doc_id), archived: !!r.archived, rowVersion: Number(r.row_version ?? 1),
  } as Meeting)) };
}

export async function createMeeting(orgId: string, m: Partial<Meeting> & Pick<Meeting, 'title' | 'date' | 'startTime' | 'endTime' | 'venue'>): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('create_meeting', {
    p_org: orgId, p_title: m.title, p_date: m.date, p_start: m.startTime, p_end: m.endTime, p_venue: m.venue ?? '', p_virtual_link: m.virtualLink ?? null,
    p_description: m.description ?? '', p_agenda: m.agenda ?? [], p_participants: m.participantIds ?? [], p_external_orgs: m.externalOrgs ?? [],
    p_is_invitation: m.isInvitation ?? false, p_related_corr: m.relatedCorrId ?? null, p_matter: m.matterId ?? null,
  });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The meeting could not be scheduled.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].meeting_id), ref: s(r.data[0].ref) } };
}

export const updateMeeting = (m: Meeting, p: Partial<Meeting>) => rpc<number>('update_meeting', {
  p_id: m.id, p_expected: m.rowVersion ?? 1, p_status: p.status ?? null, p_title: p.title ?? null, p_date: p.date ?? null, p_start: p.startTime ?? null,
  p_end: p.endTime ?? null, p_venue: p.venue ?? null, p_virtual_link: p.virtualLink ?? null, p_description: p.description ?? null,
  p_agenda: p.agenda ?? null, p_participants: p.participantIds ?? null, p_archived: p.archived ?? null,
});
export const respondMeeting = (id: string, response: ResponseOption) => rpc<null>('respond_meeting', { p_id: id, p_response: response });
export const completeMeeting = (id: string, title: string, body: string) => rpc<string>('complete_meeting', { p_id: id, p_minutes_title: title, p_minutes_body: body });
export const addMatterNote = (matter: string, text: string) => rpc<null>('add_matter_note', { p_matter: matter, p_text: text });
