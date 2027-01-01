import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_MODE } from '../lib/config';
import { useStore } from '../lib/store';
import { BrandHorizontal, BrandHorizontalAuto } from '../components/brand';
import { GeometricField } from '../components/GeometricField';
import { IcChevL, IcChevR, IcCheck, IcMail, IcClock, IcSeal, IcPlus, IcX } from '../components/icons';
import { Field, RoleBadge, ToastHost, Tabs } from '../components/ui';
import { OtpInput, PasswordField, Spinner, Alert } from '../components/authbits';
import { cx, pad } from '../lib/utils';
import { maskEmail, OTP_RULES, isValidEmail, COUNTRIES } from '../lib/security';
import { requestPasswordReset } from '../lib/identity';
import { Onboarding } from './Onboarding';
import {
  WELCOME_BACK_SHOWCASE,
  ORG_BRANDING_EVENT,
  loadOrgBranding,
  hasCustomOrgBranding,
  brandInitials,
  type OrgBranding,
} from '../lib/org-branding';

type AuthScreen = 'signin' | 'register' | 'verify' | 'forgot';

function OrgMark({ brand, size }: { brand: OrgBranding; size: number }) {
  return (
    <span
      className="rounded-[13px] grid place-items-center overflow-hidden shrink-0 font-display font-extrabold border border-line bg-card text-[var(--accent)]"
      style={{ width: size, height: size, fontSize: size * 0.32 }}
    >
      {brand.logo ? <img src={brand.logo} alt={brand.name || 'Organisation logo'} className="w-full h-full object-contain p-1.5" /> : brandInitials(brand.name || 'CO')}
    </span>
  );
}

export function Login({ initialScreen = 'signin', onHome, invite }: { initialScreen?: 'signin' | 'register'; onHome?: () => void; invite?: { email: string; org: string; role: string } }) {
  const { db, demoLogin, backend } = useStore();
  const [screen, setScreen] = useState<AuthScreen>(initialScreen);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [brand, setBrand] = useState<OrgBranding>(loadOrgBranding);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    const sync = () => setBrand(loadOrgBranding());
    window.addEventListener(ORG_BRANDING_EVENT, sync);
    return () => window.removeEventListener(ORG_BRANDING_EVENT, sync);
  }, []);

  useEffect(() => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const iv = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % WELCOME_BACK_SHOWCASE.length);
    }, 6500);
    return () => window.clearInterval(iv);
  }, []);

  const demoAccounts = useMemo(
    () => db.users.filter((u) => u.orgId === 'org_demo' && ['u_1', 'u_2', 'u_3', 'u_4'].includes(u.id)),
    [db.users],
  );
  const branded = hasCustomOrgBranding(brand) && brand.placements.signIn !== false;
  const orgName = brand.name || 'CORTEXA Office';
  const orgDesc = brand.desc || 'Sign in with your institutional account';
  const activeSlide = WELCOME_BACK_SHOWCASE[slideIdx];

  if (screen === 'register') return <><Onboarding invite={invite} onReset={backend ? (em) => { setVerifyEmail(em); setScreen('forgot'); } : undefined} onSignIn={() => setScreen('signin')} onHome={onHome} onVerify={(em) => { setVerifyEmail(em); setScreen('verify'); }} /><ToastHost /></>;

  return (
    <div
      className="min-h-screen bg-paper relative overflow-x-clip md:grid md:grid-cols-[minmax(320px,.92fr)_1.08fr] lg:grid-cols-[minmax(400px,1fr)_1fr] md:gap-5 md:p-5"
      style={{ '--accent': brand.accent } as React.CSSProperties}
    >
      <GeometricField variant="workspace" className="opacity-[0.1]" />
      <BrandPanel
        brand={brand}
        branded={branded}
        orgName={orgName}
        orgDesc={orgDesc}
        slideIdx={slideIdx}
        onSelectSlide={setSlideIdx}
      />
      <main id="main-content" tabIndex={-1} className="relative z-10 grid grid-cols-[minmax(0,1fr)] place-items-start md:place-items-center px-5 py-6 md:px-6 md:py-8 outline-none min-w-0">
        <div className="w-full max-w-[430px] anim-rise">
          <div className="md:hidden mb-5 flex items-center justify-between gap-3">
            {branded ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <OrgMark brand={brand} size={36} />
                <span className="font-display font-bold text-[15px] text-ink truncate">{orgName}</span>
              </div>
            ) : (
              <BrandHorizontalAuto height={34} />
            )}
          </div>
          {onHome && <button type="button" onClick={onHome} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-ink-soft hover:text-ink mb-4 cursor-pointer"><IcChevL size={13} /> Back to welcome</button>}

          {/* Mobile rotating office visual */}
          <div className="md:hidden relative rounded-2xl overflow-hidden mb-5 aspect-[16/9] border border-line bg-[#170f42]">
            {WELCOME_BACK_SHOWCASE.map((img, i) => (
              <img
                key={img.key}
                src={img.src}
                alt=""
                aria-hidden="true"
                className={cx('absolute inset-0 w-full h-full object-cover transition-opacity duration-1000', i === slideIdx ? 'opacity-100' : 'opacity-0')}
              />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-[#130e36]/85 via-[#130e36]/20 to-transparent" />
            <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
              <div className="min-w-0">
                <p className="font-display font-bold text-[14px] leading-tight">Welcome back.</p>
                <p className="text-[11px] text-white/80 truncate">{activeSlide.caption}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {WELCOME_BACK_SHOWCASE.map((img, i) => (
                  <button
                    key={img.key}
                    type="button"
                    aria-label={`View image ${i + 1}: ${img.label}`}
                    onClick={() => setSlideIdx(i)}
                    className={cx('h-1.5 rounded-full transition-all cursor-pointer', i === slideIdx ? 'w-5 bg-[#05e1f7]' : 'w-1.5 bg-white/50')}
                  />
                ))}
              </div>
            </div>
          </div>

          {screen === 'signin' && <SignIn onForgot={backend ? (em) => { setVerifyEmail(em); setScreen('forgot'); } : undefined} onRegister={() => setScreen('register')} onVerify={(em) => { setVerifyEmail(em); setScreen('verify'); }} demoAccounts={demoAccounts} demoLogin={demoLogin} />}
          {screen === 'forgot' && <Forgot initialEmail={verifyEmail} onBack={() => setScreen('signin')} />}
          {screen === 'verify' && <Verify email={verifyEmail} onChangeEmail={() => setScreen('register')} onDone={() => setScreen('signin')} />}

          <p className="text-center text-[10.5px] text-ink-faint mt-6">
            Organisation branding is configured inside Organisation Admin once signed in.
          </p>
        </div>
      </main>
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

/* ── Welcome Back side panel: 5 rotating office images + dynamic geometry + org logo once configured inside ── */
function BrandPanel({
  brand,
  branded,
  orgName,
  orgDesc,
  slideIdx,
  onSelectSlide,
}: {
  brand: OrgBranding;
  branded: boolean;
  orgName: string;
  orgDesc: string;
  slideIdx: number;
  onSelectSlide: (idx: number) => void;
}) {
  const slide = WELCOME_BACK_SHOWCASE[slideIdx];
  return (
    <aside
      className="hidden md:flex flex-col relative overflow-hidden rounded-[22px] text-white p-8 lg:p-10 min-h-[calc(100vh-40px)]"
      style={{ background: '#140e38' }}
    >
      {/* 5 Rotating State-of-the-Art Office Images */}
      {WELCOME_BACK_SHOWCASE.map((img, i) => (
        <img
          key={img.key}
          src={img.src}
          alt=""
          aria-hidden="true"
          className={cx(
            'pointer-events-none absolute inset-0 w-full h-full object-cover transition-all duration-[1200ms] ease-out',
            i === slideIdx ? 'opacity-72 scale-100' : 'opacity-0 scale-105',
          )}
        />
      ))}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#130e36]/86 via-[#130e36]/38 to-[#130e36]/92"
      />
      <GeometricField variant="hero" />

      {/* Top identity: displays the organisation's logo once configured inside the app */}
      <div className="relative z-10 flex items-center gap-3">
        {branded ? (
          <>
            <span className="size-[48px] rounded-xl bg-white grid place-items-center overflow-hidden shrink-0 shadow-lg font-display font-extrabold text-[15px]" style={{ color: brand.accent }}>
              {brand.logo ? <img src={brand.logo} alt={orgName} className="w-full h-full object-contain p-1.5" /> : brandInitials(orgName)}
            </span>
            <div className="min-w-0">
              <p className="font-display font-bold text-[15px] leading-tight truncate">{orgName}</p>
              <p className="text-[11px] text-white/75 truncate">{orgDesc}</p>
            </div>
          </>
        ) : (
          <BrandHorizontal surface="onDark" height={38} />
        )}
      </div>

      {/* Middle editorial greeting */}
      <div className="relative z-10 my-auto py-8">
        <p className="font-mono text-[9.5px] tracking-[0.18em] text-[#05e1f7]">YOUR WORKSPACE AWAITS</p>
        <h1 className="font-editorial font-medium text-[clamp(40px,4vw,58px)] leading-[1.01] tracking-[-0.045em] mt-3.5 mb-3.5">
          Welcome back.
        </h1>
        <p className="text-[13.5px] leading-[1.75] text-[#dcdaec] max-w-[24rem]">
          Pick up where your team left off. Documents, correspondence, messages, approvals, and records are ready when you are.
        </p>
      </div>

      {/* Bottom rotating image caption & controls */}
      <div className="relative z-10 flex items-center justify-between gap-4 pt-4 border-t border-white/15">
        <div className="min-w-0">
          <p className="font-mono text-[10px] tracking-[0.1em] uppercase text-[#05e1f7]">{slide.label}</p>
          <p className="text-[12px] text-white/80 truncate mt-0.5">{slide.caption}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Previous office image"
            onClick={() => onSelectSlide((slideIdx - 1 + WELCOME_BACK_SHOWCASE.length) % WELCOME_BACK_SHOWCASE.length)}
            className="w-8 h-8 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 grid place-items-center cursor-pointer transition-colors"
          >
            <IcChevL size={14} />
          </button>
          <div className="flex items-center gap-1.5 px-1">
            {WELCOME_BACK_SHOWCASE.map((img, i) => (
              <button
                key={img.key}
                type="button"
                aria-label={`Show ${img.label}`}
                onClick={() => onSelectSlide(i)}
                className={cx('h-1.5 rounded-full transition-all cursor-pointer', i === slideIdx ? 'w-5 bg-[#05e1f7]' : 'w-1.5 bg-white/45 hover:bg-white/80')}
              />
            ))}
          </div>
          <button
            type="button"
            aria-label="Next office image"
            onClick={() => onSelectSlide((slideIdx + 1) % WELCOME_BACK_SHOWCASE.length)}
            className="w-8 h-8 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 grid place-items-center cursor-pointer transition-colors"
          >
            <IcChevR size={14} />
          </button>
        </div>
      </div>
    </aside>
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
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const address = email.trim().toLowerCase();

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(address)) { setErr('Enter a valid email address.'); return; }
    setErr(''); setBusy(true);
    const r = await requestPasswordReset(address);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The email could not be sent. Try again.'); return; }
    setSent(true);
  };
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Account recovery</p>
      <h2 className="font-display font-extrabold text-[28px] text-ink tracking-[-0.04em] mt-2">Reset your password.</h2>
      {!sent ? (
        <form className="space-y-3.5 mt-4" onSubmit={send} noValidate>
          {err && <Alert>{err}</Alert>}
          <Field label="Your account email" req>
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Sending…</> : 'Email me a reset link'}</button>
          <button type="button" className="btn-ghost w-full" onClick={onBack}>Back to sign in</button>
        </form>
      ) : (
        <div className="space-y-3.5 mt-4">
          <p className="text-[13px] text-ink-soft">If an account exists for {address}, an email with a reset link is on its way. Open the link to choose a new password. Check your spam folder too.</p>
          <button type="button" className="btn-primary w-full" onClick={onBack}>Back to sign in</button>
          <button type="button" className="btn-ghost w-full" onClick={() => setSent(false)}>Send it again</button>
        </div>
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
