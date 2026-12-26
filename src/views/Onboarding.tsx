import { localeForCountry } from '../lib/locale';
import { DOC_LANGS } from '../docs/i18n';
import React, { useState } from 'react';
import { useStore } from '../lib/store';
import { BrandHorizontalAuto } from '../components/brand';
import { Field } from '../components/ui';
import { CountrySelect, PasswordMeter, PasswordField, Spinner, Alert } from '../components/authbits';
import { cx } from '../lib/utils';
import { checkPassword, isValidEmail, ORG_TYPE_LIST } from '../lib/security';
import type { OrgType } from '../lib/types';
import { SECTORS, sectorForOrgType, type SectorKey } from '../lib/sectors';
import deskArt from '../assets/signup-desk.webp';

/* Three-step organisation onboarding (approved Welcome-Onboarding-05 design).
   "Create" runs the existing registration and email verification.
   "Join" and "Accept invitation" need the secure backend (organisation
   lookup, administrator review, invitation tokens). They are shown so the
   path is visible, but they are not selectable as working actions yet.      */

type Path = 'create' | 'join' | 'invite';

const PATHS: { id: Path; title: string; body: string; ready: boolean; d: string }[] = [
  { id: 'create', title: 'Create a new organisation', body: 'Set up a workspace for your organisation and become its first administrator.', ready: true, d: 'M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M2 21h20M9 7h6m-6 4h6m-6 4h3' },
  { id: 'join', title: 'Join an organisation', body: 'Request access to a workspace that already exists.', ready: false, d: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 21a6 6 0 0 1 12 0m3-11v8m-4-4h8' },
  { id: 'invite', title: 'Accept an invitation', body: 'You have an invitation link or code from your organisation administrator.', ready: false, d: 'M4 5h16v14H4zM4 7l8 6 8-6' },
];

const OFFICES: [string, string][] = [
  ['Business', 'M3 21h18M5 21V5l7-3 7 3v16M9 8h2m2 0h2M9 12h2m2 0h2M9 16h2m2 0h2'],
  ['Government', 'M3 21h18M5 21V8l7-5 7 5v13M9 11h6M9 15h6'],
  ['Education', 'M3 21h18M5 21V9l7-6 7 6v12M8 12h8M8 16h8'],
  ['Healthcare', 'M3 21h18M5 21V6h14v15M9 10h6M12 7v6m-3 3h6'],
  ['Non-profit', 'M12 3 3 8v2h18V8l-9-5ZM5 10v9m4-9v9m6-9v9m4-9v9M3 21h18'],
  ['Global teams', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18'],
];

const Svg = ({ d, size = 17 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

export function Onboarding({ onSignIn, onReset, onHome, onVerify, invite }: { onSignIn: () => void; onReset?: (email: string) => void; onHome?: () => void; onVerify: (email: string) => void; invite?: { email: string; org: string; role: string } }) {
  const { registerSignup, backend } = useStore();
  const [step, setStep] = useState<1 | 2 | 3>(invite ? 3 : 1);
  const [path, setPath] = useState<Path>(invite ? 'invite' : 'create');
  const [f, setF] = useState({ orgName: '', orgType: '' as OrgType | '', sector: '' as SectorKey | '', country: 'NG', language: '', fullName: '', email: invite?.email ?? '', pwd: '', pwd2: '', terms: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [topError, setTopError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  // Choosing an organisation type proposes the matching sector; the person can override it.
  const setType = (v: string) => setF((p) => ({ ...p, orgType: v as OrgType | '', sector: v ? sectorForOrgType(v) : '' }));
  const chosen = PATHS.find((p) => p.id === path)!;
  const isReady = (p: { id: Path; ready: boolean }) => p.ready || (p.id === 'invite' && backend);
  const invited = path === 'invite';

  const next = () => {
    if (step === 1) { if (isReady(chosen)) setStep(invited ? 3 : 2); return; }
    if (step === 2) {
      const e: Record<string, string> = {};
      if (!f.orgName.trim()) e.orgName = 'Enter your organisation name.';
      if (!f.orgType) e.orgType = 'Choose the closest organisation type.';
      if (!f.sector) e.sector = 'Choose the workspace that fits your organisation.';
      if (!f.country) e.country = 'Select a country.';
      setErrors(e);
      if (!Object.keys(e).length) setStep(3);
    }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setTopError('');
    const e: Record<string, string> = {};
    const parts = f.fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) e.fullName = 'Enter your first and last name.';
    if (!isValidEmail(f.email)) e.email = 'Enter a valid work email address.';
    const pwCheck = checkPassword(f.pwd);
    if (!pwCheck.ok) e.pwd = pwCheck.reason ?? 'Choose a stronger password.';
    if (f.pwd2 !== f.pwd) e.pwd2 = 'Passwords do not match.';
    if (!f.terms) e.terms = 'Accept the terms and privacy policy to continue.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    await new Promise((r) => setTimeout(r, 650));
    const r = await registerSignup({ firstName: parts[0], lastName: parts.slice(1).join(' '), orgName: f.orgName, orgType: f.orgType as OrgType, sector: f.sector || undefined, country: f.country, language: f.language || localeForCountry(f.country).language, email: f.email, password: f.pwd, invited });
    setBusy(false);
    if (!r.ok) {
      if (r.field === 'password') setErrors({ pwd: r.error ?? 'Choose a stronger password.' });
      else if (r.field) setErrors({ [r.field]: r.error ?? 'Invalid input.' });
      else setTopError(r.error ?? 'Unable to create the organisation right now. Please try again.');
      return;
    }
    onVerify(f.email);
  };

  return (
    <div className="min-h-screen bg-paper md:flex md:items-center md:justify-center md:p-6">
      <main id="main-content" tabIndex={-1} className="w-full max-w-[1040px] bg-card md:border md:border-line md:rounded-3xl md:shadow-xl overflow-hidden grid md:grid-cols-[minmax(0,1.18fr)_minmax(290px,.82fr)] outline-none md:min-h-[680px]">
        <div className="px-5 py-6 md:px-12 md:py-10 min-w-0">
          <div className="flex items-center justify-between mb-5">
            <BrandHorizontalAuto height={32} />
            <span className="text-[11px] text-ink-faint" aria-live="polite">Step {step} of 3</span>
          </div>
          <div className="h-1 rounded-full bg-line-soft overflow-hidden mb-6" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-label="Onboarding progress">
            <div className="h-full rounded-full bg-gradient-to-r from-[#05cde8] to-[#8e0fef] transition-all" style={{ width: `${(step / 3) * 100}%` }} />
          </div>

          {step === 1 && (
            <section aria-labelledby="ob1">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0c7fb8]">Let's get your workspace started</p>
              <h1 id="ob1" className="font-display font-extrabold text-[26px] tracking-[-0.035em] mt-2 mb-1.5">How would you like to begin?</h1>
              <p className="text-[13px] text-ink-soft mb-5">Choose the path that matches your organisation. You can continue in just a few steps.</p>
              <div role="radiogroup" aria-label="How to begin" className="grid sm:grid-cols-2 gap-2.5">
                {PATHS.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={path === p.id} onClick={() => setPath(p.id)}
                    className={cx('text-left rounded-xl border p-4 cursor-pointer transition-colors', p.id === 'invite' && 'sm:col-span-2', path === p.id ? 'border-[#0b8cd0] bg-[#f4faff] dark:bg-[#0b8cd0]/10' : 'border-line hover:border-[#0b8cd0]/50')}>
                    <span className="size-8 rounded-lg bg-[#eaf6fc] text-[#0a72c2] grid place-items-center mb-2.5"><Svg d={p.d} /></span>
                    <strong className="block text-[13px]">{p.title}</strong>
                    <span className="block text-[11.5px] text-ink-faint leading-snug mt-1">{p.body}</span>
                    {!isReady(p) && <span className="inline-block mt-2 text-[10px] font-semibold text-ink-soft bg-paper border border-line rounded-full px-2 py-0.5">Needs the secure backend</span>}
                  </button>
                ))}
              </div>
              {!isReady(chosen) && <div className="mt-4"><Alert>{chosen.id === 'join' ? 'Requests to join need an organisation lookup and administrator review, which are not connected in this build.' : 'Invitations are validated by the secure backend, which is not connected in this build. Nothing can be accepted here yet.'} Ask your administrator to use staff invitations once it is live, or create an organisation instead.</Alert></div>}
              <div className="flex justify-between gap-3 mt-6">
                <button type="button" className="btn-ghost" onClick={onHome ?? onSignIn}>{onHome ? 'Back to home' : 'Back to sign in'}</button>
                <button type="button" className="btn-primary" disabled={!isReady(chosen)} onClick={next}>Continue →</button>
              </div>
            </section>
          )}

          {step === 2 && (
            <section aria-labelledby="ob2">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0c7fb8]">Organisation details</p>
              <h1 id="ob2" className="font-display font-extrabold text-[26px] tracking-[-0.035em] mt-2 mb-1.5">Tell us about your organisation.</h1>
              <p className="text-[13px] text-ink-soft mb-5">Start with the essentials. You can complete your workspace profile, logo and departments after sign-in.</p>
              <div className="space-y-3.5">
                <Field label="Organisation name" req error={errors.orgName}>
                  <input className="input" autoComplete="organization" placeholder="e.g. Ominet Digital" value={f.orgName} onChange={(e) => set('orgName', e.target.value)} />
                </Field>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Office / organisation type" req error={errors.orgType} hint="Choose the closest fit. You can configure your workspace further after setup.">
                    <select className="input" value={f.orgType} onChange={(e) => setType(e.target.value)}>
                      <option value="">Select office / organisation type</option>
                      {ORG_TYPE_LIST.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </Field>
                  <CountrySelect value={f.country} onChange={(v) => set('country', v)} />
                  <Field label="Language for documents" hint="Receipts, invoices and letters are printed in this language, with your currency symbol. You can change it later in settings.">
                    <select className="input" value={f.language || localeForCountry(f.country).language} onChange={(e) => set('language', e.target.value)}>
                      {DOC_LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}{l.native !== l.name ? ` (${l.native})` : ''}</option>)}
                    </select>
                  </Field>
                </div>
                <Field label="Workspace" req error={errors.sector} hint={f.sector ? SECTORS.find((s) => s.key === f.sector)?.description : 'Sets your starting departments, modules, terminology and workflows. You can customise all of it later.'}>
                  <select className="input" value={f.sector} onChange={(e) => set('sector', e.target.value)}>
                    <option value="">Select the workspace for your organisation</option>
                    {SECTORS.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                  </select>
                </Field>
              </div>
              <div className="flex justify-between gap-3 mt-6">
                <button type="button" className="btn-ghost" onClick={() => setStep(1)}>← Back</button>
                <button type="button" className="btn-primary" onClick={next}>Continue →</button>
              </div>
            </section>
          )}

          {step === 3 && (
            <form onSubmit={submit} noValidate aria-labelledby="ob3">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0c7fb8]">{invited ? 'Your account' : 'Administrator account'}</p>
              <h1 id="ob3" className="font-display font-extrabold text-[26px] tracking-[-0.035em] mt-2 mb-1.5">{invited ? 'Create your account.' : 'Create your administrator account.'}</h1>
              <p className="text-[13px] text-ink-soft mb-5">{invited ? 'Use the exact email address your administrator invited. After you verify it, you join the organisation automatically.' : 'This account will manage the organisation workspace. We will verify your email with a six-digit code.'}</p>
              {topError && <div className="mb-3"><Alert>{topError}</Alert></div>}
              <div className="space-y-3.5">
                <Field label="Full name" req error={errors.fullName}><input className="input" autoComplete="name" placeholder="Your full name" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} /></Field>
                <Field label="Work email address" req error={errors.email}><input className="input" type="email" autoComplete="email" placeholder="name@organisation.com" value={f.email} readOnly={!!invite} aria-readonly={!!invite} onChange={(e) => set('email', e.target.value)} /></Field>
                {errors.email?.startsWith('An account with this email already exists') && (
                  <div className="flex flex-wrap gap-2" data-testid="account-exists">
                    <button type="button" className="btn-ghost btn-sm" onClick={onSignIn}>Sign in instead</button>
                    {onReset && <button type="button" className="btn-ghost btn-sm" onClick={() => onReset(f.email)}>Reset my password</button>}
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Create password" req error={errors.pwd}>
                    <PasswordField value={f.pwd} onChange={(v) => set('pwd', v)} autoComplete="new-password" />
                    <PasswordMeter pwd={f.pwd} showHint />
                  </Field>
                  <Field label="Confirm password" req error={errors.pwd2}><PasswordField value={f.pwd2} onChange={(v) => set('pwd2', v)} autoComplete="new-password" /></Field>
                </div>
                <label className={cx('flex items-start gap-2.5 text-[12px] text-ink-soft cursor-pointer rounded-lg border px-3 py-2.5', errors.terms ? 'border-clay-500' : 'border-line')}>
                  <input type="checkbox" checked={f.terms} onChange={(e) => set('terms', e.target.checked)} className="mt-0.5" />
                  <span>I agree to the terms and privacy policy, and confirm I am authorised to register this organisation.</span>
                </label>
                {errors.terms && <p className="text-[11px] text-clay-600 font-medium -mt-2">{errors.terms}</p>}
              </div>
              <div className="flex justify-between gap-3 mt-6">
                <button type="button" className="btn-ghost" onClick={() => setStep(invited ? 1 : 2)}>← Back</button>
                <button type="submit" className="btn-primary" disabled={busy}>{busy ? <><Spinner /> Creating…</> : (invited ? 'Create account →' : 'Create workspace →')}</button>
              </div>
            </form>
          )}

          <p className="text-[12px] text-ink-soft text-center mt-6 pt-4 border-t border-line-soft">Already have an account? <button type="button" className="font-semibold text-[#0b8cd0] hover:underline cursor-pointer" onClick={onSignIn}>Sign in</button></p>
          <p className="text-[10.5px] text-ink-faint text-center mt-3"><strong className="text-ink-soft">CORTEXA Office</strong> · Built by Ominet Digital.</p>
        </div>

        <aside className="hidden md:flex relative overflow-hidden text-white px-9 pb-8 flex-col isolate" style={{ background: 'linear-gradient(150deg,#171044 0%,#26206a 54%,#087da8 100%)' }}>
          <span aria-hidden className="absolute -right-[250px] -top-[180px] size-[490px] rounded-full border border-white/10 shadow-[0_0_0_30px_rgba(255,255,255,0.03),0_0_0_65px_rgba(255,255,255,0.02)] -z-10" />
          <span aria-hidden className="absolute -right-[170px] -top-[100px] size-[330px] rounded-full border border-white/10 -z-10" />
          {/* flush with the top edge so the pendant lamps hang from the panel itself */}
          <img aria-hidden src={deskArt} alt="" width={773} height={875} className="w-full h-[250px] object-contain object-top mb-6 shrink-0" />
          <p className="flex items-center gap-2 text-[9px] font-extrabold tracking-[0.18em] text-[#a7eefa]"><span className="w-[18px] h-0.5 bg-gradient-to-r from-[#05cde8] to-[#8e0fef]" />BUILT FOR YOUR KIND OF WORK</p>
          <h2 className="font-display font-extrabold text-[clamp(26px,2.8vw,35px)] leading-[1.13] tracking-[-0.03em] mt-4 mb-3">One platform.<br /><em className="not-italic text-[#78e4f1]">Every kind of office.</em></h2>
          <p className="text-[12px] leading-[1.75] text-[#d2d1e8] max-w-[20rem] mb-6">From a growing business to a public institution, shape a workspace around the way your people work.</p>
          <ul className="grid grid-cols-3 gap-2.5">
            {OFFICES.map(([n, d]) => (
              <li key={n} className="min-h-[74px] rounded-xl border border-white/20 bg-white/5 p-2.5 flex flex-col justify-center gap-2">
                <span className="size-6 rounded-md bg-white/10 grid place-items-center text-[#9cecf5]"><Svg d={d} size={14} /></span>
                <span className="text-[10px] font-semibold text-[#f1f0fa]">{n}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 rounded-xl border border-white/20 bg-white/5 p-3 flex gap-3 items-start">
            <span className="size-8 rounded-lg bg-white/10 grid place-items-center text-[#9cecf5]"><Svg d={OFFICES[5][1]} size={16} /></span>
            <div><strong className="block text-[10.5px]">Designed for organisations worldwide</strong><small className="block text-[9.5px] leading-snug text-[#c4c4df] mt-1">Choose your country, office type and local workspace details.</small></div>
          </div>
          <p className="flex justify-between text-[8px] tracking-[0.14em] text-[#a8a6c8] mt-7"><span>0{step} / 03</span><span>YOUR ORGANISATION. YOUR WORKSPACE.</span></p>
          <p className="text-[9px] text-[#c4c4df] mt-2">Illustration designed by <a className="underline hover:text-white" href="https://www.freepik.com" target="_blank" rel="noopener noreferrer">Freepik</a></p>
        </aside>
      </main>
    </div>
  );
}
