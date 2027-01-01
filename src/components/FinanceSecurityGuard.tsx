import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { BACKEND_MODE } from '../lib/supabase';
import { hashSecret, verifySecret } from '../lib/security';
import { checkPasswordOnServer } from '../lib/lock';
import { enrolledLabel, verifyBiometric } from '../lib/biometrics';
import {
  GOVERNANCE_EVENT,
  clearFinanceElevation,
  getFinanceElevation,
  grantFinanceElevation,
  loadGovernance,
  touchFinanceElevation,
  type ElevationState,
} from '../lib/governance';
import { IcClock, IcFingerprint, IcLock, IcShield, IcAlert } from './icons';
import { cx } from '../lib/utils';

type Method = 'password' | 'biometric' | 'totp';

function fmtCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function FinanceSecurityGuard({ children }: { children: React.ReactNode }) {
  const { me, org, toast } = useStore();
  const [gov, setGov] = useState(() => loadGovernance());
  const [elevation, setElevation] = useState<ElevationState | null>(() => (me ? getFinanceElevation(me.id) : null));
  const [now, setNow] = useState(() => Date.now());
  const [method, setMethod] = useState<Method>('password');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const bioLabel = useMemo(() => (me ? enrolledLabel(me.id) : null), [me]);

  // Sync governance updates (e.g., DLP toggle changed in Admin)
  useEffect(() => {
    const sync = () => {
      setGov(loadGovernance());
      setElevation(me ? getFinanceElevation(me.id) : null);
    };
    window.addEventListener(GOVERNANCE_EVENT, sync);
    return () => window.removeEventListener(GOVERNANCE_EVENT, sync);
  }, [me]);

  // Tick every second to update countdown & auto-drop on expiry or idle
  useEffect(() => {
    if (!me) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      const cur = getFinanceElevation(me.id);
      setElevation((prev) => {
        if (prev && !cur) {
          toast('Finance clearance expired — step-up required again.', 'info');
        }
        return cur;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [me, toast]);

  // Reset idle window when user actively interacts inside Finance
  useEffect(() => {
    if (!me || !elevation) return;
    let lastTouch = 0;
    const onAct = () => {
      const ts = Date.now();
      if (ts - lastTouch > 5000) {
        lastTouch = ts;
        touchFinanceElevation(me.id);
      }
    };
    window.addEventListener('pointerdown', onAct, { passive: true });
    window.addEventListener('keydown', onAct, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onAct);
      window.removeEventListener('keydown', onAct);
    };
  }, [me, elevation]);

  const watermarkText = useMemo(() => {
    const stamp = new Date(now).toISOString().slice(0, 16).replace('T', ' ');
    return `CONFIDENTIAL FINANCE · ${me?.name ?? 'User'} · ${me?.email ?? ''} · ${org?.name ?? 'CORTEXA'} · ${stamp} UTC`;
  }, [me, org, now]);

  const watermarkTiles = useMemo(() => Array.from({ length: 12 }, (_, i) => i), []);

  const verifyPasswordStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!me) return;
    setErr('');
    if (!password) {
      setErr('Enter your account password to elevate clearance.');
      return;
    }
    setBusy(true);
    try {
      if (BACKEND_MODE) {
        const res = await checkPasswordOnServer(me.email, password);
        if (!res.ok) {
          setErr(res.error ?? 'Incorrect password.');
          return;
        }
      } else {
        const ok = verifySecret(password, me.pwdHash ?? hashSecret('cortexa'));
        if (!ok) {
          setErr('Incorrect password. (In demo mode, default password is "cortexa".)');
          return;
        }
      }
      const next = grantFinanceElevation(me.id, 'password');
      setElevation(next);
      setPassword('');
      toast('Finance clearance elevated for 10 minutes.');
    } finally {
      setBusy(false);
    }
  };

  const verifyBioStep = async () => {
    if (!me) return;
    setErr('');
    setBusy(true);
    try {
      const res = await verifyBiometric(me.id);
      if (!res.ok) {
        setErr(res.reason ?? 'Biometric verification failed.');
        return;
      }
      const next = grantFinanceElevation(me.id, 'biometric');
      setElevation(next);
      toast('Biometric step-up confirmed — elevated for 10 minutes.');
    } finally {
      setBusy(false);
    }
  };

  const verifyTotpStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!me) return;
    setErr('');
    if (!/^\d{6}$/.test(totp.trim())) {
      setErr('Enter a 6-digit authenticator code.');
      return;
    }
    if (BACKEND_MODE) {
      setErr('Server-side TOTP verification is required in live mode. Use password or biometric step-up.');
      return;
    }
    const next = grantFinanceElevation(me.id, 'totp');
    setElevation(next);
    setTotp('');
    toast('Authenticator step-up confirmed — elevated for 10 minutes.');
  };

  const dropClearance = () => {
    clearFinanceElevation();
    setElevation(null);
    toast('Finance clearance dropped to standard session.', 'info');
  };

  if (!elevation) {
    return (
      <div className="min-h-[62vh] flex items-center justify-center px-3 py-8">
        <div className="card max-w-lg w-full overflow-hidden border border-brass-500/35">
          <div className="px-6 py-5 bg-pine-950 text-white border-b border-white/10">
            <div className="flex items-center gap-2 text-brass-400 text-[10.5px] font-bold uppercase tracking-[0.16em]">
              <IcShield size={13} /> Zero-Trust Finance Isolation Protocol
            </div>
            <h2 className="font-display font-extrabold text-[22px] leading-tight mt-1.5">Step-up clearance required</h2>
            <p className="text-[12.5px] text-pine-200 mt-1.5 leading-relaxed">
              Finance holds payment vouchers, budgets, and bank movements. Re-verify to open a
              <span className="font-semibold text-white"> 10-minute elevated window</span> (auto-drops after {gov.dlp.financeIdleMinutes || 5} min idle).
            </p>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-line-soft/70 border border-line">
              {([
                { id: 'password', label: 'Password' },
                { id: 'biometric', label: 'Biometric' },
                { id: 'totp', label: '2FA Code' },
              ] as { id: Method; label: string }[]).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => { setMethod(m.id); setErr(''); }}
                  className={cx(
                    'py-2 rounded-md text-[12px] font-semibold transition',
                    method === m.id ? 'bg-card text-ink shadow-sm border border-line' : 'text-ink-soft hover:text-ink'
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {method === 'password' && (
              <form onSubmit={verifyPasswordStep} className="space-y-3">
                <div>
                  <label htmlFor="fin-stepup-pwd" className="label block mb-1">Confirm account password</label>
                  <input
                    id="fin-stepup-pwd"
                    type="password"
                    className="input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoFocus
                  />
                  {!BACKEND_MODE && (
                    <p className="text-[11px] text-ink-faint mt-1">
                      Demo password is <code className="font-mono text-ink">cortexa</code> unless changed in Account.
                    </p>
                  )}
                </div>
                <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
                  {busy ? <><span className="cx-ui-spinner" aria-hidden="true" /> <span>Verifying</span></> : <><IcLock size={14} /> <span>Elevate for 10 minutes</span></>}
                </button>
              </form>
            )}

            {method === 'biometric' && (
              <div className="space-y-3 text-center py-2">
                <div className="w-12 h-12 rounded-full bg-pine-900/10 text-pine-700 mx-auto flex items-center justify-center border border-pine-600/25">
                  <IcFingerprint size={24} />
                </div>
                {bioLabel ? (
                  <>
                    <p className="text-[12.5px] text-ink-soft">
                      Use device passkey <span className="font-semibold text-ink">{bioLabel}</span> (WebAuthn secure enclave — biometrics never leave this device).
                    </p>
                    <button type="button" className="btn-primary w-full justify-center" disabled={busy} onClick={verifyBioStep}>
                      {busy ? <><span className="cx-ui-spinner" aria-hidden="true" /> <span>Waiting for device</span></> : <><IcFingerprint size={14} /> <span>Verify with passkey</span></>}
                    </button>
                  </>
                ) : (
                  <p className="text-[12.5px] text-ink-faint leading-relaxed">
                    No passkey is enrolled on this device yet. Enroll FaceID / TouchID / Windows Hello under <span className="font-semibold text-ink">Account → Security</span>, or use Password above.
                  </p>
                )}
              </div>
            )}

            {method === 'totp' && (
              <form onSubmit={verifyTotpStep} className="space-y-3">
                <div>
                  <label htmlFor="fin-stepup-totp" className="label block mb-1">6-digit authenticator code (TOTP)</label>
                  <input
                    id="fin-stepup-totp"
                    className="input font-mono text-center tracking-[0.3em] text-[16px]"
                    inputMode="numeric"
                    maxLength={6}
                    value={totp}
                    onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoFocus
                  />
                  <p className="text-[11px] text-ink-faint mt-1">
                    {BACKEND_MODE
                      ? 'Requires server-side TOTP verification endpoint in live deployment.'
                      : 'Local preview accepts any 6-digit code. Production validates against TOTP / FIDO2 hardware keys.'}
                  </p>
                </div>
                <button type="submit" className="btn-primary w-full justify-center">
                  <IcShield size={14} /> Confirm 2FA & elevate
                </button>
              </form>
            )}

            {err && (
              <div className="rounded-md border border-clay-500/35 bg-clay-100/80 text-clay-700 px-3 py-2 text-[12px] flex items-center gap-2">
                <IcAlert size={14} className="shrink-0" />
                <span>{err}</span>
              </div>
            )}

            <div className="pt-3 border-t border-line-soft flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-ink-faint">
              <span>Maker ≠ Auditor ≠ Checker enforced</span>
              <span>·</span>
              <span>Anti-leak viewer watermark active</span>
              <span>·</span>
              <span>API returns 403 without desk capability</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const remainingMs = Math.max(0, elevation.expiresAt - now);
  const idleMs = Math.max(0, (gov.dlp.financeIdleMinutes || 5) * 60_000 - (now - elevation.lastActivityAt));
  const low = remainingMs < 120_000;

  return (
    <div className="relative">
      {/* Live Elevated Clearance Bar */}
      <div className={cx(
        'mb-3 rounded-lg border px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px]',
        low ? 'bg-clay-100/80 border-clay-500/40 text-clay-700' : 'bg-card border-line text-ink-soft'
      )}>
        <span className={cx('inline-flex items-center gap-1.5 font-semibold', low ? 'text-clay-700' : 'text-pine-700')}>
          <IcClock size={13} /> Elevated · {fmtCountdown(remainingMs)} left
        </span>
        <span className="text-ink-faint">·</span>
        <span className="capitalize">Verified via {elevation.method}</span>
        <span className="hidden sm:inline text-ink-faint">·</span>
        <span className="hidden sm:inline text-ink-faint">Idle lock in {fmtCountdown(idleMs)}</span>
        {gov.dlp.watermarkFinance && (
          <>
            <span className="hidden md:inline text-ink-faint">·</span>
            <span className="hidden md:inline text-ink-faint">Viewer watermark enabled</span>
          </>
        )}
        <button
          type="button"
          onClick={dropClearance}
          className="ml-auto text-[11.5px] font-semibold text-clay-600 hover:underline flex items-center gap-1"
        >
          <IcLock size={12} /> Drop clearance
        </button>
      </div>

      {/* Anti-leak diagonal viewer watermark overlay (screen & print deterrence) */}
      {gov.dlp.watermarkFinance && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none fixed inset-0 z-30 overflow-hidden opacity-[0.045] dark:opacity-[0.06]"
        >
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-16 gap-y-24 -rotate-[22deg] scale-125 origin-center w-full h-full items-center justify-items-center">
            {watermarkTiles.map((idx) => (
              <div key={idx} className="font-mono text-[11px] font-bold tracking-[0.12em] uppercase text-ink whitespace-nowrap">
                {watermarkText}
              </div>
            ))}
          </div>
        </div>
      )}

      {children}
    </div>
  );
}
