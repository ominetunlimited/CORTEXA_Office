/* Where is CORTEXA running? One small, dependency-free module so the rest of the app never sniffs the environment itself.
   The same web build runs in a browser, inside the Windows shell (Tauri) and inside the Android and iOS shells (Capacitor). */

export type ShellKind = 'web' | 'tauri' | 'capacitor';
export type OsKind = 'windows' | 'android' | 'ios' | 'macos' | 'linux' | 'unknown';

export interface PlatformInfo {
  shell: ShellKind;
  os: OsKind;
  /** True inside a Tauri or Capacitor shell. */
  isNative: boolean;
  /** Human readable engine, e.g. "WebView2 (Edge 131)". For reports only. */
  engine: string;
}

export interface ShellGlobals {
  __TAURI_INTERNALS__?: unknown;
  Capacitor?: { isNativePlatform?: () => boolean };
}

export function detectShell(g: ShellGlobals | undefined): ShellKind {
  if (!g) return 'web';
  if (g.__TAURI_INTERNALS__) return 'tauri';
  try { if (g.Capacitor?.isNativePlatform?.()) return 'capacitor'; } catch { /* treat as web */ }
  return 'web';
}

export function detectOs(ua: string, platform = '', maxTouchPoints = 0): OsKind {
  const u = ua || '';
  if (/android/i.test(u)) return 'android';
  if (/iphone|ipad|ipod/i.test(u)) return 'ios';
  /* iPadOS 13+ reports itself as a Mac with a touch screen. */
  if (/macintosh|mac os x/i.test(u) && maxTouchPoints > 1) return 'ios';
  if (/windows/i.test(u) || /^win/i.test(platform)) return 'windows';
  if (/macintosh|mac os x/i.test(u) || /^mac/i.test(platform)) return 'macos';
  if (/linux|x11|cros/i.test(u)) return 'linux';
  return 'unknown';
}

export function engineLabel(ua: string): string {
  const u = ua || '';
  const edge = /Edg\/(\d+)/.exec(u);
  if (edge) return `Chromium (Edge ${edge[1]})`;
  const chrome = /Chrome\/(\d+)/.exec(u);
  if (chrome) return /; wv\)/.test(u) ? `Android System WebView (Chrome ${chrome[1]})` : `Chromium (Chrome ${chrome[1]})`;
  const safari = /Version\/([\d.]+).*Safari/.exec(u);
  if (safari) return `WebKit (Safari ${safari[1]})`;
  if (/AppleWebKit/.test(u)) return 'WebKit (embedded WKWebView)';
  const ff = /Firefox\/(\d+)/.exec(u);
  if (ff) return `Gecko (Firefox ${ff[1]})`;
  return 'Unknown engine';
}

export function describePlatform(g: ShellGlobals | undefined, nav: { userAgent?: string; platform?: string; maxTouchPoints?: number } | undefined): PlatformInfo {
  const shell = detectShell(g);
  return {
    shell,
    os: detectOs(nav?.userAgent ?? '', nav?.platform ?? '', nav?.maxTouchPoints ?? 0),
    isNative: shell !== 'web',
    engine: engineLabel(nav?.userAgent ?? ''),
  };
}

/** The shells ship the app files inside the installer, so a service worker would only add a second, older copy of the
 *  app that can outlive an update. Offline data uses IndexedDB, which does not depend on a service worker. */
export function shouldRegisterServiceWorker(p: PlatformInfo): boolean {
  return p.shell === 'web';
}
