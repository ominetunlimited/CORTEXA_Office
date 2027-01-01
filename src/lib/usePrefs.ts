import { useEffect, useSyncExternalStore, useCallback } from 'react';
import { BACKEND_MODE } from './supabase';
import * as idn from './identity';
import { DEFAULT_PREFS, loadLocalPrefs, normalisePrefs, saveLocalPrefs, type Prefs } from './lock';

/* One shared copy of the signed-in person's settings, so the Account screen and the lock gate always agree. */
let state: { uid: string | null; prefs: Prefs; loaded: boolean } = { uid: null, prefs: DEFAULT_PREFS, loaded: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snap = () => state;

async function load(uid: string) {
  if (state.uid === uid && state.loaded) return;
  const local = loadLocalPrefs(uid);
  state = { uid, prefs: local, loaded: !BACKEND_MODE };
  emit();
  if (!BACKEND_MODE) return;
  const r = await idn.myProfile();
  if (state.uid !== uid) return;
  const serverPrefs = r.ok && r.data ? normalisePrefs(r.data.preferences as Record<string, unknown>) : DEFAULT_PREFS;
  // Preserve device-local presentation settings (custom wallpaper, widgets, clock style, privacy mask, quick PIN)
  state = {
    uid,
    prefs: {
      ...local,
      lockMinutes: serverPrefs.lockMinutes,
      lockBackground: local.lockBackground === 'custom' && local.customLockWallpaper ? 'custom' : serverPrefs.lockBackground,
    },
    loaded: true,
  };
  emit();
}

export function usePrefs(uid: string | undefined) {
  const s = useSyncExternalStore(subscribe, snap);
  useEffect(() => {
    if (uid) void load(uid);
    else if (state.uid) { state = { uid: null, prefs: DEFAULT_PREFS, loaded: false }; emit(); }
  }, [uid]);

  const save = useCallback(async (patch: Partial<Prefs>): Promise<{ ok: boolean; error?: string }> => {
    if (!uid) return { ok: false, error: 'Not signed in.' };
    const next = { ...state.prefs, ...patch };
    saveLocalPrefs(uid, next);
    if (BACKEND_MODE && ('lockMinutes' in patch || ('lockBackground' in patch && patch.lockBackground !== 'custom'))) {
      const r = await idn.saveMyPreferences({
        lock_minutes: next.lockMinutes,
        lock_background: next.lockBackground === 'custom' ? 'midnight-geometry' : next.lockBackground,
      });
      if (!r.ok) return { ok: false, error: r.error };
    }
    state = { ...state, uid, prefs: next, loaded: true };
    emit();
    return { ok: true };
  }, [uid]);

  return { prefs: s.uid === uid ? s.prefs : DEFAULT_PREFS, loaded: s.uid === uid && s.loaded, save };
}
