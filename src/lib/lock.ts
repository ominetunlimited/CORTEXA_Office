/* Screen lock: the person's own idle timer, the background they chose, and the unlock check.
   The lock is a convenience against a passer-by at an unattended desk. It does not replace sign-out,
   and the server session is untouched while locked. */
import { BACKEND_MODE, throwawayClient } from './supabase';
import hero from '../assets/hero-office-1800.webp';
import signin from '../assets/signin-office.webp';
import desk from '../assets/signup-desk.webp';

export interface LockBackground { key: string; label: string; src?: string; css?: string }
export const LOCK_BACKGROUNDS: LockBackground[] = [
  { key: 'office', label: 'Open office', src: hero },
  { key: 'workspace', label: 'Workspace', src: signin },
  { key: 'desk', label: 'Desk', src: desk },
  /* Drawn in code from the brand navy and blue: original, free of any licence, and they work offline. */
  { key: 'navy', label: 'Navy', css: 'linear-gradient(160deg,#0b1b33 0%,#12306a 55%,#0b3d6e 100%)' },
  { key: 'horizon', label: 'Horizon', css: 'radial-gradient(120% 80% at 80% 0%,#1d6fa5 0%,#12306a 45%,#0b1b33 100%)' },
  { key: 'slate', label: 'Slate', css: 'linear-gradient(180deg,#252526 0%,#303133 100%)' },
];

export interface LockPolicy { mode: 'user' | 'fixed'; background?: string }
export function normalisePolicy(raw: unknown): LockPolicy {
  const r = (raw ?? {}) as { mode?: unknown; background?: unknown };
  const bg = typeof r.background === 'string' && LOCK_BACKGROUNDS.some((b) => b.key === r.background) ? r.background : undefined;
  return r.mode === 'fixed' && bg ? { mode: 'fixed', background: bg } : { mode: 'user' };
}
/** The background actually shown: the organisation's choice when it fixes one, otherwise the person's own. */
export function effectiveBackground(policy: LockPolicy, own: string): string { return policy.mode === 'fixed' && policy.background ? policy.background : own; }

export function backgroundStyle(b: LockBackground): string { return b.src ? `#0b1b33 url(${b.src}) center/cover no-repeat` : (b.css as string); }
export const LOCK_MINUTE_CHOICES = [0, 1, 2, 5, 10, 15, 30, 60];
export const DEFAULT_LOCK_MINUTES = 0;

export interface Prefs { lockMinutes: number; lockBackground: string }
export const DEFAULT_PREFS: Prefs = { lockMinutes: DEFAULT_LOCK_MINUTES, lockBackground: 'office' };

export function backgroundFor(key: string): LockBackground { return LOCK_BACKGROUNDS.find((b) => b.key === key) ?? LOCK_BACKGROUNDS[0]; }

export function normalisePrefs(raw: { lock_minutes?: unknown; lock_background?: unknown } | null | undefined): Prefs {
  const m = Number(raw?.lock_minutes);
  return {
    lockMinutes: Number.isInteger(m) && m >= 0 && m <= 240 ? m : DEFAULT_PREFS.lockMinutes,
    lockBackground: typeof raw?.lock_background === 'string' && LOCK_BACKGROUNDS.some((b) => b.key === raw.lock_background) ? raw.lock_background : DEFAULT_PREFS.lockBackground,
  };
}

/* Demo mode keeps settings in this browser only; backend mode keeps them on the server. */
const prefKey = (uid: string) => `cortexa.prefs.${uid}`;
export function loadLocalPrefs(uid: string): Prefs {
  try { return normalisePrefs(JSON.parse(localStorage.getItem(prefKey(uid)) ?? 'null')); } catch { return DEFAULT_PREFS; }
}
export function saveLocalPrefs(uid: string, p: Prefs): void {
  try { localStorage.setItem(prefKey(uid), JSON.stringify({ lock_minutes: p.lockMinutes, lock_background: p.lockBackground })); } catch { /* storage unavailable */ }
}

/* Locked state survives a refresh, so reloading the page is not a way past the lock. */
const lockedKey = (uid: string) => `cortexa.locked.${uid}`;
export function isLockedFlag(uid: string): boolean { try { return sessionStorage.getItem(lockedKey(uid)) === '1'; } catch { return false; } }
export function setLockedFlag(uid: string, on: boolean): void { try { if (on) sessionStorage.setItem(lockedKey(uid), '1'); else sessionStorage.removeItem(lockedKey(uid)); } catch { /* storage unavailable */ } }

export const PREFS_EVENT = 'cortexa:prefs';
export const LOCK_EVENT = 'cortexa:lock-now';

/** Re-checks the password with a separate client so the real session is never replaced. */
export async function checkPasswordOnServer(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  if (!BACKEND_MODE) return { ok: false, error: 'Not available.' };
  const c = throwawayClient();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) {
    const rate = /rate|too many/i.test(error.message);
    return { ok: false, error: rate ? 'Too many attempts. Wait a moment and try again.' : 'That password is not correct.' };
  }
  try { await c.auth.signOut({ scope: 'local' }); } catch { /* the throwaway session is discarded anyway */ }
  return { ok: true };
}

/** Shrinks a chosen photo to a small square JPEG so it stays well inside the server limit. */
export function photoToAvatar(file: File, edge = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { reject(new Error('Choose a JPEG, PNG or WebP picture.')); return; }
    if (file.size > 8 * 1024 * 1024) { reject(new Error('Choose a picture smaller than 8 MB.')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.width, img.height);
        const c = document.createElement('canvas'); c.width = edge; c.height = edge;
        const g = c.getContext('2d'); if (!g) throw new Error('no canvas');
        g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, edge, edge);
        let q = 0.85, out = c.toDataURL('image/jpeg', q);
        while (out.length > 150000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      } catch { reject(new Error('That picture could not be read.')); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be read.')); };
    img.src = url;
  });
}

/** Automatic sign-out after inactivity. A person who has chosen a lock timer is protected by the lock instead, so the
    default 30 minutes is extended to four hours for them. */
export function idleSignOutMs(lockMinutes: number): number { return lockMinutes > 0 ? 4 * 60 * 60 * 1000 : 30 * 60 * 1000; }
