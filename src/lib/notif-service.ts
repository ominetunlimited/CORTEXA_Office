/* Notification delivery: preferences, push registration, organisation policy and the failure queue (Stage 8).
   Pure async functions. Every change goes through a database function that checks the caller and audits it. */
import { supabase } from './supabase';
import { friendly, type Result } from './identity';

export type Category = 'Meetings' | 'Tasks' | 'Approvals' | 'Correspondence' | 'Deadlines' | 'System';
export const CATEGORIES: Category[] = ['Meetings', 'Tasks', 'Approvals', 'Correspondence', 'Deadlines', 'System'];
export type EmailFrequency = 'immediate' | 'daily' | 'off';

export interface ChannelPref { category: Category; email: boolean; push: boolean; critical: boolean }
export interface MySettings {
  emailFrequency: EmailFrequency; quietStart: string; quietEnd: string; tz: string;
  channels: ChannelPref[];
  policy: { emailEnabled: boolean; pushEnabled: boolean; critical: Category[] };
  pushDevices: number;
}
export interface FailedDelivery { id: string; category: string; channel: string; attempts: number; error: string; at: string; recipient: string }

const fail = <T = undefined>(e: unknown): Result<T> => {
  const m = (e as { message?: string } | null)?.message ?? '';
  const t = m.toLowerCase();
  const text = t.includes('time zone') ? 'That time zone is not recognised.'
    : t.includes('both ends') ? 'Set both a start and an end for quiet hours, or leave both empty.'
    : t.includes('not allowed') ? 'You do not have permission to do that.'
    : t.includes('delivery not found') ? 'That delivery is no longer in the failure queue.'
    : friendly(m) ?? 'Something went wrong. Please try again.';
  return { ok: false, error: text, code: (e as { code?: string } | null)?.code };
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) return fail<T>(error);
  return { ok: true, data: data as T };
}

export async function mySettings(orgId: string): Promise<Result<MySettings>> {
  const r = await rpc<Record<string, unknown>>('my_notification_settings', { p_org: orgId });
  if (!r.ok || !r.data) return { ok: false, error: r.error };
  const d = r.data as { email_frequency: EmailFrequency; quiet_start: string | null; quiet_end: string | null; tz: string;
    channels: ChannelPref[]; policy: { email_enabled: boolean; push_enabled: boolean; critical_categories: Category[] }; push_devices: number };
  return { ok: true, data: {
    emailFrequency: d.email_frequency, quietStart: d.quiet_start ?? '', quietEnd: d.quiet_end ?? '', tz: d.tz,
    channels: d.channels, policy: { emailEnabled: d.policy.email_enabled, pushEnabled: d.policy.push_enabled, critical: d.policy.critical_categories },
    pushDevices: Number(d.push_devices) || 0,
  } };
}
export const saveSettings = (orgId: string, s: Pick<MySettings, 'emailFrequency' | 'quietStart' | 'quietEnd' | 'tz' | 'channels'>) =>
  rpc<null>('save_notification_settings', {
    p_org: orgId, p_frequency: s.emailFrequency, p_quiet_start: s.quietStart || null, p_quiet_end: s.quietEnd || null, p_tz: s.tz || 'UTC',
    p_channels: s.channels.map((c) => ({ category: c.category, email: c.email, push: c.push })),
  });

export const setPolicy = (orgId: string, p: { emailEnabled: boolean; pushEnabled: boolean; critical: Category[] }) =>
  rpc<null>('set_notification_policy', { p_org: orgId, p_email: p.emailEnabled, p_push: p.pushEnabled, p_critical: p.critical });

export async function failedDeliveries(orgId: string): Promise<Result<FailedDelivery[]>> {
  const r = await rpc<Record<string, unknown>[]>('list_failed_deliveries', { p_org: orgId });
  if (!r.ok || !r.data) return { ok: false, error: r.error };
  return { ok: true, data: r.data.map((x) => ({ id: String(x.id), category: String(x.category), channel: String(x.channel), attempts: Number(x.attempts),
    error: String(x.last_error ?? ''), at: String(x.created_at), recipient: String(x.recipient) })) };
}
export const retryDelivery = (orgId: string, id: string) => rpc<null>('retry_delivery', { p_org: orgId, p_id: id });

/* ── web push (this browser) ── */
const VAPID = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || '';
export type PushState = 'unsupported' | 'not-configured' | 'denied' | 'off' | 'on';

const b64 = (buf: ArrayBuffer | null) => { if (!buf) return ''; let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
function keyBytes(k: string): Uint8Array<ArrayBuffer> {
  const p = k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (k.length % 4)) % 4);
  const raw = atob(p); const out = new Uint8Array(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out;
}
const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (!VAPID) return 'not-configured';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch { return 'off'; }
}
export async function enablePush(): Promise<Result<null>> {
  if (!supported()) return { ok: false, error: 'This browser does not support web push.' };
  if (!VAPID) return { ok: false, error: 'Web push has not been set up for this workspace yet.' };
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return { ok: false, error: 'Notifications were not allowed in the browser, so nothing was turned on.' };
    const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready);
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
    const r = await rpc<null>('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: b64(sub.getKey('p256dh')), p_auth: b64(sub.getKey('auth')), p_user_agent: navigator.userAgent.slice(0, 280) });
    if (!r.ok) { await sub.unsubscribe().catch(() => undefined); return r; }
    return { ok: true, data: null };
  } catch { return { ok: false, error: 'This browser could not register for push notifications.' }; }
}
export async function disablePush(): Promise<Result<null>> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await rpc('remove_push_subscription', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    return { ok: true, data: null };
  } catch { return { ok: false, error: 'Push could not be turned off in this browser.' }; }
}
