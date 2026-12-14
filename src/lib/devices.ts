/* Devices and sessions (Stage 8c). A person may be signed in on two devices at a time; the database decides.
   These wrappers only call the server and shape the answers. A failure to reach the server never admits anything
   by itself: access to organisation data is refused by the database for a device that is not admitted. */
import { supabase } from './supabase';
import { deviceLabel } from './security';

export interface DeviceRow { id: string; label: string; lastSeenAt: string; createdAt: string; current: boolean }
export type DeviceCheck =
  | { status: 'ok' }
  | { status: 'revoked' }
  | { status: 'limit'; max: number; devices: DeviceRow[] };

const mapRow = (r: Record<string, unknown>): DeviceRow => ({
  id: String(r.id), label: String(r.label ?? 'Unknown device'), lastSeenAt: String(r.last_seen_at ?? ''), createdAt: String(r.created_at ?? ''), current: r.current === true,
});

/** The identifier of this browser session, read from the access token the server issued. Not a secret on its own. */
export async function currentSessionId(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  const tok = data.session?.access_token;
  if (!tok) return null;
  try {
    const body = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof body.session_id === 'string' ? body.session_id : null;
  } catch { return null; }
}

export async function registerDevice(): Promise<DeviceCheck> {
  const { data, error } = await supabase().rpc('register_device', { p_label: deviceLabel() });
  if (error || !data) return { status: 'ok' };            /* the server, not this call, refuses an unadmitted device */
  const d = data as { status?: string; max?: number; devices?: Record<string, unknown>[] };
  if (d.status === 'revoked') return { status: 'revoked' };
  if (d.status === 'limit') return { status: 'limit', max: d.max ?? 2, devices: (d.devices ?? []).map(mapRow) };
  return { status: 'ok' };
}

export async function replaceDevice(deviceId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase().rpc('replace_device', { p_revoke: deviceId, p_label: deviceLabel() });
  if (!error) return { ok: true };
  return { ok: false, error: /not found/i.test(error.message) ? 'That device has already been signed out. Refresh the list.' : 'Could not sign that device out. Try again.' };
}

export async function revokeDevice(deviceId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase().rpc('revoke_device', { p_device: deviceId });
  return error ? { ok: false, error: 'Could not sign that device out. Try again.' } : { ok: true };
}

export async function myDevices(): Promise<{ ok: boolean; data?: DeviceRow[]; error?: string }> {
  const { data, error } = await supabase().rpc('my_devices');
  if (error) return { ok: false, error: 'Could not load your devices.' };
  return { ok: true, data: ((data as Record<string, unknown>[] | null) ?? []).map(mapRow) };
}
