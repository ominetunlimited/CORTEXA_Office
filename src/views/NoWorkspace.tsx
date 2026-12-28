import React, { lazy, Suspense, useState } from 'react';
import { useStore } from '../lib/store';
import { BrandHorizontalAuto } from '../components/brand';
import { Field } from '../components/ui';
import { CountrySelect, Spinner, Alert } from '../components/authbits';
import { ORG_TYPE_LIST } from '../lib/security';
import type { OrgType } from '../lib/types';

const GuestConnect = lazy(() => import('./Connect').then((m) => ({ default: () => <m.Connect standalone /> })));

/* Shown to a verified person who belongs to no organisation and has no
   pending invitation. They can check again (an administrator may have just
   invited them), create an organisation, or sign out.                       */
export function NoWorkspace() {
  const { authState, createWorkspace, recheckWorkspace, logout } = useStore();
  const [f, setF] = useState({ orgName: '', orgType: '' as OrgType | '', country: 'NG' });
  const [busy, setBusy] = useState<'' | 'check' | 'create'>('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');

  const check = async () => {
    setBusy('check'); setErr(''); setNote('');
    await recheckWorkspace();
    setBusy('');
    setNote('No invitation found for this address yet.');
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.orgName.trim().length < 2 || !f.orgType) { setErr('Enter the organisation name and choose a type.'); return; }
    setBusy('create'); setErr('');
    const r = await createWorkspace({ orgName: f.orgName.trim(), orgType: f.orgType as OrgType, country: f.country });
    setBusy('');
    if (!r.ok) setErr(r.error ?? 'Could not create the organisation.');
  };

  return (
    <div className="min-h-screen bg-paper flex flex-col items-center justify-center gap-6 p-5">
      {/* invited individuals have no organisation: their shared workspaces appear here */}
      <Suspense fallback={null}><div className="w-full max-w-5xl empty:hidden"><GuestConnect /></div></Suspense>
      <main id="main-content" tabIndex={-1} className="w-full max-w-[520px] bg-card border border-line rounded-3xl shadow-xl p-7 md:p-9 outline-none">
        <BrandHorizontalAuto height={30} />
        <h1 className="font-display font-extrabold text-[24px] tracking-[-0.03em] mt-6 mb-1.5">You are verified, but not in an organisation yet.</h1>
        <p className="text-[13px] text-ink-soft mb-5">
          {authState.email ?? 'This account'} is not a member of any organisation. Any Connect invitation made to you personally appears at the top of this page. If an administrator has invited you into their organisation, ask them to use exactly this email address, then check again.
        </p>
        {note && <div className="mb-3"><Alert>{note}</Alert></div>}
        <button className="btn-ghost w-full" onClick={check} disabled={busy !== ''}>{busy === 'check' ? <><Spinner /> Checking…</> : 'Check for an invitation'}</button>

        <div className="my-6 border-t border-line" />
        <form onSubmit={create} noValidate className="space-y-3.5" aria-label="Create an organisation">
          <p className="text-[13px] font-semibold">Or create a new organisation</p>
          {err && <Alert>{err}</Alert>}
          <Field label="Organisation name" req><input className="input" value={f.orgName} onChange={(e) => setF({ ...f, orgName: e.target.value })} autoComplete="organization" /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Organisation type" req>
              <select className="input" value={f.orgType} onChange={(e) => setF({ ...f, orgType: e.target.value as OrgType })}>
                <option value="">Select type</option>
                {ORG_TYPE_LIST.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <CountrySelect value={f.country} onChange={(v) => setF({ ...f, country: v })} />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy !== ''}>{busy === 'create' ? <><Spinner /> Creating…</> : 'Create organisation →'}</button>
        </form>
        <button className="btn-ghost btn-sm mt-5" onClick={() => logout()}>Sign out</button>
      </main>
    </div>
  );
}
