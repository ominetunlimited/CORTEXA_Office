import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_MODE } from '../lib/config';
import { useStore } from '../lib/store';
import { BrandHorizontal, BrandHorizontalAuto, BrandSymbol } from '../components/brand';
import { IcChevL, IcShield, IcCheck, IcMail, IcClock, IcPlus, IcX, IcSeal } from '../components/icons';
import { Field, RoleBadge, ToastHost, Tabs, Modal } from '../components/ui';
import { OtpInput, CountrySelect, PasswordMeter, PasswordField, Spinner, Alert } from '../components/authbits';
import { cx, pad } from '../lib/utils';
import { maskEmail, OTP_RULES, isValidEmail, checkPassword, COUNTRIES, ORG_TYPE_LIST } from '../lib/security';
import { requestPasswordReset, completePasswordReset } from '../lib/identity';
import { Onboarding } from './Onboarding';
import signinArt from '../assets/signin-office.webp';

type AuthScreen = 'signin' | 'register' | 'verify' | 'forgot';

/* ── optional sign-in page branding ─────────────────────────────────────
   Preview only: the choices are kept in this browser. Once the secure
   backend is connected, an organisation's branding will come from its
   workspace settings and apply to everyone who signs in to it.            */
type SigninBrand = { name: string; desc: string; accent: string; logo: string };
const BRAND_DEFAULT: SigninBrand = { name: '', desc: '', accent: '#0b8cd0', logo: '' };
const BRAND_KEY = 'cortexa.signin-brand';
const ACCENTS = ['#0b8cd0', '#8e0fef', '#05b8c9', '#e23a7e', '#f5a04f', '#170f42'];
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];

function loadBrand(): SigninBrand {
  try {
    const raw = window.localStorage.getItem(BRAND_KEY);
    if (!raw) return BRAND_DEFAULT;
    const v = JSON.parse(raw) as Partial<SigninBrand>;
    return {
      name: typeof v.name === 'string' ? v.name.slice(0, 48) : '',
      desc: typeof v.desc === 'string' ? v.desc.slice(0, 60) : '',
      accent: typeof v.accent === 'string' && /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : BRAND_DEFAULT.accent,
      logo: typeof v.logo === 'string' && v.logo.startsWith('data:image/') ? v.logo : '',
    };
  } catch { return BRAND_DEFAULT; }
}

const initialsOf = (name: string) => (name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || 'YO').toUpperCase();

function OrgMark({ brand, size }: { brand: SigninBrand; size: number }) {
  return (
    <span className="rounded-[13px] grid place-items-center overflow-hidden shrink-0 font-display font-extrabold border border-line bg-card text-[var(--accent)]"
      style={{ width: size, height: size, fontSize: size * 0.3 }}>
      {brand.logo ? <img src={brand.logo} alt="" className="w-full h-full object-contain p-1.5" /> : initialsOf(brand.name || 'Your Organisation')}
    </span>
  );
}

export function Login({ initialScreen = 'signin', onHome, invite }: { initialScreen?: 'signin' | 'register'; onHome?: () => void; invite?: { email: string; org: string; role: string } }) {
  const { db, demoLogin, backend } = useStore();
  const [screen, setScreen] = useState<AuthScreen>(initialScreen);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [brand, setBrand] = useState<SigninBrand>(loadBrand);
  const [brandOpen, setBrandOpen] = useState(false);

  const demoAccounts = useMemo(
    () => db.users.filter((u) => u.orgId === 'org_demo' && ['u_1', 'u_2', 'u_3', 'u_4'].includes(u.id)),
    [db.users],
  );
  const saveBrand = (b: SigninBrand) => {
    setBrand(b);
    try { window.localStorage.setItem(BRAND_KEY, JSON.stringify(b)); } catch { /* storage blocked: applies for this visit only */ }
  };
  const orgName = brand.name || 'Your Organisation';
  const orgDesc = brand.desc || 'A workspace powered by CORTEXA';

  if (screen === 'register') return <><Onboarding invite={invite} onReset={backend ? (em) => { setVerifyEmail(em); setScreen('forgot'); } : undefined} onSignIn={() => setScreen('signin')} onHome={onHome} onVerify={(em) => { setVerifyEmail(em); setScreen('verify'); }} /><ToastHost /></>;

  return (
    <div className="min-h-screen bg-paper md:grid md:grid-cols-[minmax(300px,.8fr)_1.2fr] lg:grid-cols-[minmax(380px,.95fr)_1.05fr] md:gap-5 md:p-5"
      style={{ '--accent': brand.accent } as React.CSSProperties}>
      <BrandPanel brand={brand} orgName={orgName} orgDesc={orgDesc} onBranding={() => setBrandOpen(true)} />
      <main id="main-content" tabIndex={-1} className="grid grid-cols-[minmax(0,1fr)] place-items-start md:place-items-center px-5 py-6 md:px-6 md:py-8 outline-none min-w-0">
        <div className="w-full max-w-[430px] anim-rise">
          <div className="md:hidden mb-6"><BrandHorizontalAuto height={36} /></div>
          {onHome && <button type="button" onClick={onHome} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-ink-soft hover:text-ink mb-4 cursor-pointer"><IcChevL size={13} /> Back to welcome</button>}

          <section className="md:hidden card flex items-center gap-3 !p-3 mb-5" aria-label="Your organisation workspace">
            <OrgMark brand={brand} size={44} />
            <div className="min-w-0 flex-1"><p className="font-display font-bold text-[13px] text-ink truncate">{orgName}</p><p className="text-[10.5px] text-ink-faint truncate">Sign in with your work account</p></div>
            <button type="button" className="btn-ghost btn-sm shrink-0" onClick={() => setBrandOpen(true)}>Branding</button>
          </section>

          {/* small screens have no side panel, so the artwork sits on its own blue band under the organisation card */}
          <div aria-hidden className="md:hidden rounded-2xl px-3 py-2 mb-5" style={{ background: PANEL_BG }}>
            <img src={signinArt} alt="" width={1328} height={843} className="w-full h-auto max-h-[220px] object-contain" />
          </div>

          {screen === 'signin' && <SignIn onForgot={backend ? (em) => { setVerifyEmail(em); setScreen('forgot'); } : undefined} onRegister={() => setScreen('register')} onVerify={(em) => { setVerifyEmail(em); setScreen('verify'); }} demoAccounts={demoAccounts} demoLogin={demoLogin} />}
          {screen === 'forgot' && <Forgot initialEmail={verifyEmail} onBack={() => setScreen('signin')} />}
          {screen === 'verify' && <Verify email={verifyEmail} onChangeEmail={() => setScreen('register')} onDone={() => setScreen('signin')} />}

          <p className="text-center text-[10.5px] text-ink-faint mt-6">Access is managed by your organisation administrator. · Powered by CORTEXA Office</p>
          <p className="md:hidden text-center text-[10px] text-ink-faint mt-1.5">Illustration by <a className="underline" href="http://www.vige.co/" target="_blank" rel="noopener noreferrer">Visual Generation</a></p>
        </div>
      </main>
      <BrandModal open={brandOpen} onClose={() => setBrandOpen(false)} brand={brand} onSave={saveBrand} />
      <ToastHost />
    </div>
  );
}

function AuthTabs({ screen, onChange }: { screen: AuthScreen; onChange: (s: AuthScreen) => void }) {
  const tabs: { id: AuthScreen; label: string }[] = [{ id: 'signin', label: 'Sign in' }, { id: 'register', label: 'First-time setup' }];
  return (
    <div role="tablist" aria-label="Sign in or set up" className="flex border-b border-line mb-5">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={screen === t.id} onClick={() => onChange(t.id)}
          className={cx('relative px-3.5 py-2.5 text-[12px] font-bold cursor-pointer transition-colors', screen === t.id ? 'text-ink' : 'text-ink-faint hover:text-ink')}>
          {t.label}
          {screen === t.id && <span className="absolute left-3 right-3 -bottom-px h-0.5 rounded-full bg-[var(--accent)]" />}
        </button>
      ))}
    </div>
  );
}

const PANEL_BG = 'linear-gradient(145deg,#170f42,#25206b 65%,color-mix(in srgb,var(--accent) 55%,#087ca7))';

/* ── sign-in aside (approved design): welcome, organisation identity, CORTEXA lockup ── */
function BrandPanel({ brand, orgName, orgDesc, onBranding }: { brand: SigninBrand; orgName: string; orgDesc: string; onBranding: () => void }) {
  return (
    <aside className="hidden md:flex flex-col relative overflow-hidden rounded-[22px] text-white p-7 lg:p-10 min-h-[calc(100vh-40px)]"
      style={{ background: PANEL_BG }}>
      <span aria-hidden className="pointer-events-none absolute -right-[190px] -bottom-[200px] size-[480px] rounded-full border border-white/10 shadow-[0_0_0_32px_rgba(255,255,255,0.03),0_0_0_68px_rgba(255,255,255,0.02)]" />
      <span aria-hidden className="pointer-events-none absolute -right-[135px] -bottom-[145px] size-[370px] rounded-full border border-white/10" />
      <div className="relative mt-3 mb-6">
        <p className="text-[9px] font-extrabold tracking-[0.2em] text-[#8de7f3]">YOUR WORKSPACE AWAITS</p>
        <h1 className="font-display font-extrabold text-[clamp(34px,3.4vw,44px)] leading-[1.05] tracking-[-0.04em] mt-3 mb-3">Welcome back.</h1>
        <p className="text-[13px] leading-[1.75] text-[#d4d4e8] max-w-[20.5rem]">Pick up where your team left off. Your work, people and priorities are ready.</p>
      </div>
      <section aria-label="Your organisation workspace" className="relative flex items-center gap-3 rounded-2xl border border-white/25 bg-white/10 backdrop-blur p-3.5">
        <span className="size-[54px] rounded-xl bg-white grid place-items-center overflow-hidden shrink-0 text-[12px] font-display font-extrabold text-[#0b80bd]">
          {brand.logo ? <img src={brand.logo} alt="" className="w-full h-full object-contain p-1" /> : initialsOf(orgName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[8px] font-extrabold tracking-[0.14em] uppercase text-[#b9d7ed]">Your organisation workspace</p>
          <p className="font-display font-bold text-[13px] truncate mt-1">{orgName}</p>
          <p className="text-[10px] text-[#d2d2e6] truncate mt-0.5">{orgDesc}</p>
        </div>
        <button type="button" onClick={onBranding} className="shrink-0 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-2.5 py-2 text-[10px] font-bold cursor-pointer">Branding</button>
      </section>
      {/* fills whatever height is left between the organisation card and the CORTEXA lockup */}
      <div aria-hidden className="relative flex-1 min-h-[190px] my-4 -mx-4 lg:-mx-5">
        <img src={signinArt} alt="" width={1328} height={843} className="absolute inset-0 w-full h-full object-contain" />
      </div>
      <div className="relative flex flex-col items-start gap-2">
        <BrandHorizontal surface="onDark" height={62} />
        <span className="text-[8px] tracking-[0.17em] text-[#aaa9cb]">THE CONNECTED OFFICE PLATFORM</span>
        <span className="text-[9px] text-[#c4c4df]">Illustration by <a className="underline hover:text-white" href="http://www.vige.co/" target="_blank" rel="noopener noreferrer">Visual Generation</a></span>
      </div>
    </aside>
  );
}

function BrandModal({ open, onClose, brand, onSave }: { open: boolean; onClose: () => void; brand: SigninBrand; onSave: (b: SigninBrand) => void }) {
  const [d, setD] = useState<SigninBrand>(brand);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setD(brand); setErr(''); } }, [open, brand]);

  const pick = (f?: File) => {
    if (!f) return;
    if (!LOGO_TYPES.includes(f.type)) { setErr('Choose a PNG, JPG, SVG or WebP image.'); return; }
    if (f.size > 3 * 1024 * 1024) { setErr('Please choose a logo smaller than 3 MB.'); return; }
    const r = new FileReader();
    r.onload = () => { setErr(''); setD((p) => ({ ...p, logo: String(r.result) })); };
    r.readAsDataURL(f);
  };

  return (
    <Modal open={open} onClose={onClose} title="Organisation branding" w="max-w-md"
      subtitle="Preview how this sign-in page represents your team. Your choices are kept in this browser."
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={() => { onSave({ ...d, name: d.name.trim(), desc: d.desc.trim() }); onClose(); }}>Apply branding</button>
      </>}>
      <div className="space-y-4">
        {err && <Alert>{err}</Alert>}
        <div className="flex items-center gap-3.5 rounded-xl border-[1.5px] border-dashed border-line p-3.5 bg-paper">
          <OrgMark brand={d} size={54} />
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-ink">Organisation logo</p>
            <p className="text-[10.5px] text-ink-faint">PNG, JPG, SVG or WebP, up to 3 MB. Transparent images work best.</p>
            <input ref={fileRef} type="file" accept={LOGO_TYPES.join(',')} hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="flex gap-2 mt-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>Choose logo</button>
              {d.logo && <button type="button" className="btn-ghost btn-sm" onClick={() => setD((p) => ({ ...p, logo: '' }))}>Remove</button>}
            </div>
          </div>
        </div>
        <Field label="Organisation name">
          <input className="input" maxLength={48} value={d.name} placeholder="Your Organisation" onChange={(e) => setD((p) => ({ ...p, name: e.target.value }))} />
        </Field>
        <Field label="Workspace descriptor">
          <input className="input" maxLength={60} value={d.desc} placeholder="e.g. Staff workspace" onChange={(e) => setD((p) => ({ ...p, desc: e.target.value }))} />
        </Field>
        <div>
          <p className="label">Accent colour</p>
          <div className="flex items-center gap-2.5">
            {ACCENTS.map((c) => (
              <button key={c} type="button" aria-label={`Accent ${c}`} aria-pressed={d.accent === c} onClick={() => setD((p) => ({ ...p, accent: c }))}
                className={cx('size-7 rounded-full border-2 border-card cursor-pointer', d.accent === c ? 'outline outline-2 outline-pine-900' : 'outline outline-1 outline-line')}
                style={{ background: c }} />
            ))}
            <input type="color" aria-label="Custom colour" value={d.accent} onChange={(e) => setD((p) => ({ ...p, accent: e.target.value }))} className="size-8 p-0 border-0 bg-transparent cursor-pointer" />
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ── sign in ─────────────────────────────────────────────────────────── */
function SignIn({ onRegister, onVerify, onForgot, demoAccounts, demoLogin }: {
  onRegister: () => void; onVerify: (email: string) => void; onForgot?: (email: string) => void;
  demoAccounts: { id: string; name: string; email: string; role: string; title: string; color: string }[];
  demoLogin: (id: string) => void;
}) {
  const { login } = useStore();
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockS, setLockS] = useState(0);

  useEffect(() => {
    if (lockS <= 0) return;
    const t = window.setInterval(() => setLockS((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [lockS]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || lockS > 0) return;
    if (!isValidEmail(email)) { setError('Enter a valid email address.'); return; }
    if (!pwd) { setError('Enter your password.'); return; }
    setError(''); setBusy(true);
    const r = await login(email, pwd);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? 'Unable to sign in.');
      if (r.lockedS) setLockS(r.lockedS);
      if (r.error?.includes('not been verified')) onVerify(email);
    }
  };

  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Welcome to your workspace</p>
      <h2 className="font-display font-extrabold text-[28px] text-ink tracking-[-0.04em] mt-2">Sign in to continue.</h2>
      <p className="text-[13px] text-ink-faint mt-1.5 mb-5">Your team's work is right where you left it.</p>
      <AuthTabs screen="signin" onChange={(t) => t === 'register' && onRegister()} />

      <form className="space-y-3.5" onSubmit={submit} noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Official email" req>
          <input className="input" type="email" autoComplete="email" value={email} placeholder="you@organisation.gov"
            onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" req>
          <PasswordField value={pwd} onChange={setPwd} placeholder="••••••••" autoComplete="current-password" />
        </Field>
        {onForgot && (
          <div className="text-right -mt-1">
            <button type="button" className="text-[12.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer" onClick={() => onForgot(email)}>Forgot your password?</button>
          </div>
        )}
        <button type="submit" className="btn-primary w-full !h-12 !rounded-[10px]" disabled={busy || lockS > 0}>
          {busy ? <><Spinner /> Verifying credentials…</> : lockS > 0 ? <><IcClock size={14} /> Locked, retry in {lockS}s</> : 'Sign in securely →'}
        </button>
      </form>

      <p className="text-[13px] text-ink-soft mt-4 text-center">
        New to this workspace?{' '}
        <button className="font-semibold text-[var(--accent)] hover:underline cursor-pointer" onClick={onRegister}>Set up your access</button>
      </p>

      {DEMO_MODE && (
      <div className="mt-6">
        <p className="label">Demo tenant — Cortexa Demo Foundation</p>
        <div className="grid grid-cols-2 gap-2">
          {demoAccounts.map((u) => (
            <button key={u.id} onClick={() => demoLogin(u.id)} data-demo-account={u.email.split('@')[0]}
              aria-label={`Sign in as ${u.name}, ${u.role} (demo account, no password)`}
              className="card px-3 py-2.5 text-left hover:border-pine-400 hover:-translate-y-px hover:shadow-md transition-all cursor-pointer">
              <span className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center rounded-full text-white font-display font-bold" style={{ width: 26, height: 26, background: u.color, fontSize: 10 }}>
                  {u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')}
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-semibold text-ink truncate">{u.name}</span>
                  <span className="block text-[10px] text-ink-faint">{u.role}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-[10.5px] text-ink-faint mt-2 leading-relaxed">
          Demo accounts need no password. Direct links:{' '}
          {demoAccounts.map((u, i) => {
            const k = u.email.split('@')[0];
            return <React.Fragment key={u.id}>{i > 0 && ' · '}<a className="underline" href={`/?demo=${k}`}>{k}</a></React.Fragment>;
          })}
        </p>
        <p className="text-[10.5px] text-ink-faint mt-2">Demonstration workspace: all data stays in this browser and is not sent to any server.</p>
      </div>
      )}
    </div>
  );
}

/* ── forgotten password (real accounts only) ─────────────────────────── */
function Forgot({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const address = email.trim().toLowerCase();

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(address)) { setErr('Enter a valid email address.'); return; }
    setErr(''); setBusy(true);
    const r = await requestPasswordReset(address);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The code could not be sent. Try again.'); return; }
    setSent(true);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[0-9]{6,8}$/.test(code.trim())) { setErr('Enter the code from the email.'); return; }
    const rule = checkPassword(pwd);
    if (!rule.ok) { setErr(rule.reason ?? 'Choose a stronger password.'); return; }
    if (pwd !== pwd2) { setErr('Passwords do not match.'); return; }
    setErr(''); setBusy(true);
    const r = await completePasswordReset(address, code, pwd);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The password could not be changed.'); return; }
    setDone(true);
  };

  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Account recovery</p>
      <h2 className="font-display font-extrabold text-[28px] text-ink tracking-[-0.04em] mt-2">Reset your password.</h2>
      {done ? (
        <div className="mt-4 space-y-3">
          <Alert kind="success">Your password has been changed. Sign in with the new one.</Alert>
          <button type="button" className="btn-primary w-full" onClick={onBack}>Go to sign in</button>
        </div>
      ) : !sent ? (
        <form className="space-y-3.5 mt-4" onSubmit={send} noValidate>
          {err && <Alert>{err}</Alert>}
          <Field label="Your account email" req>
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Sending…</> : 'Email me a code'}</button>
          <button type="button" className="btn-ghost w-full" onClick={onBack}>Back to sign in</button>
        </form>
      ) : (
        <form className="space-y-3.5 mt-4" onSubmit={save} noValidate>
          <p className="text-[13px] text-ink-soft">If an account exists for {address}, a code is on its way. Check your inbox and spam folder.</p>
          {err && <Alert>{err}</Alert>}
          <Field label="Code from the email" req>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="New password" req>
            <PasswordField value={pwd} onChange={setPwd} autoComplete="new-password" />
            <PasswordMeter pwd={pwd} showHint />
          </Field>
          <Field label="Confirm new password" req><PasswordField value={pwd2} onChange={setPwd2} autoComplete="new-password" /></Field>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Saving…</> : 'Set new password'}</button>
          <button type="button" className="btn-ghost w-full" onClick={() => { setSent(false); setCode(''); setErr(''); }}>Send another code</button>
        </form>
      )}
    </div>
  );
}

/* ── register ────────────────────────────────────────────────────────── */
/* ── verify ──────────────────────────────────────────────────────────── */
function Verify({ email, onChangeEmail, onDone }: { email: string; onChangeEmail: () => void; onDone: () => void }) {
  const { verifyEmail, resendCode, changeSignupEmail, demoMailFor, me, org, backend } = useStore();
  const [err, setErr] = useState('');
  const [expired, setExpired] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [success, setSuccess] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sentAt, setSentAt] = useState(() => demoMailFor(email)?.sentAt ?? Date.now());
  const [now, setNow] = useState(Date.now());
  const [otpKey, setOtpKey] = useState(0);      /* remount input on new code / error */
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState('');

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const expiresAt = sentAt + OTP_RULES.ttlMs;
  const remainS = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const mm = pad(Math.floor(remainS / 60), 2);
  const ss = pad(remainS % 60, 2);
  const relay = DEMO_MODE ? demoMailFor(email) : null;

  /* if verification completed (me set) show success then advance */
  useEffect(() => {
    if (me && !success) {
      setSuccess(true);
      const t = window.setTimeout(() => { onDone(); }, 1300);
      return () => window.clearTimeout(t);
    }
  }, [me, success, onDone]);

  const onComplete = async (code: string) => {
    setVerifying(true); setErr('');
    await new Promise((r) => setTimeout(r, 500));
    const r = await verifyEmail(email, code);
    setVerifying(false);
    if (!r.ok) {
      setErr(r.error ?? 'Verification failed.');
      if (r.expired) setExpired(true);
      setOtpKey((k) => k + 1);
    }
  };

  const resend = async () => {
    const r = await resendCode(email);
    if (!r.ok) {
      setErr(r.error ?? 'Unable to resend right now.');
      if (r.waitS) setCooldown(r.waitS);
      return;
    }
    setErr(''); setExpired(false);
    setSentAt(Date.now());
    setCooldown(Math.ceil(OTP_RULES.resendCooldownMs / 1000));
    setOtpKey((k) => k + 1);
  };

  const doChangeEmail = () => {
    if (!isValidEmail(newEmail)) { setErr('Enter a valid email address.'); return; }
    const r = changeSignupEmail(email, newEmail);
    if (!r.ok) { setErr(r.error ?? 'Unable to change email.'); return; }
    setErr(''); setExpired(false); setChanging(false);
    setSentAt(Date.now());
    setCooldown(Math.ceil(OTP_RULES.resendCooldownMs / 1000));
    setOtpKey((k) => k + 1);
  };

  if (success) {
    return (
      <div className="text-center py-10 anim-pop">
        <span className="inline-flex w-16 h-16 rounded-full bg-moss-100 border border-moss-600/30 text-moss-700 items-center justify-center"><IcCheck size={30} /></span>
        <h2 className="font-display font-extrabold text-[22px] text-ink mt-4">Email verified</h2>
        <p className="text-[13px] text-ink-soft mt-1.5">Account activated. Opening {org?.setupComplete ? 'your dashboard' : 'organisation setup'}…</p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Identity verification</p>
      <h2 className="font-display font-extrabold text-[24px] text-ink tracking-tight mt-1">Check your inbox</h2>
      <p className="text-[13px] text-ink-soft mt-1.5 leading-relaxed">
        We've sent a 6-digit verification code to <span className="font-semibold text-ink font-mono text-[12.5px]">{maskEmail(email)}</span>.
        Enter it below to activate your account.
      </p>

      <div className="mt-5 space-y-3">
        {err && !expired && <Alert>{err}</Alert>}
        {expired && (
          <Alert>
            <span className="font-semibold">Code expired.</span> Verification codes are valid for 10 minutes and can only be used once.
          </Alert>
        )}

        {!expired ? (
          <>
            <OtpInput key={otpKey} onComplete={onComplete} error={!!err} disabled={verifying} />
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5 text-ink-faint"><IcClock size={13} /> {backend ? <>Check your inbox and spam folder. Each code works once.</> : <>Code expires in <span className="font-mono font-semibold text-ink">{mm}:{ss}</span></>}</span>
              {verifying && <span className="flex items-center gap-1.5 text-pine-700 font-medium"><Spinner size={12} /> Verifying…</span>}
            </div>
          </>
        ) : (
          <button className="btn-primary w-full" onClick={resend} disabled={cooldown > 0}>
            {cooldown > 0 ? `Send new code in ${cooldown}s` : 'Send new code'}
          </button>
        )}

        <div className="card p-3 text-[12px] text-ink-soft leading-relaxed">
          Didn't receive the code?{' '}
          {cooldown > 0
            ? <span className="text-ink-faint">Resend in <span className="font-mono font-semibold">{cooldown}s</span>.</span>
            : <button className="font-semibold text-pine-700 hover:underline cursor-pointer" onClick={resend}>Resend code</button>}
          {' · '}
          {changing ? (
            <span className="inline-flex items-center gap-1.5 align-middle">
              <input className="input !h-7 !w-44 !text-[12px] inline-block" placeholder="new@email.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} autoFocus />
              <button className="font-semibold text-pine-700 hover:underline cursor-pointer" onClick={doChangeEmail}>Save</button>
            </span>
          ) : (
            <button className="font-semibold text-pine-700 hover:underline cursor-pointer" onClick={() => { setChanging(true); setNewEmail(email); }}>Change email</button>
          )}
        </div>

        {/* Demo mail relay — stands in for the transactional SMTP provider.
            In production the six-digit code is delivered by the mail service
            alone and never appears in client state, URLs or logs. */}
        {relay && (
          <div className="border border-dashed border-brass-400/60 rounded-lg bg-brass-50/60 p-3.5 anim-fade">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-brass-700 flex items-center gap-1.5"><IcMail size={12} /> Demo mail relay · simulated delivery</p>
            <div className="mt-2 card !bg-white p-3">
              <p className="text-[11px] text-ink-faint">From: <span className="font-mono">verify@cortexa.app</span> · Subject: <span className="font-semibold text-ink">Verify your CORTEXA account</span></p>
              <p className="text-[12px] text-ink-soft mt-1.5">Your Cortexa verification code is:</p>
              <p className="font-mono font-bold text-[26px] tracking-[0.35em] text-pine-800 mt-1 select-all">{relay.code}</p>
              <p className="text-[10.5px] text-ink-faint mt-1.5">Valid for 10 minutes. If you didn't request this, you can ignore this email. Never share this code.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── post-verification setup wizard (also used for incomplete orgs) ──── */
export function SetupWizard() {
  const { me, org, completeSetup, departments, sector } = useStore();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState(org?.address ?? '');
  const [phone, setPhone] = useState(org?.phone ?? '');
  const [initials, setInitials] = useState(org?.logoInitials ?? (org?.name.slice(0, 2) ?? 'OR').toUpperCase());
  const [prefix, setPrefix] = useState(org?.refPrefix ?? (org?.name.slice(0, 3) ?? 'ORG').toUpperCase());
  const [deps, setDeps] = useState<{ name: string; code: string }[]>(
    departments.length ? departments.map((dp) => ({ name: dp.name, code: dp.code }))
      : sector?.departments?.some((x) => x.recommended) ? sector.departments.filter((x) => x.recommended).map((x) => ({ name: x.name, code: x.code }))
      : [
        { name: 'Administration', code: 'ADM' },
        { name: 'Programmes', code: 'PRG' },
        { name: 'Finance', code: 'FIN' },
      ],
  );
  // Departments the sector commonly has, offered but not forced: not every institution uses all of them.
  const suggestions = (sector?.departments ?? []).filter((x) => !deps.some((d) => d.code === x.code || d.name === x.name));
  const [invites, setInvites] = useState<string[]>(['']);
  const [err, setErr] = useState('');
  const country = COUNTRIES.find((c) => c.iso2 === (org?.country ?? me?.country));

  const STEPS = ['Organisation profile', 'Departments', 'Invite users', 'Reference format'];
  const year = new Date().getFullYear();

  const finish = async () => {
    setBusy(true); setErr('');
    await new Promise((r) => setTimeout(r, 600));
    const r = await completeSetup({
      address, phone: phone ? `${country?.dial ?? ''} ${phone}`.trim() : '',
      logoInitials: initials, refPrefix: prefix,
      departments: deps.filter((dp) => dp.name.trim() && dp.code.trim()),
      inviteEmails: invites.filter((e) => e.trim()),
    });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Unable to finish setup.');
  };

  const validStep = () => {
    if (step === 0) return address.trim().length > 0;
    if (step === 1) return deps.filter((dp) => dp.name.trim() && dp.code.trim()).length > 0;
    return true;
  };

  return (
    <div className="min-h-screen ledger-bg flex flex-col">
      <header className="px-6 py-4 border-b border-line flex items-center gap-3">
        <BrandHorizontal surface="onLight" height={34} />
        <p className="text-[11px] text-ink-faint border-l border-line pl-3">Setting up <span className="font-semibold text-ink">{org?.name}</span></p>
        <span className="ml-auto chip bg-moss-100 text-moss-700"><IcCheck size={11} /> Email verified</span>
      </header>

      <div className="flex-1 flex items-start justify-center p-6">
        <div className="w-full max-w-2xl anim-rise">
          <div className="flex items-center gap-1 mb-6" role="tablist" aria-label="Setup steps">
            {STEPS.map((s, i) => (
              <React.Fragment key={s}>
                <button onClick={() => i < step && setStep(i)} disabled={i > step}
                  className={cx('flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-semibold transition-colors',
                    i === step ? 'bg-pine-700 text-pine-50' : i < step ? 'text-pine-700 hover:bg-pine-50 cursor-pointer' : 'text-ink-faint')}>
                  <span className={cx('w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono border',
                    i === step ? 'border-pine-300' : i < step ? 'border-pine-600 bg-pine-600 text-white' : 'border-line')}>
                    {i < step ? <IcCheck size={10} /> : i + 1}
                  </span>
                  <span className="hidden sm:inline">{s}</span>
                </button>
                {i < STEPS.length - 1 && <span className={cx('h-px flex-1', i < step ? 'bg-pine-400' : 'bg-line')} />}
              </React.Fragment>
            ))}
          </div>

          <div className="card p-6">
            {err && <div className="mb-3"><Alert>{err}</Alert></div>}

            {step === 0 && (
              <div className="space-y-4 anim-fade">
                <div>
                  <h3 className="font-display font-bold text-[18px] text-ink">Organisation profile</h3>
                  <p className="text-[12.5px] text-ink-soft mt-1">This appears on registers, dispatches and meeting invitations.</p>
                </div>
                <Field label="Registered address" req>
                  <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, district, city" />
                </Field>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label={`Telephone (${country?.dial ?? 'dial code'})`} hint="Stored in normalised international format.">
                    <div className="flex gap-2">
                      <span className="input !w-20 text-center ref shrink-0">{country?.dial ?? '+'}</span>
                      <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, ''))} placeholder="803 123 4567" />
                    </div>
                  </Field>
                  <Field label="Logo initials" hint="Used for the workspace seal.">
                    <div className="flex items-center gap-3">
                      <span className="w-11 h-11 rounded-lg bg-pine-900 text-brass-400 font-display font-extrabold text-[16px] flex items-center justify-center shrink-0">{initials.slice(0, 3)}</span>
                      <input className="input" maxLength={3} value={initials} onChange={(e) => setInitials(e.target.value.toUpperCase())} />
                    </div>
                  </Field>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-3 anim-fade">
                <div>
                  <h3 className="font-display font-bold text-[18px] text-ink">Departments</h3>
                  <p className="text-[12.5px] text-ink-soft mt-1">{sector ? `Starting point for ${sector.name.toLowerCase()}. ` : ''}Each department gets a short code used in reference numbers and reporting. Rename, remove or add as your organisation needs.</p>
                </div>
                {deps.map((dp, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input className="input flex-1" placeholder="Department name" value={dp.name}
                      onChange={(e) => setDeps((d) => d.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <input className="input !w-24 text-center font-mono uppercase" maxLength={4} placeholder="CODE" value={dp.code}
                      onChange={(e) => setDeps((d) => d.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') } : x)))} />
                    <button type="button" aria-label="Remove department" className="btn-ghost btn-sm !px-2 !text-clay-600" disabled={deps.length <= 1}
                      onClick={() => setDeps((d) => d.filter((_, j) => j !== i))}><IcX size={13} /></button>
                  </div>
                ))}
                <button type="button" className="btn-ghost btn-sm" onClick={() => setDeps((d) => [...d, { name: '', code: '' }])}><IcPlus size={12} /> Add department</button>
                {suggestions.length > 0 && (
                  <div className="pt-2">
                    <p className="text-[11.5px] font-semibold text-ink-soft mb-1.5">Also common in {sector?.name?.toLowerCase()}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {suggestions.map((x) => (
                        <button key={x.key} type="button" className="chip bg-line-soft text-ink-soft hover:bg-pine-50 hover:text-pine-700 cursor-pointer"
                          onClick={() => setDeps((d) => [...d, { name: x.name, code: x.code }])}><IcPlus size={10} /> {x.name}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3 anim-fade">
                <div>
                  <h3 className="font-display font-bold text-[18px] text-ink">Invite your team</h3>
                  <p className="text-[12.5px] text-ink-soft mt-1">Optional — up to 20 seats on this plan. Invited users verify their email before activation and sign in with the temporary credential <span className="font-mono">cortexa</span>.</p>
                </div>
                {invites.map((em, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input className="input flex-1" type="email" placeholder="colleague@organisation.gov" value={em}
                      onChange={(e) => setInvites((v) => v.map((x, j) => (j === i ? e.target.value : x)))} />
                    <button type="button" aria-label="Remove invite" className="btn-ghost btn-sm !px-2 !text-clay-600" onClick={() => setInvites((v) => v.filter((_, j) => j !== i))}><IcX size={13} /></button>
                  </div>
                ))}
                <button type="button" className="btn-ghost btn-sm" disabled={invites.length >= 19} onClick={() => setInvites((v) => [...v, ''])}><IcPlus size={12} /> Add invite</button>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4 anim-fade">
                <div>
                  <h3 className="font-display font-bold text-[18px] text-ink">Reference number format</h3>
                  <p className="text-[12.5px] text-ink-soft mt-1">Every correspondence, document and matter is numbered automatically. Duplicates are impossible.</p>
                </div>
                <Field label="Organisation prefix" req hint="2–5 letters.">
                  <input className="input !w-40 font-mono uppercase" maxLength={5} value={prefix}
                    onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
                </Field>
                <div className="card !bg-pine-900 border-pine-800 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brass-400">Live preview</p>
                  <p className="font-mono text-[17px] text-white mt-1.5">{prefix || 'ORG'}/{deps[0]?.code || 'ADM'}/{year}/0001</p>
                  <p className="font-mono text-[12px] text-pine-300 mt-1">{prefix || 'ORG'}/OUT/{year}/0001 · {prefix || 'ORG'}/{deps[1]?.code || 'FIN'}/{year}/0001</p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between mt-6 pt-4 border-t border-line-soft">
              <button className="btn-ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy}>
                <IcChevL size={13} /> Back
              </button>
              {step < 3 ? (
                <button className="btn-primary" onClick={() => setStep((s) => s + 1)} disabled={!validStep()}>Continue</button>
              ) : (
                <button className="btn-brass" onClick={finish} disabled={busy || !prefix.trim()}>
                  {busy ? <><Spinner /> Preparing workspace…</> : <><IcSeal size={14} /> Open the registry</>}
                </button>
              )}
            </div>
          </div>
          <p className="text-[10.5px] text-ink-faint text-center mt-3">Signed in as {me?.name} · Organisation Admin — every setup action is written to the audit trail.</p>
        </div>
      </div>
      <ToastHost />
    </div>
  );
}

void [Tabs, RoleBadge];
