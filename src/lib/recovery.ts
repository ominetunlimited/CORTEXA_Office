/* A password-reset link comes back to the app with its details after the '#'. They are read here, when the app first
   loads, because the Supabase client consumes them as soon as it is created. The flag survives a reload so that a
   person who followed a reset link stays on the "choose a new password" screen until they finish or cancel. */
export type RecoveryState = 'set' | 'expired' | null;

const KEY = 'cx_recovery';

function read(): RecoveryState {
  if (typeof window === 'undefined') return null;
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  let state: RecoveryState = null;
  if (h.get('type') === 'recovery' && h.get('access_token')) state = 'set';
  else if (h.get('error_code') === 'otp_expired') state = 'expired';
  try {
    if (state === 'set') window.sessionStorage.setItem(KEY, '1');
    else if (!state && window.sessionStorage.getItem(KEY)) state = 'set';
  } catch { /* storage blocked: the flag then lasts until the page is reloaded */ }
  return state;
}

export const recoveryState: RecoveryState = read();

export function clearRecovery(): void {
  try { window.sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
