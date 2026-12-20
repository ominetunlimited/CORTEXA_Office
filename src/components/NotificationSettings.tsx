/* Notification preferences (Account) and organisation delivery policy with the failure queue (Administration). Stage 8.
   Only available against the live backend: email and push are sent by the server, so the demo has nothing to configure. */
import { nativePushSupported, nativePushState, enableNativePush, disableNativePush, type NativePushState } from '../platform/push';
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import * as ns from '../lib/notif-service';
import { Toggle, EmptyState } from './ui';
import { Spinner, Alert } from './authbits';
import { relTime } from '../lib/utils';

const FREQ: { id: ns.EmailFrequency; label: string; hint: string }[] = [
  { id: 'immediate', label: 'As they happen', hint: 'One email for each item.' },
  { id: 'daily', label: 'Daily summary', hint: 'One email at 08:00 in your time zone. Critical items still arrive at once.' },
  { id: 'off', label: 'No email', hint: 'Critical items set by your organisation still arrive.' },
];
const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const zones = (): string[] => { try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { return []; } };

export function NotificationPreferences() {
  const { me, backend, toast } = useStore();
  const orgId = me?.orgId ?? '';
  const [s, setS] = useState<ns.MySettings | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [push, setPush] = useState<ns.PushState>('off');
  const phone = nativePushSupported();
  const [phoneState, setPhoneState] = useState<NativePushState>('unsupported');
  const load = useCallback(async () => {
    const r = await ns.mySettings(orgId);
    if (r.ok && r.data) { setS(r.data.tz === 'UTC' && !r.data.quietStart ? { ...r.data, tz: browserTz() } : r.data); setErr(''); } else setErr(r.error ?? 'Could not load your settings.');
    setPush(await ns.pushState());
    if (phone) setPhoneState(await nativePushState());
  }, [orgId, phone]);
  useEffect(() => { if (backend && orgId) void load(); }, [backend, orgId, load]);

  if (!backend) return <div className="card p-4 max-w-2xl"><p className="text-[13px] text-ink-soft">Email and browser notifications are sent by the live workspace. This demonstration only shows the in-app inbox, so there is nothing to set up here.</p></div>;
  if (err && !s) return <Alert kind="error">{err}</Alert>;
  if (!s) return <div className="p-6"><Spinner /></div>;

  const upd = (patch: Partial<ns.MySettings>) => setS({ ...s, ...patch });
  const setCh = (cat: ns.Category, k: 'email' | 'push', v: boolean) => upd({ channels: s.channels.map((c) => (c.category === cat ? { ...c, [k]: v } : c)) });
  const save = async () => {
    setBusy(true);
    const r = await ns.saveSettings(orgId, s);
    setBusy(false);
    if (r.ok) toast('Notification settings saved'); else toast(r.error ?? 'Could not save.', 'error');
  };
  const togglePush = async (on: boolean) => {
    setBusy(true);
    const r = on ? await ns.enablePush() : await ns.disablePush();
    setBusy(false);
    if (!r.ok) toast(r.error ?? 'That could not be done.', 'error'); else toast(on ? 'This browser will now receive notifications' : 'Browser notifications turned off for this device');
    await load();
  };
  const togglePhone = async (on: boolean) => {
    setBusy(true);
    const r = on ? await enableNativePush() : (await disableNativePush(), { ok: true } as { ok: boolean; error?: string });
    setBusy(false);
    if (!r.ok) toast(r.error ?? 'That could not be done.', 'error'); else toast(on ? 'This phone will now receive notifications' : 'Notifications turned off for this phone');
    await load();
  };
  const phoneNote: Record<NativePushState, string> = {
    unsupported: 'This device cannot receive phone notifications.',
    denied: 'Notifications are blocked for CORTEXA in the phone settings. Allow them under Settings, Apps, CORTEXA, Notifications, then come back.',
    off: 'Off on this phone.', on: 'On for this phone. Alerts say only that something needs your attention; the details stay inside CORTEXA.',
  };
  const pushNote: Record<ns.PushState, string> = {
    unsupported: 'This browser cannot receive push notifications.',
    'not-configured': 'Browser notifications have not been set up for this workspace yet. Ask your administrator.',
    denied: 'Notifications are blocked for this site in the browser. Allow them in the browser\'s site settings, then come back.',
    off: 'Off on this device.', on: 'On for this device.',
  };
  const tzList = zones();

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="card p-4">
        <p className="label">Where you are told</p>
        <p className="text-[12.5px] text-ink-soft mb-3">The in-app inbox always works. Emails and browser alerts never contain the details of an item, only what kind it is and a link that checks your access when you open it.</p>
        <table className="w-full">
          <thead><tr><th className="th">Category</th><th className="th text-center">Email</th><th className="th text-center">Browser</th></tr></thead>
          <tbody>
            {s.channels.map((c) => (
              <tr key={c.category}>
                <td className="td font-medium text-ink">{c.category}{c.critical && <span className="chip ml-2 bg-brass-100 text-brass-700" title="Your organisation treats this as critical: it cannot be switched off or delayed">Critical</span>}</td>
                <td className="td text-center"><span className="inline-flex justify-center"><Toggle checked={c.critical || c.email} disabled={c.critical || !s.policy.emailEnabled} onChange={(v) => setCh(c.category, 'email', v)} /></span></td>
                <td className="td text-center"><span className="inline-flex justify-center"><Toggle checked={c.critical || c.push} disabled={c.critical || !s.policy.pushEnabled} onChange={(v) => setCh(c.category, 'push', v)} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {(!s.policy.emailEnabled || !s.policy.pushEnabled) && <p className="text-[12px] text-ink-faint mt-2">Your organisation has switched off {!s.policy.emailEnabled && !s.policy.pushEnabled ? 'email and browser notifications' : !s.policy.emailEnabled ? 'email notifications' : 'browser notifications'}.</p>}
      </div>

      <div className="card p-4">
        <p className="label">Email frequency</p>
        <div className="grid gap-2 mt-1" role="radiogroup" aria-label="Email frequency">
          {FREQ.map((f) => (
            <label key={f.id} className="flex items-start gap-2 text-[13px] cursor-pointer">
              <input type="radio" name="freq" className="mt-1" checked={s.emailFrequency === f.id} onChange={() => upd({ emailFrequency: f.id })} />
              <span><span className="font-medium text-ink">{f.label}</span><span className="block text-[12px] text-ink-faint">{f.hint}</span></span>
            </label>
          ))}
        </div>
      </div>

      <div className="card p-4">
        <p className="label">Quiet hours</p>
        <p className="text-[12.5px] text-ink-soft mb-2">Ordinary emails and browser alerts wait until quiet hours end. Critical items ignore them. Leave both empty for none.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[12px] text-ink-faint">From<input type="time" className="input mt-1" value={s.quietStart} onChange={(e) => upd({ quietStart: e.target.value })} /></label>
          <label className="text-[12px] text-ink-faint">Until<input type="time" className="input mt-1" value={s.quietEnd} onChange={(e) => upd({ quietEnd: e.target.value })} /></label>
          <label className="text-[12px] text-ink-faint">Time zone
            <input className="input mt-1" list="tz-list" value={s.tz} onChange={(e) => upd({ tz: e.target.value })} />
            <datalist id="tz-list">{tzList.map((z) => <option key={z} value={z} />)}</datalist>
          </label>
          {(s.quietStart || s.quietEnd) && <button className="btn-ghost" onClick={() => upd({ quietStart: '', quietEnd: '' })}>Clear</button>}
        </div>
      </div>

      {phone ? (
        <div className="card p-4 flex items-center gap-3">
          <div className="flex-1">
            <p className="label">Notifications on this phone</p>
            <p className="text-[12.5px] text-ink-soft">{phoneNote[phoneState]}{s.pushDevices > 0 && ` ${s.pushDevices} device${s.pushDevices === 1 ? ' is' : 's are'} registered in total.`}</p>
          </div>
          <Toggle checked={phoneState === 'on'} disabled={busy || phoneState === 'unsupported' || phoneState === 'denied'} onChange={(v) => void togglePhone(v)} />
        </div>
      ) : (
        <div className="card p-4 flex items-center gap-3">
          <div className="flex-1">
            <p className="label">Browser notifications on this device</p>
            <p className="text-[12.5px] text-ink-soft">{pushNote[push]}{s.pushDevices > 0 && ` ${s.pushDevices} device${s.pushDevices === 1 ? ' is' : 's are'} registered in total.`}</p>
          </div>
          <Toggle checked={push === 'on'} disabled={busy || push === 'unsupported' || push === 'not-configured' || push === 'denied'} onChange={(v) => void togglePush(v)} />
        </div>
      )}

      <button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save notification settings'}</button>
    </div>
  );
}

export function DeliveryPolicy() {
  const { me, backend, canUser, toast } = useStore();
  const orgId = me?.orgId ?? '';
  const [s, setS] = useState<ns.MySettings | null>(null);
  const [failed, setFailed] = useState<ns.FailedDelivery[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [a, f] = await Promise.all([ns.mySettings(orgId), ns.failedDeliveries(orgId)]);
    if (a.ok && a.data) setS(a.data);
    if (f.ok && f.data) setFailed(f.data);
  }, [orgId]);
  useEffect(() => { if (backend && orgId) void load(); }, [backend, orgId, load]);
  if (!backend) return null;
  if (!s) return <div className="p-4"><Spinner /></div>;
  const can = canUser('manageOrg');
  const pol = s.policy;
  const save = async (next: typeof pol) => {
    setBusy(true); const r = await ns.setPolicy(orgId, next); setBusy(false);
    if (r.ok) { toast('Delivery policy saved'); await load(); } else toast(r.error ?? 'Could not save.', 'error');
  };
  const retry = async (id: string) => { const r = await ns.retryDelivery(orgId, id); if (r.ok) toast('Sent back to the queue'); else toast(r.error ?? 'Could not retry.', 'error'); await load(); };
  return (
    <div className="card p-4 max-w-2xl mt-4">
      <p className="label">Delivery policy</p>
      <p className="text-[12.5px] text-ink-soft mb-3">Controls what leaves CORTEXA for everyone in the organisation. Critical categories always reach people, ignore quiet hours and cannot be switched off by individuals.</p>
      <div className="grid gap-2 mb-3">
        <div className="flex items-center justify-between text-[13px]"><span>Send notification emails</span><Toggle checked={pol.emailEnabled} disabled={!can || busy} onChange={(v) => void save({ ...pol, emailEnabled: v })} /></div>
        <div className="flex items-center justify-between text-[13px]"><span>Send browser notifications</span><Toggle checked={pol.pushEnabled} disabled={!can || busy} onChange={(v) => void save({ ...pol, pushEnabled: v })} /></div>
      </div>
      <p className="text-[12px] font-semibold text-ink mb-1">Critical categories</p>
      <div className="flex flex-wrap gap-3 mb-4">
        {ns.CATEGORIES.map((c) => (
          <label key={c} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" disabled={!can || busy} checked={pol.critical.includes(c)}
            onChange={(e) => void save({ ...pol, critical: e.target.checked ? [...pol.critical, c] : pol.critical.filter((x) => x !== c) })} />{c}</label>
        ))}
      </div>
      <p className="text-[12px] font-semibold text-ink mb-1">Deliveries that failed</p>
      {failed.length === 0 ? <EmptyState icon={null} title="Nothing has failed" body="Emails and browser alerts that could not be delivered after five attempts appear here." /> : (
        <table className="w-full"><thead><tr><th className="th">Person</th><th className="th">Kind</th><th className="th">Reason</th><th className="th">When</th><th className="th" /></tr></thead>
          <tbody>{failed.map((f) => (
            <tr key={f.id}><td className="td">{f.recipient}</td><td className="td">{f.category} by {f.channel}</td><td className="td text-ink-soft">{f.error}</td><td className="td">{relTime(f.at)}</td>
              <td className="td"><button className="btn-ghost" disabled={!can} onClick={() => void retry(f.id)}>Retry</button></td></tr>))}</tbody></table>
      )}
    </div>
  );
}
