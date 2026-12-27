import { useState } from 'react';
import { checkPassword } from '../lib/security';
import { completePasswordReset, cancelPasswordReset } from '../lib/identity';
import { clearRecovery, type RecoveryState } from '../lib/recovery';
import { Alert, PasswordField, PasswordMeter, Spinner } from '../components/authbits';
import { Field } from '../components/ui';

const home = () => { clearRecovery(); window.location.replace('/'); };

/* Shown when someone arrives from a password-reset email. Nothing else in the app is reachable from here. */
export function NewPassword({ state }: { state: Exclude<RecoveryState, null> }) {
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const rule = checkPassword(pwd);
    if (!rule.ok) { setErr(rule.reason ?? 'Choose a stronger password.'); return; }
    if (pwd !== pwd2) { setErr('Passwords do not match.'); return; }
    setErr(''); setBusy(true);
    const r = await completePasswordReset(pwd);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The password could not be changed.'); return; }
    clearRecovery();
    setDone(true);
  };
  const cancel = async () => { setBusy(true); await cancelPasswordReset(); home(); };

  return (
    <main className="min-h-screen grid place-items-center bg-paper px-5">
      <div className="w-full max-w-sm">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Account recovery</p>
        <h1 className="font-display font-extrabold text-[28px] text-ink tracking-[-0.04em] mt-2">{state === 'expired' ? 'That link has expired.' : 'Choose a new password.'}</h1>
        {state === 'expired' ? (
          <div className="mt-4 space-y-3">
            <p className="text-[13px] text-ink-soft">Email links work once and for a limited time. Go to sign in and ask for a new one.</p>
            <button type="button" className="btn-primary w-full" onClick={home}>Go to sign in</button>
          </div>
        ) : done ? (
          <div className="mt-4 space-y-3">
            <Alert kind="success">Your password has been changed. Sign in with the new one.</Alert>
            <button type="button" className="btn-primary w-full" onClick={home}>Go to sign in</button>
          </div>
        ) : (
          <form className="space-y-3.5 mt-4" onSubmit={save} noValidate>
            {err && <Alert>{err}</Alert>}
            <Field label="New password" req>
              <PasswordField value={pwd} onChange={setPwd} autoComplete="new-password" />
              <PasswordMeter pwd={pwd} showHint />
            </Field>
            <Field label="Confirm new password" req><PasswordField value={pwd2} onChange={setPwd2} autoComplete="new-password" /></Field>
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Saving…</> : 'Set new password'}</button>
            <button type="button" className="btn-ghost w-full" disabled={busy} onClick={() => void cancel()}>Cancel</button>
          </form>
        )}
      </div>
    </main>
  );
}
