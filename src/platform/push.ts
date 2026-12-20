/* Push notifications on a phone (Stage 10C): Android through Firebase Cloud Messaging. The plugin is loaded only inside the
   Capacitor shell, so the web and Windows builds never run this code. The server sends a generic line with a link, never the
   content of the item, so nothing confidential passes through Google. */
import { platform } from './index';
import { supabase } from '../lib/supabase';
import { notificationIdFromUrl } from './push-link';
export { notificationIdFromUrl };

export type NativePushState = 'unsupported' | 'denied' | 'off' | 'on';

const WANTED = 'cortexa.native-push';     // the person turned phone notifications on
const TOKEN = 'cortexa.native-push-token'; // the token this install last registered
const CHANNEL = 'cortexa';
export const OPEN_NOTIFICATION_EVENT = 'cortexa:open-notification';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

/** True only inside the Android app. iOS follows in Stage 10E and Windows installers have no push route (see the Stage 10C report). */
export function nativePushSupported(): boolean {
  const p = platform();
  return p.shell === 'capacitor' && p.os === 'android';
}

type Plugin = typeof import('@capacitor/push-notifications').PushNotifications;
/* The plugin object is a Proxy whose every property, "then" included, looks like a method. Returning it from an async function
   or awaiting it would wait forever, so it is always handed around inside a plain holder. */
type Holder = { p: Plugin };
let holder: Holder | null = null;
async function load(): Promise<Holder> {
  if (!holder) holder = { p: (await import('@capacitor/push-notifications')).PushNotifications };
  return holder;
}

let listening = false;
async function listen({ p }: Holder) {
  if (listening) return;
  listening = true;
  await p.addListener('registration', (t) => { void saveToken(t.value); });
  await p.addListener('registrationError', () => { /* shown by enableNativePush through its own timeout */ });
  await p.addListener('pushNotificationActionPerformed', (a) => {
    const id = notificationIdFromUrl((a.notification?.data as Record<string, unknown> | undefined)?.url);
    if (id) window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATION_EVENT, { detail: { id } }));
  });
}

async function saveToken(token: string): Promise<boolean> {
  if (!token) return false;
  const { error } = await supabase().rpc('save_native_push_token', { p_platform: 'android', p_token: token, p_app_id: 'app.cortexa.office' });
  if (error) return false;
  write(TOKEN, token);
  return true;
}

export async function nativePushState(): Promise<NativePushState> {
  if (!nativePushSupported()) return 'unsupported';
  try {
    const h = await load();
    const p = h.p;
    const perm = (await p.checkPermissions()).receive;
    if (perm === 'denied') return 'denied';
    return perm === 'granted' && read(WANTED) === '1' ? 'on' : 'off';
  } catch { return 'unsupported'; }
}

async function ensureChannel({ p }: Holder) {
  await p.createChannel({ id: CHANNEL, name: 'CORTEXA notifications', description: 'Approvals, tasks, meetings and other work alerts', importance: 4, visibility: 0 });
}

/** Ask for permission, register with Firebase and store the token on the server. */
export async function enableNativePush(): Promise<{ ok: boolean; error?: string }> {
  if (!nativePushSupported()) return { ok: false, error: 'Phone notifications are available in the Android app.' };
  try {
    const h = await load();
    const p = h.p;
    await listen(h);
    await ensureChannel(h);
    let perm = (await p.checkPermissions()).receive;
    if (perm === 'prompt' || perm === 'prompt-with-rationale') perm = (await p.requestPermissions()).receive;
    if (perm !== 'granted') return { ok: false, error: 'Notifications were not allowed on this phone, so nothing was turned on.' };
    const got = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 15000);
      void p.addListener('registration', (t) => { clearTimeout(timer); resolve(t.value); });
      void p.addListener('registrationError', () => { clearTimeout(timer); reject(new Error('registration')); });
    });
    await p.register();
    const token = await got;
    if (!(await saveToken(token))) return { ok: false, error: 'This phone could not be registered with the server. Please try again.' };
    write(WANTED, '1');
    return { ok: true };
  } catch (e) {
    const m = (e as Error).message;
    return { ok: false, error: m === 'timeout' || m === 'registration'
      ? 'This phone could not reach the notification service. This build may not have been set up for notifications yet.'
      : 'Phone notifications could not be turned on.' };
  }
}

/** Forget this phone on the server. keepWanted keeps the person's choice so the next sign-in registers again. */
export async function disableNativePush(keepWanted = false): Promise<void> {
  const token = read(TOKEN);
  if (token) { try { await supabase().rpc('remove_native_push_token', { p_token: token }); } catch { /* the server also drops dead tokens on its own */ } }
  write(TOKEN, null);
  if (!keepWanted) write(WANTED, null);
}

/** Called after sign-in: keeps the registration current (Firebase can change a token) and starts the tap listener. */
export async function resumeNativePush(): Promise<void> {
  if (!nativePushSupported()) return;
  try {
    const h = await load();
    const p = h.p;
    await listen(h);
    if (read(WANTED) !== '1') return;
    if ((await p.checkPermissions()).receive !== 'granted') return;
    await ensureChannel(h);
    await p.register(); // the 'registration' listener stores the token for whoever is signed in now
  } catch { /* push is a convenience: the app works without it */ }
}
