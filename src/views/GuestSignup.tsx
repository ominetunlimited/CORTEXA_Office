/* A personal account for someone invited to a Connect workspace who is not joining as an organisation. */
import React, { useState } from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { Field } from '../components/ui';
import { Alert, Spinner } from '../components/authbits';
import { signUp } from '../lib/identity';
import { checkPassword, PASSWORD_MAX, PASSWORD_MIN } from '../lib/security';

export function GuestSignup({ onSignIn, onHome }: { onSignIn: () => void; onHome: () => void }) {
  const [f, setF] = useState({ fullName: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = f.email.trim().toLowerCase();
    if (f.fullName.trim().length < 2) { setErr('Enter your name.'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setErr('Enter a valid email address.'); return; }
    const pw = checkPassword(f.password);
    if (!pw.ok) { setErr(pw.reason ?? 'Choose a stronger password.'); return; }
    setBusy(true); setErr('');
    const r = await signUp({ email, password: f.password, fullName: f.fullName.trim() });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The account could not be created.'); return; }
    if (r.data?.needsVerification) setSent(email);
  };

  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-5">
      <main id="main-content" tabIndex={-1} className="w-full max-w-[460px] bg-card border border-line rounded-3xl shadow-xl p-7 md:p-9 outline-none">
        <BrandHorizontalAuto height={30} />
        {sent ? (
          <div role="status">
            <h1 className="font-display font-extrabold text-[22px] mt-6 mb-2">Check your email</h1>
            <p className="text-[13.5px] text-ink-soft leading-relaxed">We asked the sign-in service to send a confirmation link to <strong>{sent}</strong>. Open it, then your Connect invitations will be waiting. If nothing arrives in a few minutes, tell the person who invited you.</p>
            <button className="btn-primary w-full mt-4" onClick={onSignIn}>Go to sign in</button>
          </div>
        ) : (
          <>
            <h1 className="font-display font-extrabold text-[22px] mt-6 mb-1.5">Create a personal account</h1>
            <p className="text-[13px] text-ink-soft mb-5">For people invited to a CORTEXA Connect workspace in their own name. Use the email address the invitation was made to. No organisation is created.</p>
            <form onSubmit={submit} noValidate className="space-y-3.5" aria-label="Create a personal account">
              {err && <Alert>{err}</Alert>}
              <Field label="Your name" req><input className="input" autoComplete="name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
              <Field label="Email" req><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="Password" req hint={`${PASSWORD_MIN} to ${PASSWORD_MAX} characters`}><input className="input" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
              <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Creating…</> : 'Create account'}</button>
            </form>
            <div className="flex justify-between mt-4">
              <button className="btn-ghost btn-sm" onClick={onHome}>Back</button>
              <button className="btn-ghost btn-sm" onClick={onSignIn}>I already have an account</button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
