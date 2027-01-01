/* Screen lock: the person's own idle timer, the background they chose from the
   12-image architectural gallery (or offline gradients / custom cropped wallpaper),
   privacy & live widget preferences, optional 4-digit quick PIN (salted hash),
   and unlock checks. The lock protects against a passer-by at an unattended desk;
   it does not replace signing out on a shared device. */
import { BACKEND_MODE, throwawayClient } from './supabase';
import { STUDIO_IMAGE_GALLERY } from './org-branding';

export type LockBackgroundGroup = 'Architecture' | 'Executive' | 'Spaces' | 'Gradients' | 'Custom';
export type LockClockStyle = 'editorial' | 'digital' | 'minimal';

export interface LockBackground {
  key: string;
  label: string;
  caption?: string;
  group: LockBackgroundGroup;
  src?: string;
  css?: string;
}

export const LOCK_BACKGROUNDS: LockBackground[] = [
  ...STUDIO_IMAGE_GALLERY.map((item) => ({
    key: item.key,
    label: item.label,
    caption: item.caption,
    group: item.group as LockBackgroundGroup,
    src: item.src,
  })),
  /* Drawn in code from the brand palette: original, zero network dependency, offline ready. */
  {
    key: 'navy',
    label: 'Orbital Indigo',
    caption: 'Deep institutional gradient',
    group: 'Gradients',
    css: 'radial-gradient(110% 80% at 82% 18%, #2e217a 0%, #170f42 52%, #0a0820 100%)',
  },
  {
    key: 'horizon',
    label: 'Civic Horizon',
    caption: 'Teal & sapphire glow',
    group: 'Gradients',
    css: 'radial-gradient(120% 85% at 78% 12%, #0b8cd0 0%, #153469 48%, #091326 100%)',
  },
  {
    key: 'slate',
    label: 'Quiet Ash',
    caption: 'Calm graphite minimalism',
    group: 'Gradients',
    css: 'radial-gradient(100% 90% at 25% 15%, #343741 0%, #1d1e22 55%, #111216 100%)',
  },
];

export interface LockPolicy { mode: 'user' | 'fixed'; background?: string }
export function normalisePolicy(raw: unknown): LockPolicy {
  const r = (raw ?? {}) as { mode?: unknown; background?: unknown };
  const bg = typeof r.background === 'string' && LOCK_BACKGROUNDS.some((b) => b.key === r.background) ? r.background : undefined;
  return r.mode === 'fixed' && bg ? { mode: 'fixed', background: bg } : { mode: 'user' };
}

/** The background actually shown: the organisation's choice when it fixes one, otherwise the person's own. */
export function effectiveBackground(policy: LockPolicy, own: string): string {
  return policy.mode === 'fixed' && policy.background ? policy.background : own;
}

export function backgroundStyle(b: LockBackground, customSrc?: string): string {
  if (b.key === 'custom' && customSrc) return `#0e0a2b url(${customSrc}) center/cover no-repeat`;
  return b.src ? `#0e0a2b url(${b.src}) center/cover no-repeat` : (b.css ?? 'linear-gradient(160deg,#170f42,#0a0820)');
}

export const LOCK_MINUTE_CHOICES = [0, 1, 2, 5, 10, 15, 30, 60];
export const DEFAULT_LOCK_MINUTES = 0;

export interface Prefs {
  lockMinutes: number;
  lockBackground: string;
  customLockWallpaper?: string;
  clockStyle: LockClockStyle;
  showNotifications: boolean;
  showReminders: boolean;
  showMeetings: boolean;
  showTasks: boolean;
  showMessages: boolean;
  privacyMask: boolean;
  quickPinHash?: string;
  pinnedNote?: string;
}

export const DEFAULT_PREFS: Prefs = {
  lockMinutes: DEFAULT_LOCK_MINUTES,
  lockBackground: 'midnight-geometry',
  customLockWallpaper: '',
  clockStyle: 'editorial',
  showNotifications: true,
  showReminders: true,
  showMeetings: true,
  showTasks: true,
  showMessages: true,
  privacyMask: false,
  quickPinHash: '',
  pinnedNote: '',
};

/* Map any legacy wallpaper keys saved before the 12-image gallery upgrade */
const LEGACY_BG_MAP: Record<string, string> = {
  office: 'civic-workspace',
  workspace: 'editorial-atrium',
  desk: 'obsidian-boardroom',
};

export function backgroundFor(key: string, customSrc?: string): LockBackground {
  if (key === 'custom' && customSrc) {
    return { key: 'custom', label: 'My Wallpaper', caption: 'Custom uploaded image', group: 'Custom', src: customSrc };
  }
  const resolved = LEGACY_BG_MAP[key] ?? key;
  return LOCK_BACKGROUNDS.find((b) => b.key === resolved) ?? LOCK_BACKGROUNDS[0];
}

export function normalisePrefs(raw: Record<string, unknown> | null | undefined): Prefs {
  if (!raw) return { ...DEFAULT_PREFS };
  const m = Number(raw.lock_minutes);
  const rawBg = typeof raw.lock_background === 'string' ? (LEGACY_BG_MAP[raw.lock_background] ?? raw.lock_background) : '';
  const customWp = typeof raw.custom_wallpaper === 'string' && raw.custom_wallpaper.startsWith('data:image/') ? raw.custom_wallpaper : '';
  const validBg = (rawBg === 'custom' && customWp) || LOCK_BACKGROUNDS.some((b) => b.key === rawBg);
  const cs = raw.clock_style;
  const clockStyle: LockClockStyle = cs === 'digital' || cs === 'minimal' || cs === 'editorial' ? cs : DEFAULT_PREFS.clockStyle;
  return {
    lockMinutes: Number.isInteger(m) && m >= 0 && m <= 240 ? m : DEFAULT_PREFS.lockMinutes,
    lockBackground: validBg ? rawBg : DEFAULT_PREFS.lockBackground,
    customLockWallpaper: customWp,
    clockStyle,
    showNotifications: typeof raw.show_notifications === 'boolean' ? raw.show_notifications : true,
    showReminders: typeof raw.show_reminders === 'boolean' ? raw.show_reminders : true,
    showMeetings: typeof raw.show_meetings === 'boolean' ? raw.show_meetings : true,
    showTasks: typeof raw.show_tasks === 'boolean' ? raw.show_tasks : true,
    showMessages: typeof raw.show_messages === 'boolean' ? raw.show_messages : true,
    privacyMask: typeof raw.privacy_mask === 'boolean' ? raw.privacy_mask : false,
    quickPinHash: typeof raw.quick_pin_hash === 'string' ? raw.quick_pin_hash : '',
    pinnedNote: typeof raw.pinned_note === 'string' ? raw.pinned_note.slice(0, 200) : '',
  };
}

/* Device-local extras persist even in backend mode (custom wallpaper, PIN hash, widget prefs). */
const prefKey = (uid: string) => `cortexa.prefs.${uid}`;
export function loadLocalPrefs(uid: string): Prefs {
  try {
    return normalisePrefs(JSON.parse(localStorage.getItem(prefKey(uid)) ?? 'null') as Record<string, unknown> | null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
export function saveLocalPrefs(uid: string, p: Prefs): void {
  try {
    localStorage.setItem(prefKey(uid), JSON.stringify({
      lock_minutes: p.lockMinutes,
      lock_background: p.lockBackground,
      custom_wallpaper: p.customLockWallpaper || '',
      clock_style: p.clockStyle,
      show_notifications: p.showNotifications,
      show_reminders: p.showReminders,
      show_meetings: p.showMeetings,
      show_tasks: p.showTasks,
      show_messages: p.showMessages,
      privacy_mask: p.privacyMask,
      quick_pin_hash: p.quickPinHash || '',
      pinned_note: p.pinnedNote || '',
    }));
  } catch { /* storage quota or unavailable */ }
}

/* Colleague desk notes left while the screen is locked (cleared or reviewed after unlock). */
export interface DeskNote {
  id: string;
  from: string;
  body: string;
  at: string;
}
const deskNotesKey = (uid: string) => `cortexa.lock-desk-notes.${uid}`;
export function loadDeskNotes(uid: string): DeskNote[] {
  try {
    const raw = JSON.parse(localStorage.getItem(deskNotesKey(uid)) ?? '[]');
    return Array.isArray(raw) ? raw.slice(0, 10) : [];
  } catch {
    return [];
  }
}
export function addDeskNote(uid: string, from: string, body: string): DeskNote[] {
  const clean: DeskNote = {
    id: `dn_${Date.now()}`,
    from: (from.trim() || 'Colleague').slice(0, 48),
    body: body.trim().slice(0, 220),
    at: new Date().toISOString(),
  };
  const next = [clean, ...loadDeskNotes(uid)].slice(0, 10);
  try { localStorage.setItem(deskNotesKey(uid), JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}
export function clearDeskNotes(uid: string): void {
  try { localStorage.removeItem(deskNotesKey(uid)); } catch { /* ignore */ }
}

/* Track exact timestamp when screen was locked so Lock Screen shows duration. */
const lockedKey = (uid: string) => `cortexa.locked.${uid}`;
const lockedAtKey = (uid: string) => `cortexa.locked-at.${uid}`;
export function isLockedFlag(uid: string): boolean {
  try { return sessionStorage.getItem(lockedKey(uid)) === '1'; } catch { return false; }
}
export function getLockedAt(uid: string): number | null {
  try {
    const v = Number(sessionStorage.getItem(lockedAtKey(uid)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch { return null; }
}
export function setLockedFlag(uid: string, on: boolean): void {
  try {
    if (on) {
      sessionStorage.setItem(lockedKey(uid), '1');
      sessionStorage.setItem(lockedAtKey(uid), String(Date.now()));
    } else {
      sessionStorage.removeItem(lockedKey(uid));
      sessionStorage.removeItem(lockedAtKey(uid));
    }
  } catch { /* storage unavailable */ }
}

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

/** Shrinks any image data URL (e.g. from the interactive cropper) to a square JPEG well inside the live server 200 KB avatar limit. */
export function compactAvatarDataUrl(dataUrl: string, edge = 256, maxChars = 180000): Promise<string> {
  return new Promise((resolve, reject) => {
    if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) && dataUrl.length <= maxChars) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = edge; c.height = edge;
        const g = c.getContext('2d'); if (!g) throw new Error('no canvas');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, edge, edge);
        const side = Math.min(img.width, img.height);
        g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, edge, edge);
        let q = 0.85, out = c.toDataURL('image/jpeg', q);
        while (out.length > maxChars && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      } catch { reject(new Error('That picture could not be compressed.')); }
    };
    img.onerror = () => reject(new Error('That picture could not be read.'));
    img.src = dataUrl;
  });
}

/** Automatic sign-out after inactivity. A person who has chosen a lock timer is protected by the lock instead, so the
    default 30 minutes is extended to four hours for them. */
export function idleSignOutMs(lockMinutes: number): number {
  return lockMinutes > 0 ? 4 * 60 * 60 * 1000 : 30 * 60 * 1000;
}
