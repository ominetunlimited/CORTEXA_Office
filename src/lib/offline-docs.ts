/* Stage 9B: offline copies of server-stored documents, governed by the organisation's offline policy.
   The server decides whether a copy may be taken (offline_copy_path applies the normal download check and then the
   policy). The device then keeps the file sealed in the vault until it expires or is removed. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import { docError, sha256Hex } from './docs-service';
import { vaultOpen, vaultRemove, vaultSave, vaultTotalBytes, vaultList, vaultAvailable, type VaultMeta } from './vault';

const BUCKET = 'org-documents';
export type SecurityName = 'Public' | 'Internal' | 'Confidential' | 'Highly Confidential';
export interface OfflinePolicy { enabled: boolean; maxSecurity: SecurityName; maxFileMb: number; maxTotalMb: number; expiryDays: number }
export const DEFAULT_POLICY: OfflinePolicy = { enabled: true, maxSecurity: 'Internal', maxFileMb: 25, maxTotalMb: 200, expiryDays: 14 };
const RANK: Record<string, number> = { Public: 0, Internal: 1, Confidential: 2, 'Highly Confidential': 3 };
export const securityRank = (s: string) => RANK[s] ?? 99;

const why = (e: unknown, fb: string) => { const m = (e as { message?: string } | null)?.message; return docError(m) ?? friendly(m) ?? fb; };

export async function getPolicy(orgId: string): Promise<Result<OfflinePolicy>> {
  const { data, error } = await supabase().rpc('offline_policy', { p_org: orgId });
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (error || !r) return { ok: false, error: why(error, 'The offline policy could not be loaded.') };
  return { ok: true, data: { enabled: !!r.enabled, maxSecurity: String(r.max_security) as SecurityName, maxFileMb: Number(r.max_file_mb), maxTotalMb: Number(r.max_total_mb), expiryDays: Number(r.expiry_days) } };
}

export async function setPolicy(orgId: string, p: OfflinePolicy): Promise<Result> {
  const { error } = await supabase().rpc('set_offline_policy', { p_org: orgId, p_enabled: p.enabled, p_max_security: p.maxSecurity, p_max_file_mb: p.maxFileMb, p_max_total_mb: p.maxTotalMb, p_expiry_days: p.expiryDays });
  return error ? { ok: false, error: why(error, 'The policy could not be saved.') } : { ok: true };
}

/** Takes a policy-checked copy of one stored version and seals it on this device. */
export async function takeCopy(userId: string, orgId: string, versionId: string): Promise<Result<VaultMeta>> {
  if (!vaultAvailable()) return { ok: false, error: 'This browser cannot keep encrypted offline copies.' };
  const { data, error } = await supabase().rpc('offline_copy_path', { p_version: versionId });
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (error || !r) return { ok: false, error: why(error, 'An offline copy could not be prepared.') };
  const size = Number(r.size_bytes ?? 0);
  const used = await vaultTotalBytes(userId, orgId);
  const existing = (await vaultList(userId, orgId)).find((m) => m.docId === String(r.document_id));
  const net = used - (existing?.sizeBytes ?? 0) + size;
  if (net > Number(r.max_total_mb) * 1048576) return { ok: false, error: `Your organisation allows ${r.max_total_mb} MB of offline files on a device. Remove some copies first.` };
  const signed = await supabase().storage.from(BUCKET).createSignedUrl(String(r.storage_path), 60);
  if (signed.error || !signed.data) return { ok: false, error: why(signed.error, 'The file could not be fetched.') };
  let bytes: ArrayBuffer;
  try { const res = await fetch(signed.data.signedUrl); if (!res.ok) throw new Error('fetch'); bytes = await res.arrayBuffer(); } catch { return { ok: false, error: 'The file could not be downloaded. Check your connection and try again.' }; }
  const sum = await sha256Hex(new Blob([bytes]));
  if (r.sha256 && sum !== String(r.sha256)) return { ok: false, error: 'The downloaded file did not match its checksum, so it was not saved.' };
  const meta: VaultMeta = {
    docId: String(r.document_id), versionId, title: String(r.title), fileNumber: String(r.file_number), fileName: String(r.file_name), mime: String(r.mime ?? 'application/octet-stream'),
    security: String(r.security), versionLabel: String(r.version_label), sizeBytes: bytes.byteLength, sha256: sum, rowVersion: Number(r.row_version),
    savedAt: Date.now(), expiresAt: Date.now() + Number(r.expiry_days) * 86400000,
  };
  return (await vaultSave(userId, orgId, meta, bytes)) ? { ok: true, data: meta } : { ok: false, error: 'The copy could not be stored on this device.' };
}

export async function openCopy(userId: string, orgId: string, docId: string): Promise<{ meta: VaultMeta; blob: Blob } | null> {
  const r = await vaultOpen(userId, orgId, docId);
  return r ? { meta: r.meta, blob: new Blob([r.bytes], { type: r.meta.mime }) } : null;
}
export const dropCopy = (orgId: string, docId: string) => vaultRemove(orgId, docId);

/** Which copies must go now: policy off, level lowered, file too big, or the document is no longer visible to this person.
 *  `visible` is the set of document ids the server just returned; pass null when the list could not be loaded. */
export function copiesToDrop(copies: VaultMeta[], policy: OfflinePolicy | null, visible: Map<string, string> | null): VaultMeta[] {
  return copies.filter((c) => {
    if (policy) {
      if (!policy.enabled) return true;
      if (securityRank(c.security) > securityRank(policy.maxSecurity)) return true;
      if (c.sizeBytes > policy.maxFileMb * 1048576) return true;
    }
    if (visible) {
      if (!visible.has(c.docId)) return true;
      const nowLevel = visible.get(c.docId)!;
      if (securityRank(nowLevel) > securityRank(policy?.maxSecurity ?? c.security)) return true;
    }
    return false;
  });
}
