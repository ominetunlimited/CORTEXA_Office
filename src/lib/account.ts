/* Account lifecycle: back up your data, deactivate, delete. Everything that matters is decided by the database
   (see migration 20261227090000_account_lifecycle.sql). This file only calls it and words the result. */
import { supabase, throwawayClient } from './supabase';
import { friendly, type Result } from './identity';

export interface AccountStatus {
  status: 'active' | 'deactivated' | 'deletion_pending' | 'deleted';
  deactivated_at: string | null;
  deletion_requested_at: string | null;
  deletion_due_at: string | null;
  grace_days: number;
  blockers: { org_id: string; org_name: string }[];
  open_tasks: number;
  owned_documents: number;
  active_delegations: number;
  last_export_at: string | null;
}

const bad = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message ?? '';
  const s = m.toLowerCase();
  let msg = friendly(m);
  if (s.includes('confirm your password')) msg = 'Your password could not be confirmed. Check it and try again.';
  else if (s.includes('only administrator')) msg = 'You are the only owner or administrator of an organisation. Make someone else an owner or administrator first, then try again.';
  else if (s.includes('already scheduled')) msg = 'Deletion is already scheduled for this account.';
  else if (s.includes('not active')) msg = 'This account is not active.';
  else if (s.includes('not deactivated')) msg = 'This account is not deactivated.';
  else if (s.includes('no deletion is pending')) msg = 'No deletion is pending for this account.';
  return { ok: false, error: msg ?? 'Something went wrong. Please try again.' };
};

export async function myAccountStatus(): Promise<Result<AccountStatus>> {
  const { data, error } = await supabase().rpc('my_account_status');
  return error ? bad(error) : { ok: true, data: data as AccountStatus };
}

export async function exportMyData(): Promise<Result<unknown>> {
  const { data, error } = await supabase().rpc('export_my_data');
  return error ? bad(error) : { ok: true, data };
}

/** Confirm the password on a separate, non-persistent client, then run the action with that fresh sign-in.
 *  The person's real session is never replaced, and the temporary one is closed on this device only. */
async function withFreshSignIn<T>(email: string, password: string, run: (c: ReturnType<typeof throwawayClient>) => PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<Result<T>> {
  const c = throwawayClient();
  try {
    const { error: e1 } = await c.auth.signInWithPassword({ email, password });
    if (e1) return { ok: false, error: friendly(e1.message) ?? 'Your password could not be confirmed.' };
    const { data, error } = await run(c);
    return error ? bad(error) : { ok: true, data: data as T };
  } catch (e) { return bad(e); }
  finally { try { await c.auth.signOut({ scope: 'local' }); } catch { /* ignore */ } }
}

export const deactivateAccount = (email: string, password: string) =>
  withFreshSignIn<null>(email, password, (c) => c.rpc('deactivate_my_account'));
export const requestDeletion = (email: string, password: string) =>
  withFreshSignIn<string>(email, password, (c) => c.rpc('request_account_deletion'));

export async function reactivateAccount(): Promise<Result> {
  const { error } = await supabase().rpc('reactivate_my_account');
  return error ? bad(error) : { ok: true };
}
export async function cancelDeletion(): Promise<Result> {
  const { error } = await supabase().rpc('cancel_account_deletion');
  return error ? bad(error) : { ok: true };
}

/** Save the export as a file the person keeps. */
export function downloadJson(data: unknown, name: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
