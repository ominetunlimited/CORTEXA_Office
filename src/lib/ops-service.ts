/* Server-backed contacts, announcements and assets (Stage 6A). Pure async functions: no React, no local store.
   Every change goes through a database function that checks permission and tenancy and writes the audit trail. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';
import type { Announcement, Asset, AssetStatus, Contact } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function opsError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else')) return 'Someone else changed this while you were working. It has been reloaded, so please check it and try again.';
  if (t.includes('not an active member')) return 'That person is not an active member of this organisation.';
  if (t.includes('already in use')) return 'That asset code is already in use. Leave it blank to have one assigned.';
  if (t.includes('disposed')) return 'A disposed asset cannot be changed.';
  if (t.includes('unknown department')) return 'That department is not part of this organisation.';
  if (t.includes('contact not found') || t.includes('asset not found')) return 'That record is not available to you.';
  if (t.includes('invalid contact')) return 'Check the contact. A name is required, and the email address must be valid.';
  if (t.includes('invalid announcement')) return 'Check the announcement. A title is required, and an expiry date cannot be in the past.';
  if (t.includes('invalid asset')) return 'Check the asset details. A name is required and the cost cannot be negative.';
  if (t.includes('not allowed')) return 'Your role cannot do that. Contacts need document-creation rights, announcements need an administrator or the executive desk, and the asset register belongs to finance and administrators.';
  return undefined;
}
const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: opsError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

export async function listContacts(orgId: string): Promise<Result<Contact[]>> {
  const { data, error } = await supabase().from('contacts').select('*').eq('org_id', orgId).order('name', { ascending: true }).limit(2000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), name: s(r.name), position: s(r.position), organisation: s(r.organisation), email: s(r.email), phone: s(r.phone),
    address: s(r.address), website: s(r.website), notes: s(r.notes), tags: (r.tags as string[] | null) ?? [], rowVersion: Number(r.row_version ?? 1),
  })) };
}
export async function createContact(orgId: string, c: Omit<Contact, 'id' | 'orgId'>): Promise<Result<string>> {
  return rpc<string>('create_contact', { p_org: orgId, p_name: c.name, p_position: c.position ?? '', p_organisation: c.organisation ?? '', p_email: c.email ?? '',
    p_phone: c.phone ?? '', p_address: c.address ?? '', p_website: c.website ?? '', p_notes: c.notes ?? '', p_tags: c.tags ?? [] });
}
export const updateContact = (c: Contact, p: Partial<Contact>) => rpc<number>('update_contact', {
  p_id: c.id, p_expected: c.rowVersion ?? 1, p_name: p.name ?? null, p_position: p.position ?? null, p_organisation: p.organisation ?? null, p_email: p.email ?? null,
  p_phone: p.phone ?? null, p_address: p.address ?? null, p_website: p.website ?? null, p_notes: p.notes ?? null, p_tags: p.tags ?? null,
});

export async function listAnnouncements(orgId: string): Promise<Result<Announcement[]>> {
  const { data, error } = await supabase().from('announcements').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(200);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), title: s(r.title), body: s(r.body), priority: s(r.priority) as Announcement['priority'],
    targetDepartmentId: o(r.target_department_id), expiresAt: o(r.expires_at), createdBy: s(r.created_by), createdAt: s(r.created_at),
  })) };
}
export const publishAnnouncement = (orgId: string, a: Omit<Announcement, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => rpc<string>('publish_announcement', {
  p_org: orgId, p_title: a.title, p_body: a.body ?? '', p_priority: a.priority, p_department: a.targetDepartmentId ?? null, p_expires: a.expiresAt ? a.expiresAt.slice(0, 10) : null,
});

export async function listAssets(orgId: string): Promise<Result<Asset[]>> {
  const { data, error } = await supabase().from('assets').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).limit(2000);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((r) => ({
    id: s(r.id), orgId: s(r.org_id), assetCode: s(r.asset_code), name: s(r.name), category: s(r.category), serial: o(r.serial), purchaseDate: o(r.purchase_date),
    cost: r.cost === null || r.cost === undefined ? undefined : Number(r.cost), condition: o(r.condition), assignedToId: o(r.assigned_to), departmentId: o(r.department_id),
    location: o(r.location), status: s(r.status) as AssetStatus, createdAt: s(r.created_at), rowVersion: Number(r.row_version ?? 1),
  })) };
}
export async function registerAsset(orgId: string, a: Partial<Asset> & Pick<Asset, 'name' | 'category'>): Promise<Result<{ id: string; assetCode: string }>> {
  const r = await rpc<Row[]>('register_asset', { p_org: orgId, p_name: a.name, p_category: a.category, p_serial: a.serial ?? null, p_purchase_date: a.purchaseDate ?? null,
    p_cost: a.cost ?? null, p_condition: a.condition ?? null, p_department: a.departmentId ?? null, p_location: a.location ?? null, p_asset_code: a.assetCode ?? null });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The asset could not be registered.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].asset_id), assetCode: s(r.data[0].asset_code) } };
}
export const setAssetStatus = (a: Asset, status: AssetStatus, assignee?: string) =>
  rpc<number>('set_asset_status', { p_id: a.id, p_expected: a.rowVersion ?? 1, p_status: status, p_assignee: assignee ?? null });
