import { useState } from 'react';
import { useStore } from '../lib/store';
import { BrandHorizontalAuto } from '../components/brand';
import { Alert, Spinner } from '../components/authbits';

/* Shown after a successful sign-in when the person is already signed in on two other devices. They have just proved who
   they are on this device, so they choose which of the others to sign out. Nothing in the workspace is shown until then. */
export function DeviceLimit() {
  const { authState, chooseDeviceToSignOut, logout } = useStore();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const devices = authState.devices ?? [];
  const max = authState.max ?? 2;

  const pick = async (id: string) => {
    setBusy(id); setErr('');
    const r = await chooseDeviceToSignOut(id);
    if (!r.ok) { setErr(r.error ?? 'Could not sign that device out.'); setBusy(''); }
  };

  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-5">
      <main id="main-content" tabIndex={-1} className="w-full max-w-[520px] bg-card border border-line rounded-3xl shadow-xl p-7 md:p-9 outline-none">
        <BrandHorizontalAuto height={30} />
        <h1 className="font-display font-extrabold text-[24px] tracking-[-0.03em] mt-6 mb-1.5">You are signed in on {max} devices already.</h1>
        <p className="text-[13px] text-ink-soft mb-5">
          For your security, {authState.email ?? 'this account'} can be signed in on {max} devices at a time. Choose one to sign out, and this device will take its place. The device you choose loses access straight away.
        </p>
        {err && <div className="mb-3"><Alert>{err}</Alert></div>}
        <ul className="space-y-2.5" aria-label="Devices signed in">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 border border-line rounded-xl px-4 py-3">
              <span className="flex-1 min-w-0">
                <span className="block text-[13.5px] font-semibold text-ink truncate">{d.label}</span>
                <span className="block text-[11.5px] text-ink-faint">Last active {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'unknown'}</span>
              </span>
              <button className="btn-ghost btn-sm !text-clay-600" onClick={() => pick(d.id)} disabled={busy !== ''} aria-label={`Sign out ${d.label}`}>
                {busy === d.id ? <><Spinner /> Signing out…</> : 'Sign out this device'}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn-ghost w-full mt-5" onClick={() => logout()} disabled={busy !== ''}>Cancel and sign out here</button>
      </main>
    </div>
  );
}
