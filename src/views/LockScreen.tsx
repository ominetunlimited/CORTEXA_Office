import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { BrandHorizontal } from '../components/brand';
import { Avatar } from '../components/ui';
import { IcFingerprint, IcLock, IcLogout } from '../components/icons';
import { Spinner } from '../components/authbits';
import { BACKEND_MODE } from '../lib/supabase';
import { backgroundFor, checkPasswordOnServer } from '../lib/lock';
import { hashSecret, lockoutAfterFailures, verifySecret, type LoginAttemptState } from '../lib/security';
import { isEnrolled, verifyBiometric } from '../lib/biometrics';

/* Full-screen lock. Shows the organisation's name and mark, the CORTEXA logo in the corner and the background the person chose.
   The workspace behind it is inert, so nothing in it can be reached with the keyboard or a screen reader. */
export function LockScreen({ background, onUnlock }: { background: string; onUnlock: () => void }) {
  const { me, org, logout } = useStore();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const attempts = useRef<LoginAttemptState | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => new Date());
  const bio = !!me && isEnrolled(me.id);
  const bg = backgroundFor(background);
  const accent = org?.brand?.primary || '#0b8cd0';

  useEffect(() => { input.current?.focus(); const t = window.setInterval(() => setNow(new Date()), 15000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  if (!me) return null;

  const fail = () => {
    const r = lockoutAfterFailures(attempts.current);
    attempts.current = r.next;
    if (r.locked) { setWait(r.waitS); setErr(`Too many wrong attempts. Try again in ${r.waitS} seconds.`); }
    else setErr('That password is not correct.');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || wait > 0 || !pw) return;
    setBusy(true); setErr('');
    let ok = false;
    if (BACKEND_MODE) {
      const r = await checkPasswordOnServer(me.email, pw);
      ok = r.ok;
      if (!r.ok && r.error && !/not correct/.test(r.error)) { setErr(r.error); setBusy(false); setPw(''); return; }
    } else ok = verifySecret(pw, me.pwdHash ?? hashSecret('cortexa'));
    setBusy(false);
    if (ok) { attempts.current = undefined; setPw(''); onUnlock(); return; }
    setPw(''); fail(); input.current?.focus();
  };

  const useBiometric = async () => {
    setErr('');
    const r = await verifyBiometric(me.id);
    if (r.ok) { attempts.current = undefined; onUnlock(); } else setErr(r.reason ?? 'Biometric check failed. Use your password.');
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Screen locked" className="fixed inset-0 z-[100] text-white overflow-auto" data-testid="lock-screen"
      style={{ background: `#0b1b33 url(${bg.src}) center/cover no-repeat` }}>
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(8,20,42,.82), rgba(8,20,42,.68) 50%, rgba(8,20,42,.88))' }} aria-hidden="true" />
      <div className="relative min-h-full flex flex-col">
        <header className="flex items-start justify-between gap-4 p-5 sm:p-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-xl grid place-items-center overflow-hidden shrink-0 bg-white font-display font-extrabold text-[15px]" style={{ color: accent }}>
              {org?.logoUrl ? <img src={org.logoUrl} alt="" className="w-full h-full object-contain p-1.5" /> : (org?.logoInitials || org?.name?.slice(0, 2).toUpperCase() || '··')}
            </span>
            <div className="min-w-0">
              <p className="font-display font-bold text-[15px] truncate">{org?.name}</p>
              <p className="text-[12px] text-white/70">Workspace locked</p>
            </div>
          </div>
          <BrandHorizontal surface="onDark" height={38} className="shrink-0 hidden sm:block" />
        </header>

        <main className="flex-1 grid place-items-center px-5 pb-10">
          <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-[#0f2347]/85 border border-white/15 backdrop-blur p-6 text-center shadow-2xl">
            <p className="font-mono text-[34px] leading-none tracking-tight" aria-hidden="true">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
            <p className="text-[12px] text-white/60 mt-1" aria-hidden="true">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <div className="mt-5 flex flex-col items-center gap-1.5">
              <Avatar name={me.name} color={me.color} size={64} photo={me.photo} />
              <p className="font-semibold text-[15px]">{me.name}</p>
              <p className="text-[12px] text-white/60 break-all">{me.email}</p>
            </div>
            <label htmlFor="lock-pw" className="sr-only">Password</label>
            <div className="mt-4 relative">
              <IcLock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/50" />
              <input id="lock-pw" ref={input} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)}
                placeholder="Password to unlock" disabled={busy || wait > 0}
                className="w-full rounded-lg bg-white/10 border border-white/25 pl-9 pr-3 py-2.5 text-[14px] text-white placeholder:text-white/45 outline-none focus:border-white focus:ring-2 focus:ring-white/40" />
            </div>
            <p role="alert" aria-live="assertive" className="min-h-[18px] mt-2 text-[12.5px] text-[#ffb4a8]">{err}</p>
            <button type="submit" disabled={busy || wait > 0 || !pw} className="mt-1 w-full rounded-lg bg-white text-[#0b1b33] font-semibold text-[14px] py-2.5 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2">
              {busy ? <><Spinner /> Checking…</> : wait > 0 ? `Wait ${wait}s` : 'Unlock'}
            </button>
            {bio && (
              <button type="button" onClick={useBiometric} className="mt-2 w-full rounded-lg border border-white/30 text-[13.5px] py-2.5 hover:bg-white/10 cursor-pointer flex items-center justify-center gap-2">
                <IcFingerprint size={16} /> Unlock with fingerprint or face
              </button>
            )}
            <button type="button" onClick={() => logout()} className="mt-4 text-[12.5px] text-white/70 hover:text-white inline-flex items-center gap-1.5 cursor-pointer">
              <IcLogout size={13} /> Sign out instead
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}
