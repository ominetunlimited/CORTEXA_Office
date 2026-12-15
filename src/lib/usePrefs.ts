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
  state = { uid, prefs: BACKEND_MODE ? DEFAULT_PREFS : loadLocalPrefs(uid), loaded: !BACKEND_MODE };
  emit();
  if (!BACKEND_MODE) return;
  const r = await idn.myProfile();
  if (state.uid !== uid) return;
  state = { uid, prefs: r.ok && r.data ? normalisePrefs(r.data.preferences) : DEFAULT_PREFS, loaded: true };
  emit();
}

export function usePrefs(uid: string | undefined) {
  const s = useSyncExternalStore(subscribe, snap);
  useEffect(() => { if (uid) void load(uid); else if (state.uid) { state = { uid: null, prefs: DEFAULT_PREFS, loaded: false }; emit(); } }, [uid]);
  const save = useCallback(async (patch: Partial<Prefs>): Promise<{ ok: boolean; error?: string }> => {
    if (!uid) return { ok: false, error: 'Not signed in.' };
    const next = { ...state.prefs, ...patch };
    if (BACKEND_MODE) {
      const r = await idn.saveMyPreferences({ lock_minutes: next.lockMinutes, lock_background: next.lockBackground });
      if (!r.ok) return { ok: false, error: r.error };
    } else saveLocalPrefs(uid, next);
    state = { ...state, uid, prefs: next, loaded: true };
    emit();
    return { ok: true };
  }, [uid]);
  return { prefs: s.uid === uid ? s.prefs : DEFAULT_PREFS, loaded: s.uid === uid && s.loaded, save };
}
