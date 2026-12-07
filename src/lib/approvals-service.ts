/* Server-backed approvals and approval delegation (Stage 4C). Pure async functions: no React, no local store.
   Approved is set only by the database when the last step is approved. The client never writes a status. */
import { supabase } from './supabase';
import { friendly, legacyRole, type Result } from './identity';
import type { ApprovalRecord, ApprovalState, ApprovalStep } from './types';

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function approvalError(m?: string): string | undefined {
  if (!m) return undefined;
  const t = m.toLowerCase();
  if (t.includes('changed by someone else') || t.includes('already been decided')) return 'This approval was changed by someone else. It has been reloaded, so please check it and try again.';
  if (t.includes('your own request')) return 'You cannot decide an approval you requested yourself. Another approver must do it.';
  if (t.includes('not yours to decide') || t.includes('not allowed')) return 'This step is not yours to decide.';
  if (t.includes('only a draft')) return 'Only a draft can be sent for approval. This document is already in review or has been decided.';
  if (t.includes('nobody in this organisation can approve')) return 'Nobody in this organisation holds approval authority yet. An administrator needs to give the Executive or Admin role approval rights.';
  if (t.includes('nobody holding that role')) return 'Nobody holding that role can approve documents, so the chain cannot be built.';
  if (t.includes('at most five')) return 'An approval chain can have at most five steps.';
  if (t.includes('only once')) return 'A role can appear only once in a chain.';
  if (t.includes('say why')) return 'Please give a reason for rejecting or asking for changes.';
  if (t.includes('deadline must be in the future')) return 'The deadline must be in the future.';
  if (t.includes('only someone who can approve')) return 'Only someone who can approve documents can delegate that authority.';
  if (t.includes('cannot delegate to yourself')) return 'You cannot delegate to yourself.';
  if (t.includes('between 1 and 90 days')) return 'A delegation lasts between 1 and 90 days.';
  if (t.includes('not an active member')) return 'That person is not an active member of this organisation.';
  if (t.includes('document not found') || t.includes('approval not found') || t.includes('delegation not found')) return 'That record is not available to you.';
  return undefined;
}

const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: approvalError(m) ?? friendly(m) ?? 'Something went wrong. Please try again.', code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

const titleCase = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export interface MyAuthority { roleKey: string; onBehalfOf: string }

/** The approval roles I can act for right now (my own, plus any covered by a live delegation). */
export async function myAuthority(orgId: string): Promise<Result<MyAuthority[]>> {
  const r = await rpc<Row[]>('my_approval_roles', { p_org: orgId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, data: (r.data ?? []).map((x) => ({ roleKey: s(x.role_key), onBehalfOf: s(x.on_behalf_of) })) };
}

export async function listApprovals(orgId: string, me: string, authority: MyAuthority[]): Promise<Result<ApprovalRecord[]>> {
  const { data, error } = await supabase().from('approval_requests')
    .select('id,org_id,ref,document_id,document_version,title,requested_by,status,current_step,due_at,decided_at,row_version,created_at,approval_steps(step_no,role_key,state,decided_by,on_behalf_of,decided_at,comment)')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(500);
  if (error) return fail(error);
  const byRole = new Map(authority.map((a) => [a.roleKey, a.onBehalfOf]));
  return { ok: true, data: (data as Row[]).map((r) => {
    const steps = ((r.approval_steps as Row[] | null) ?? []).slice().sort((a, b) => Number(a.step_no) - Number(b.step_no));
    const chain: ApprovalStep[] = steps.map((x) => ({
      role: legacyRole(s(x.role_key)), roleKey: s(x.role_key), roleLabel: titleCase(s(x.role_key)),
      userId: o(x.decided_by), onBehalfOf: o(x.on_behalf_of), state: s(x.state) as ApprovalState, decidedAt: o(x.decided_at), comment: o(x.comment),
    }));
    const overall = s(r.status) as ApprovalState;
    const cur = chain[Number(r.current_step ?? 0)];
    const cov = overall === 'Pending' && cur ? byRole.get(cur.roleKey ?? '') : undefined;
    const covering = cov && s(r.requested_by) !== me && s(r.requested_by) !== cov ? cov : undefined;
    return {
      id: s(r.id), orgId: s(r.org_id), ref: s(r.ref), recordType: 'document' as const, recordId: s(r.document_id), documentVersion: Number(r.document_version ?? 0),
      title: s(r.title), requestedById: s(r.requested_by), chain, currentStep: Number(r.current_step ?? 0), overall: (overall === ('Cancelled' as string) ? 'Rejected' : overall) as ApprovalState,
      cancelled: s(r.status) === 'Cancelled', dueAt: o(r.due_at), createdAt: s(r.created_at), rowVersion: Number(r.row_version ?? 1),
      mine: !!covering, actingFor: covering && covering !== me ? covering : undefined,
    };
  }) };
}

export async function requestApproval(docId: string, chain?: string[], due?: string): Promise<Result<{ id: string; ref: string }>> {
  const r = await rpc<Row[]>('request_approval', { p_doc: docId, p_chain: chain?.length ? chain : null, p_due: due ?? null });
  if (!r.ok || !r.data?.[0]) return { ok: false, error: r.error ?? 'The approval could not be requested.', code: r.code };
  return { ok: true, data: { id: s(r.data[0].request_id), ref: s(r.data[0].ref) } };
}

export const decide = (a: ApprovalRecord, decision: Exclude<ApprovalState, 'Pending'>, comment?: string) =>
  rpc<number>('decide_approval', { p_request: a.id, p_expected: a.rowVersion ?? 1, p_decision: decision, p_comment: comment ?? null });
export const cancel = (id: string) => rpc('cancel_approval', { p_request: id });

/* ── delegation ── */
export interface ServerDelegation { id: string; delegatorId: string; delegateId: string; roleKey: string; startsAt: string; expiresAt: string; reason: string; revokedAt?: string }

export async function listDelegations(orgId: string): Promise<Result<ServerDelegation[]>> {
  const { data, error } = await supabase().from('approval_delegations')
    .select('id,delegator_id,delegate_id,role_key,starts_at,expires_at,reason,revoked_at').eq('org_id', orgId).order('created_at', { ascending: false }).limit(200);
  if (error) return fail(error);
  return { ok: true, data: (data as Row[]).map((d) => ({ id: s(d.id), delegatorId: s(d.delegator_id), delegateId: s(d.delegate_id), roleKey: s(d.role_key), startsAt: s(d.starts_at), expiresAt: s(d.expires_at), reason: s(d.reason), revokedAt: o(d.revoked_at) })) };
}
export const createDelegation = (orgId: string, delegateId: string, days: number, reason: string) =>
  rpc<string>('create_approval_delegation', { p_org: orgId, p_delegate: delegateId, p_days: days, p_reason: reason });
export const revokeDelegation = (id: string) => rpc('revoke_approval_delegation', { p_id: id });
