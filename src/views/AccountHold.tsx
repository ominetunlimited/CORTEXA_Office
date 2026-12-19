import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { BrandHorizontalAuto } from '../components/brand';
import { Spinner, Alert } from '../components/authbits';
import { AccountHelp } from '../components/AccountLifecycle';
import * as acct from '../lib/account';
import { fmtDateTime } from '../lib/utils';

/* Shown instead of a workspace when the person has deactivated their account or asked for it to be deleted. */
export function AccountHold() {
  const { authState, logout, recheckWorkspace } = useStore();
  const st = authState.account;
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { document.title = 'Your account | CORTEXA Office'; }, []);
  if (!st) return null;
  const deleting = st.status === 'deletion_pending';
  const restore = async () => {
    setBusy(true); setErr('');
    const r = deleting ? await acct.cancelDeletion() : await acct.reactivateAccount();
    if (!r.ok) { setBusy(false); setErr(r.error ?? 'Could not restore the account.'); return; }
    await recheckWorkspace();
    setBusy(false);
  };
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-5">
      <main id="main-content" tabIndex={-1} className="w-full max-w-[560px] bg-card border border-line rounded-3xl shadow-xl p-7 md:p-9 outline-none">
        <BrandHorizontalAuto height={30} />
        <h1 className="font-display font-extrabold text-[24px] tracking-[-0.03em] mt-6 mb-1.5">
          {deleting ? 'Your account is scheduled for deletion.' : 'Your account is deactivated.'}
        </h1>
        <p className="text-[13px] text-ink-soft mb-4">
          {deleting
            ? <>It will be erased on <b>{st.deletion_due_at ? fmtDateTime(st.deletion_due_at) : 'the scheduled date'}</b>. Until then you can cancel and everything returns as it was. After that, it cannot be recovered.</>
            : <>Nothing has been erased. Reactivate to return to your workspaces exactly as you left them.</>}
        </p>
        {err && <div className="mb-3"><Alert>{err}</Alert></div>}
        <button className="btn-primary w-full" onClick={restore} disabled={busy}>
          {busy ? <><Spinner /> Working…</> : deleting ? 'Cancel deletion and restore my account' : 'Reactivate my account'}
        </button>
        <div className="mt-6"><AccountHelp graceDays={st.grace_days} /></div>
        <button className="btn-ghost btn-sm mt-5" onClick={() => logout()}>Sign out</button>
      </main>
    </div>
  );
}
