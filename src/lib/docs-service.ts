/* Server-backed documents (Stage 3). Pure async functions: no React, no local store.
   Every call goes through a database function that checks permission, clearance and
   tenancy; row-level security decides what can be read. The client never decides
   who may see a document, it only displays what the server returned. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { CommentItem, DocCategory, DocShare, DocumentRecord, MinuteEntry, MinuteKind, Retention, SecurityLevel, User } from './types';

const BUCKET = 'org-documents';

const fail = <T = undefined>(e: unknown, fallback = 'Something went wrong. Please try again.'): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: docError(m) ?? friendly(m) ?? fallback, code: (e as { code?: string } | null)?.code };
};

/** Plain-language versions of the messages the document functions raise. */
export function docError(m?: string): string | undefined {
  if (!m) return undefined;
  const s = m.toLowerCase();
  if (s.includes('changed by someone else')) return 'Someone else changed this document while you were working. Reload it and try again.';
  if (s.includes('locked by another')) return 'Another officer holds the edit lock on this document.';
  if (s.includes('not cleared')) return 'That is above your clearance level.';
  if (s.includes('storage limit')) return 'Your plan has no storage left. Remove files or upgrade the plan.';
  if (s.includes('storage is not included')) return 'Storage is not included in your current plan.';
  if (s.includes('file type is not accepted')) return 'That file type is not accepted.';
  if (s.includes('limited to 50 mb')) return 'Files are limited to 50 MB.';
  if (s.includes('document not found')) return 'That document is not available to you.';
  if (s.includes('waiting for approval')) return 'This document is waiting for approval, so it cannot be revised. Withdraw the approval request first.';
  if (s.includes('legal hold')) return 'This document is under legal hold.';
  if (s.includes('archived')) return 'An archived document cannot be changed. Restore it first.';
  if (s.includes('already shared')) return 'It is already shared with them.';
  if (s.includes('has not been uploaded')) return 'The upload did not complete. Try again.';
  if (s.includes('does not match')) return 'The upload was incomplete. Try again.';
  if (s.includes('only the officer holding')) return 'Only the officer holding the document can respond or return it.';
  if (s.includes('choose the officer') || s.includes('different officer')) return 'Choose a different officer to send this to.';
  if (s.includes('not an active member cleared')) return 'That officer is not cleared for this document.';
  if (s.includes('append-only') || s.includes('immutable')) return 'That record cannot be changed.';
  return undefined;
}

export async function sha256Hex(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ── mapping ── */
type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const kb = (bytes: unknown) => Math.max(1, Math.round(Number(bytes ?? 0) / 1024));

export interface ServerDoc extends DocumentRecord {
  rowVersion: number;
  currentVersionId?: string;
  versionIds: Record<string, string>;   // version label -> version id (for downloads)
  legalHold: boolean;
}

function mapDoc(r: Row, names: Map<string, User>): ServerDoc {
  const versions = ((r.document_versions as Row[]) ?? []).filter((v) => v.state === 'stored').sort((a, b) => Number(a.version_no) - Number(b.version_no));
  const cur = versions[versions.length - 1];
  const who = (id: unknown) => names.get(s(id));
  const minutes: MinuteEntry[] = ((r.document_minutes as Row[]) ?? [])
    .sort((a, b) => s(a.created_at).localeCompare(s(b.created_at)))
    .map((m) => ({
      id: s(m.id), kind: s(m.kind) as MinuteKind, authorId: s(m.author_id), authorName: who(m.author_id)?.name ?? 'Former officer',
      authorTitle: who(m.author_id)?.title ?? '', toUserId: m.to_user_id ? s(m.to_user_id) : undefined, toUserName: who(m.to_user_id)?.name,
      text: s(m.text), dueDate: m.due_date ? s(m.due_date) : undefined, urgent: m.urgent ? true : undefined, at: s(m.created_at),
    }));
  const shares: DocShare[] = ((r.document_shares as Row[]) ?? []).filter((x) => !x.revoked_at).map((x) => ({
    id: s(x.id), userId: x.user_id ? s(x.user_id) : undefined, departmentId: x.department_id ? s(x.department_id) : undefined,
    name: x.user_id ? who(x.user_id)?.name ?? 'Officer' : 'Department', grantedBy: who(x.granted_by)?.name ?? '', at: s(x.created_at),
  }));
  const locked = r.locked_by && r.lock_expires_at && new Date(s(r.lock_expires_at)) > new Date();
  return {
    id: s(r.id), orgId: s(r.org_id), fileNumber: s(r.file_number), title: s(r.title), category: s(r.category) as DocCategory,
    departmentId: r.department_id ? s(r.department_id) : undefined, ownerId: s(r.owner_id), matterId: r.matter_id ? s(r.matter_id) : undefined,
    routeToUserId: r.route_to ? s(r.route_to) : undefined, security: s(r.security) as SecurityLevel,
    status: s(r.status) as DocumentRecord['status'], fileName: cur ? s(cur.file_name) : '', storageKey: cur?.storage_path ? s(cur.storage_path) : undefined,
    sizeKb: cur ? kb(cur.size_bytes) : 0, mime: cur ? s(cur.mime) : 'text/plain',
    versions: versions.map((v) => ({ version: s(v.label), authorId: s(v.author_id), at: s(v.created_at), note: s(v.note), fileName: s(v.file_name), sizeKb: kb(v.size_bytes) })),
    body: s(r.body_text) || undefined, ocr: !!r.ocr, retention: s(r.retention) as Retention, archived: r.status === 'Archived',
    createdAt: s(r.created_at), updatedAt: s(r.updated_at), tags: (r.tags as string[]) ?? [], shares,
    lock: locked ? { userId: s(r.locked_by), userName: who(r.locked_by)?.name ?? 'Another officer', at: s(r.lock_expires_at) } : null,
    minutes, rowVersion: Number(r.row_version ?? 1), currentVersionId: cur ? s(cur.id) : undefined,
    versionIds: Object.fromEntries(versions.map((v) => [s(v.label), s(v.id)])), legalHold: !!r.legal_hold,
  };
}

const SELECT = '*, document_versions(id,version_no,label,state,storage_path,file_name,mime,size_bytes,note,author_id,created_at), document_minutes(*), document_shares(*)';

export async function listDocuments(orgId: string, staff: User[]): Promise<Result<ServerDoc[]>> {
  const { data, error } = await supabase().from('documents').select(SELECT).eq('org_id', orgId).is('deleted_at', null)
    .order('updated_at', { ascending: false }).limit(500);
  if (error) return fail(error);
  const names = new Map(staff.map((u) => [u.id, u]));
  return { ok: true, data: (data as Row[]).map((r) => mapDoc(r, names)) };
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

/** Uploads the bytes to the private bucket at the server-minted path, then confirms with size and SHA-256. */
async function uploadAndConfirm(versionId: string, path: string, file: File): Promise<Result> {
  const sha = await sha256Hex(file);
  const up = await supabase().storage.from(BUCKET).upload(path, file, { contentType: mimeFor(file) || 'application/octet-stream', upsert: false });
  if (up.error) return fail(up.error, 'The file could not be uploaded. Check your connection and try again.');
  const c = await rpc('confirm_document_version', { p_version: versionId, p_size: file.size, p_sha256: sha });
  return c.ok ? { ok: true } : { ok: false, error: c.error, code: c.code };
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', rtf: 'application/rtf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', tif: 'image/tiff', tiff: 'image/tiff', webp: 'image/webp', zip: 'application/zip',
};
/** Browsers sometimes report no type; fall back to the extension. The server still checks the list. */
export const mimeFor = (f: File) => (f.type && f.type !== 'application/octet-stream' ? f.type : MIME_BY_EXT[(f.name.split('.').pop() ?? '').toLowerCase()] ?? f.type);

export interface NewDoc {
  title: string; category: DocCategory; departmentId?: string; security: SecurityLevel; body?: string; tags?: string[];
  file?: File; mime?: string;
}

export async function createDocument(orgId: string, d: NewDoc): Promise<Result<{ id: string; fileNumber: string }>> {
  const f = d.file;
  const r = await rpc<{ document_id: string; version_id: string; file_number: string; storage_path: string | null }[]>('create_document', {
    p_org: orgId, p_title: d.title, p_category: d.category, p_department: d.departmentId ?? null, p_security: d.security,
    p_file_name: f?.name ?? null, p_mime: f ? (d.mime ?? mimeFor(f)) : null, p_size: f?.size ?? 0, p_has_file: !!f, p_body: d.body ?? '', p_tags: d.tags ?? [],
  });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The document could not be created.', code: r.code };
  const row = r.data[0];
  if (f && row.storage_path) {
    const u = await uploadAndConfirm(row.version_id, row.storage_path, f);
    if (!u.ok) return { ok: false, error: `${u.error} The record ${row.file_number} was registered without its file.`, code: u.code };
  }
  return { ok: true, data: { id: row.document_id, fileNumber: row.file_number } };
}

export async function addVersion(doc: ServerDoc, note: string, file?: File, body?: string): Promise<Result> {
  const r = await rpc<{ version_id: string; storage_path: string | null }[]>('add_document_version', {
    p_doc: doc.id, p_expected: doc.rowVersion, p_note: note, p_kind: 'working', p_file_name: file?.name ?? null,
    p_mime: file ? mimeFor(file) : null, p_size: file?.size ?? 0, p_has_file: !!file, p_body: body ?? null,
  });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error, code: r.code };
  const row = r.data[0];
  if (file && row.storage_path) return uploadAndConfirm(row.version_id, row.storage_path, file);
  return { ok: true };
}

export const restoreVersion = (doc: ServerDoc, label: string) => {
  const n = Object.keys(doc.versionIds).indexOf(label) + 1;
  return rpc('restore_document_version', { p_doc: doc.id, p_version_no: n, p_expected: doc.rowVersion });
};

export const updateMeta = (doc: ServerDoc, p: { title?: string; category?: DocCategory; departmentId?: string | null; security?: SecurityLevel; tags?: string[]; retention?: Retention }) =>
  rpc('update_document_meta', {
    p_doc: doc.id, p_expected: doc.rowVersion, p_title: p.title ?? null, p_category: p.category ?? null,
    p_department: p.departmentId ?? null, p_clear_department: p.departmentId === null, p_security: p.security ?? null,
    p_tags: p.tags ?? null, p_retention: p.retention ?? null,
  });

export const lock = (id: string) => rpc('lock_document', { p_doc: id });
export const unlock = (id: string) => rpc('unlock_document', { p_doc: id, p_force: false });
export const share = (id: string, userId?: string, departmentId?: string) => rpc('share_document', { p_doc: id, p_user: userId ?? null, p_department: departmentId ?? null });
export const unshare = (shareId: string) => rpc('revoke_document_share', { p_share: shareId });
export const archive = (id: string, on = true) => rpc('archive_document', { p_doc: id, p_archive: on });
export const remove = (id: string) => rpc('delete_document', { p_doc: id });
export const comment = (id: string, text: string) => rpc('comment_document', { p_doc: id, p_text: text });
export const replyToComment = (commentId: string, text: string) => rpc('reply_document_comment', { p_comment: commentId, p_text: text });

export const minute = (id: string, m: { kind: MinuteKind; text: string; toUserId?: string; dueDate?: string; urgent?: boolean }) =>
  rpc('minute_document', { p_doc: id, p_kind: m.kind, p_text: m.text, p_to_user: m.toUserId ?? null, p_due: m.dueDate || null, p_urgent: !!m.urgent });

export interface SearchHit { id: string; fileNumber: string; title: string; category: string; security: string; status: string; snippet: string; updatedAt: string }
export async function search(orgId: string, q: string): Promise<Result<SearchHit[]>> {
  const r = await rpc<Row[]>('search_documents', { p_org: orgId, p_query: q, p_limit: 25, p_offset: 0 });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: (r.data ?? []).map((x) => ({ id: s(x.id), fileNumber: s(x.file_number), title: s(x.title), category: s(x.category), security: s(x.security), status: s(x.status), snippet: s(x.snippet), updatedAt: s(x.updated_at) })) };
}

/** Records the download in the audit trail, then asks storage for a short-lived link. */
export async function downloadUrl(versionId: string): Promise<Result<{ url: string; fileName: string }>> {
  const p = await rpc<{ storage_path: string; file_name: string }[]>('document_download_path', { p_version: versionId });
  if (!p.ok || !p.data?.[0]) return { ok: false, error: p.error, code: p.code };
  const { storage_path, file_name } = p.data[0];
  const { data, error } = await supabase().storage.from(BUCKET).createSignedUrl(storage_path, 60, { download: file_name });
  if (error || !data) return fail(error, 'The download link could not be created.');
  return { ok: true, data: { url: data.signedUrl, fileName: file_name } };
}

export async function listComments(orgId: string): Promise<Result<CommentItem[]>> {
  const { data, error } = await supabase().from('document_comments').select('*')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((c) => ({ id: s(c.id), orgId: s(c.org_id), targetType: 'document' as const, targetId: s(c.document_id), userId: s(c.author_id), text: s(c.text), at: s(c.created_at), parentId: c.parent_id ? s(c.parent_id) : undefined })) };
}
