/* Cloud storage connections (Stage 7B). Pure async functions. Connection records and permissions live in the
   database; secrets and every call to a provider go through the storage-connector Edge Function, so the browser
   never holds a provider credential after the person has typed it once. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import { PROVIDERS, providerDef, type ProviderDef, type RemoteFile } from '../../supabase/functions/_shared/connectors';

export { PROVIDERS, providerDef };
export type { ProviderDef, RemoteFile };

export interface Connection {
  id: string; scope: 'organisation' | 'personal'; provider: string; label: string; config: Record<string, string>;
  status: 'Pending' | 'Connected' | 'Needs attention'; lastCheckedAt?: string; lastError?: string; createdBy: string;
}
export interface StoragePolicy { allowOrganisation: boolean; allowPersonal: boolean }

const fail = <T = undefined>(e: unknown, fallback = 'Something went wrong. Please try again.'): Result<T> => {
  const m = (e as { message?: string } | null)?.message ?? '';
  const s = m.toLowerCase();
  const plain =
    s.includes('only an administrator') ? 'Only an administrator can connect organisation storage.' :
    s.includes('already exists') ? 'A connection with that name already exists. Choose another name.' :
    s.includes('switched off') ? 'Your organisation has switched this kind of cloud storage off.' :
    s.includes('give the connection a name') ? 'Give the connection a name.' :
    s.includes('invalid setting') ? 'One of the settings is not valid.' : undefined;
  return { ok: false, error: plain ?? friendly(m) ?? fallback, code: (e as { code?: string } | null)?.code };
};

export async function listConnections(orgId: string): Promise<Result<Connection[]>> {
  const { data, error } = await supabase().from('storage_connections')
    .select('id, scope, provider_key, label, config, status, last_checked_at, last_error, created_by').eq('org_id', orgId).order('created_at');
  if (error) return fail(error);
  return { ok: true, data: (data ?? []).map((r) => ({
    id: r.id, scope: r.scope, provider: r.provider_key, label: r.label, config: (r.config ?? {}) as Record<string, string>, status: r.status,
    lastCheckedAt: r.last_checked_at ?? undefined, lastError: r.last_error ?? undefined, createdBy: r.created_by,
  })) };
}

export async function getPolicy(orgId: string): Promise<StoragePolicy> {
  const { data } = await supabase().from('org_storage_policy').select('allow_organisation, allow_personal').eq('org_id', orgId).maybeSingle();
  return { allowOrganisation: data?.allow_organisation ?? true, allowPersonal: data?.allow_personal ?? true };
}
export async function setPolicy(orgId: string, p: StoragePolicy): Promise<Result> {
  const { error } = await supabase().rpc('set_storage_policy', { p_org: orgId, p_allow_org: p.allowOrganisation, p_allow_personal: p.allowPersonal });
  return error ? fail(error) : { ok: true };
}

export async function createConnection(orgId: string, scope: Connection['scope'], provider: string, label: string, config: Record<string, string>): Promise<Result<string>> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(config)) if (v.trim()) clean[k] = v.trim();
  const { data, error } = await supabase().rpc('create_storage_connection', { p_org: orgId, p_scope: scope, p_provider: provider, p_label: label, p_config: clean });
  return error ? fail(error) : { ok: true, data: data as string };
}
export async function removeConnection(id: string): Promise<Result> {
  const { error } = await supabase().rpc('remove_storage_connection', { p_id: id });
  return error ? fail(error) : { ok: true };
}

/** Calls the Edge Function. Its own plain-language error text is passed through. */
async function call<T>(action: string, connectionId: string, extra: Record<string, unknown> = {}): Promise<Result<T>> {
  const { data, error } = await supabase().functions.invoke('storage-connector', { body: { action, connection_id: connectionId, ...extra } });
  if (error) {
    let msg: string | undefined; let code: string | undefined;
    try { const b = await (error as unknown as { context?: Response }).context?.json(); msg = b?.error; code = b?.code; } catch { /* not JSON */ }
    return { ok: false, error: msg ?? 'The cloud storage service could not be reached. Try again in a moment.', code };
  }
  return { ok: true, data: data as T };
}

export const saveCredentials = (id: string, secret: Record<string, string>) => call('connect', id, { secret });
export const testConnection = (id: string) => call('test', id);
export const disconnect = (id: string) => call('disconnect', id);
export const listRemote = (id: string) => call<{ files: RemoteFile[] }>('list', id);
export async function beginSignIn(id: string): Promise<Result<{ url: string }>> { return call<{ url: string }>('oauth_begin', id); }

const toB64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

export async function copyToCloud(connectionId: string, documentId: string, blob: Blob, name: string, openAsGoogleDoc: boolean): Promise<Result<{ file: { id: string; url?: string; name: string } }>> {
  if (blob.size > 15 * 1024 * 1024) return { ok: false, error: 'This file is larger than the 15 MB limit for cloud copies.' };
  const data = toB64(new Uint8Array(await blob.arrayBuffer()));
  return call('put', connectionId, { document_id: documentId, name, mime: blob.type || 'application/octet-stream', data, open_as_google_doc: openAsGoogleDoc });
}
export async function fetchFromCloud(connectionId: string, documentId: string, fileId: string, name: string): Promise<Result<File>> {
  const r = await call<{ name: string; mime: string; data: string }>('get', connectionId, { document_id: documentId, file_id: fileId, name });
  if (!r.ok || !r.data) return { ok: false, error: r.error, code: r.code };
  const bin = atob(r.data.data); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { ok: true, data: new File([u], r.data.name, { type: r.data.mime }) };
}
