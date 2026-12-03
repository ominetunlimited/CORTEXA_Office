import React, { useEffect, useState } from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { Spinner } from '../components/authbits';
import * as idn from '../lib/identity';

export interface JoinInvite { email: string; org: string; role: string }

/* Landing page for the emailed invitation link (/join?t=...). It shows who
   invited the person and which role, then sends them to create an account
   with the invited address or to sign in. Joining itself happens after the
   email is verified, on the server, and is bound to that address.          */
export function Join({ token, onCreate, onSignIn, onHome }: {
  token: string; onCreate: (i: JoinInvite) => void; onSignIn: () => void; onHome: () => void;
}) {
  const [state, setState] = useState<'loading' | 'ok' | 'invalid' | 'expired' | 'revoked' | 'accepted' | 'error'>('loading');
  const [inv, setInv] = useState<idn.InvitationPreview | null>(null);

  useEffect(() => {
    let alive = true;
    idn.invitationPreview(token).then((r) => {
      if (!alive) return;
      if (!r.ok) { setState('error'); return; }
      if (!r.data) { setState('invalid'); return; }
      setInv(r.data);
      if (r.data.status === 'revoked') setState('revoked');
      else if (r.data.status === 'accepted') setState('accepted');
      else if (r.data.expired) setState('expired');
      else setState('ok');
    }).catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [token]);

  const bad: Record<string, string> = {
    invalid: 'This invitation link is not valid. It may have been replaced by a newer one. Check your inbox for the latest email, or ask your administrator to resend it.',
    expired: 'This invitation has expired. Ask your administrator to send a new one.',
    revoked: 'This invitation was withdrawn by the organisation.',
    accepted: 'This invitation has already been used. Sign in to open the workspace.',
    error: 'We could not check this invitation right now. Check your connection and try again.',
  };

  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-5">
      <main id="main-content" tabIndex={-1} className="w-full max-w-[480px] bg-card border border-line rounded-3xl shadow-xl p-7 md:p-9 outline-none">
        <BrandHorizontalAuto height={30} />
        {state === 'loading' && <p className="mt-8 flex items-center gap-2 text-[13px] text-ink-soft" role="status"><Spinner /> Checking your invitation…</p>}
        {state === 'ok' && inv && (
          <>
            <p className="mt-7 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0c7fb8]">Invitation</p>
            <h1 className="font-display font-extrabold text-[24px] tracking-[-0.03em] mt-1 mb-2">Join {inv.org_name}</h1>
            <p className="text-[13px] text-ink-soft mb-5">
              You have been invited as <strong className="text-ink">{inv.role_name}</strong>. Create your account with <strong className="text-ink">{inv.email}</strong> and verify it. You will enter the workspace automatically.
            </p>
            <button className="btn-primary w-full" onClick={() => onCreate({ email: inv.email, org: inv.org_name, role: inv.role_name })}>Create my account →</button>
            <button className="btn-ghost w-full mt-2.5" onClick={onSignIn}>I already have an account</button>
          </>
        )}
        {state !== 'loading' && state !== 'ok' && (
          <>
            <h1 className="font-display font-extrabold text-[22px] tracking-[-0.03em] mt-7 mb-2">{state === 'accepted' ? 'Already accepted' : 'Invitation unavailable'}</h1>
            <p className="text-[13px] text-ink-soft mb-5" role="alert">{bad[state]}</p>
            <button className="btn-primary w-full" onClick={state === 'accepted' ? onSignIn : onHome}>{state === 'accepted' ? 'Sign in' : 'Back to welcome'}</button>
          </>
        )}
      </main>
    </div>
  );
}
