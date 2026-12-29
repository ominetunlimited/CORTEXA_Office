/* CORTEXA Connect: collaboration between any number of organisations and individuals.
   Pure async functions. Every call goes through a database function that checks which participant the caller is
   acting as; nothing here decides who may see anything. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import { mimeFor, sha256Hex } from './docs-service';

const BUCKET = 'connect-files';

export type Decision = 'accepted' | 'changes_requested' | 'rejected';
export type EntryKind = 'comment' | 'observation' | 'minute' | 'correction' | 'clarification';
export type Visibility = 'everyone' | 'own' | 'named';
export type ActionStatus = 'open' | 'acknowledged' | 'in_progress' | 'awaiting_response' | 'resolved' | 'rejected' | 'reopened';

export interface Home {
  can_create: boolean; needs_plan: boolean; can_accept_for_org: boolean;
  workspaces: { seat: string; ref: string; title: string; status: string; role: string; as: string; kind: string; updated_at: string; participants: number }[];
  invitations: { id: string; kind: 'organisation' | 'individual'; role: string; title: string; ref: string; purpose: string; from: string; expires_at: string | null }[];
}
export interface Participant { id: string; name: string; kind: 'organisation' | 'individual'; role: 'lead' | 'participant' | 'observer'; status: string; email: string | null; expires_at: string | null; expired: boolean }
export interface Review { participant: string; decision: Decision; reason: string; at: string; by: string }
export interface Version { id: string; no: number; file_name: string; mime: string; size: number; path: string; sha256: string; note: string; at: string; by: string; reviews: Review[] }
export interface Item { id: string; title: string; participant: string; versions: Version[] }
export interface Entry { id: string; item: string | null; version_no: number | null; parent: string | null; participant: string; by: string; kind: EntryKind; body: string; locator: string; visibility: Visibility; visible_to: string[]; at: string }
export interface Action {
  id: string; item: string | null; raised_by: string; responsible: string; description: string; priority: string; due_date: string | null;
  status: ActionStatus; overdue: boolean; assignee: string | null; log: { participant: string; status: ActionStatus; note: string; at: string; by: string }[];
}
export interface Workspace {
  workspace: { id: string; ref: string; title: string; purpose: string; status: 'open' | 'completed' | 'archived'; created_at: string };
  me: { seat: string; name: string; role: string; kind: string; user: string; can_manage: boolean; can_write: boolean; can_submit: boolean; can_review: boolean; can_represent: boolean };
  participants: Participant[]; representatives: { user: string; name: string }[]; items: Item[]; entries: Entry[]; actions: Action[];
  events: { participant: string | null; action: string; detail: string; at: string; by: string }[];
}

/* The database functions raise plain sentences for the things a person can put right; show those. */
const READABLE = ['P0002', '42501', '22023', '23505', '53400'];
export function connectError(e: { message?: string; code?: string } | null | undefined): string {
  const m = e?.message ?? '';
  if (/storage limit/i.test(m)) return 'There is no storage left on the plan that would hold this file.';
  if (/does not include this feature/i.test(m)) return 'Opening a workspace needs a paid plan or the free trial.';
  if (e?.code && READABLE.includes(e.code) && m && !/row-level security|permission denied/i.test(m)) {
    return m === 'not allowed' ? 'You do not have permission to do that.' : `${m.charAt(0).toUpperCase()}${m.slice(1)}.`;
  }
  return friendly(m) ?? 'Something went wrong. Please try again.';
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(fn, args);
  return error ? { ok: false, error: connectError(error), code: error.code } : { ok: true, data: data as T };
}

export const home = (orgId: string | null) => rpc<Home>('connect_home', { p_org: orgId });
export const open = (seat: string) => rpc<Workspace>('connect_workspace', { p_seat: seat });
export const create = (orgId: string, title: string, purpose: string) => rpc<string>('connect_create', { p_org: orgId, p_title: title, p_purpose: purpose });
export const invite = (seat: string, kind: 'organisation' | 'individual', email: string, name: string, role: string, expires: string | null) =>
  rpc<string>('connect_invite', { p_seat: seat, p_kind: kind, p_email: email, p_name: name, p_role: role, p_expires: expires });
export const respond = (id: string, accept: boolean, orgId: string | null) => rpc<string>('connect_respond', { p_participant: id, p_accept: accept, p_org: orgId });
export const invitationStatus = (seat: string) => rpc<Record<string, MailState>>('connect_invitation_status', { p_seat: seat });
export const resendInvitation = (seat: string, participant: string) => rpc('connect_resend_invitation', { p_seat: seat, p_participant: participant });
export const remove = (seat: string, participant: string) => rpc('connect_remove', { p_seat: seat, p_participant: participant });
export const setRepresentative = (seat: string, user: string, on: boolean) => rpc('connect_set_representative', { p_seat: seat, p_user: user, p_on: on });
export const setStatus = (seat: string, status: string) => rpc('connect_set_status', { p_seat: seat, p_status: status });
export const review = (seat: string, version: string, decision: Decision, reason: string) => rpc('connect_review', { p_seat: seat, p_version: version, p_decision: decision, p_reason: reason });
export const post = (seat: string, e: { kind: EntryKind; body: string; item?: string | null; locator?: string; parent?: string | null; visibility?: Visibility; visibleTo?: string[]; version?: string | null }) =>
  rpc<string>('connect_post', { p_version: e.version ?? null, p_seat: seat, p_kind: e.kind, p_body: e.body, p_item: e.item ?? null, p_locator: e.locator ?? '', p_parent: e.parent ?? null, p_visibility: e.visibility ?? 'everyone', p_visible_to: e.visibleTo ?? [] });
export const addAction = (seat: string, a: { description: string; responsible: string; due: string | null; priority: string; item: string | null }) =>
  rpc<string>('connect_add_action', { p_seat: seat, p_description: a.description, p_responsible: a.responsible, p_due: a.due, p_priority: a.priority, p_item: a.item });
export const updateAction = (seat: string, action: string, status: ActionStatus, note: string) => rpc('connect_update_action', { p_seat: seat, p_action: action, p_status: status, p_note: note });
export const assignAction = (seat: string, action: string, user: string | null) => rpc('connect_assign_action', { p_seat: seat, p_action: action, p_user: user });

/** Register the version, upload the bytes, then confirm. Nobody else sees it until the last step succeeds. */
export async function submitFile(seat: string, file: File, opts: { item?: string; title?: string; note?: string; sourceDocument?: string }): Promise<Result> {
  const mime = mimeFor(file) || 'application/octet-stream';
  const r = await rpc<{ version_id: string; storage_path: string }[]>('connect_new_version', {
    p_seat: seat, p_item: opts.item ?? null, p_title: opts.title ?? null, p_file_name: file.name, p_mime: mime, p_size: file.size,
    p_note: opts.note ?? '', p_source_document: opts.sourceDocument ?? null,
  });
  const row = r.data?.[0];
  if (!r.ok || !row) return { ok: false, error: r.error ?? 'The file could not be submitted.', code: r.code };
  const sha = await sha256Hex(file);
  const up = await supabase().storage.from(BUCKET).upload(row.storage_path, file, { contentType: mime, upsert: false });
  if (up.error) return { ok: false, error: 'The file could not be uploaded. Check your connection and try again.' };
  const c = await rpc('connect_confirm_version', { p_version: row.version_id, p_size: file.size, p_sha256: sha });
  return c.ok ? { ok: true } : { ok: false, error: c.error, code: c.code };
}

/** A short-lived link to a shared file. Storage refuses it to anyone who is no longer a participant. */
export async function fileUrl(v: { path: string; file_name: string }): Promise<Result<string>> {
  const { data, error } = await supabase().storage.from(BUCKET).createSignedUrl(v.path, 60, { download: v.file_name });
  return error || !data ? { ok: false, error: 'That file is no longer available to you.' } : { ok: true, data: data.signedUrl };
}

export interface Box { x: number; y: number; w: number; h: number }
export interface Anchor extends Box { version: string; page: number; quote: string }
export interface TextAnchor { version: string; start: number; quote: string }
export interface Marks { anchors: Record<string, Anchor>; texts: Record<string, TextAnchor>; resolved: Record<string, { at: string; by: string }> }
export const noMarks: Marks = { anchors: {}, texts: {}, resolved: {} };
export const marks = (seat: string) => rpc<Marks>('connect_marks', { p_seat: seat });
export const annotate = (seat: string, version: string, page: number, box: Box, quote: string, e: { kind: EntryKind; body: string; visibility: Visibility; visibleTo: string[] }) =>
  rpc<string>('connect_annotate', { p_seat: seat, p_version: version, p_page: page, p_x: box.x, p_y: box.y, p_w: box.w, p_h: box.h, p_quote: quote,
    p_kind: e.kind, p_body: e.body, p_visibility: e.visibility, p_visible_to: e.visibleTo });
export const annotateText = (seat: string, version: string, at: { start: number; quote: string }, e: { kind: EntryKind; body: string; visibility: Visibility; visibleTo: string[] }) =>
  rpc<string>('connect_annotate_text', { p_seat: seat, p_version: version, p_start: at.start, p_quote: at.quote,
    p_kind: e.kind, p_body: e.body, p_visibility: e.visibility, p_visible_to: e.visibleTo });
export const resolve = (seat: string, entry: string, resolved: boolean) => rpc('connect_resolve', { p_seat: seat, p_entry: entry, p_resolved: resolved });

/** The file itself, for showing on screen. Storage applies the same participant check as for a download link. */
export async function fetchFile(path: string): Promise<Result<Blob>> {
  const { data, error } = await supabase().storage.from(BUCKET).download(path);
  return error || !data ? { ok: false, error: 'That file is no longer available to you.' } : { ok: true, data };
}

export interface MailState { state: 'none' | 'pending' | 'sending' | 'sent' | 'failed' | 'suppressed'; sent_at: string | null; reason: string | null; expires_at: string; expired: boolean }
