import { describePlatform, type PlatformInfo, type ShellGlobals } from './detect';

export * from './detect';

let cached: PlatformInfo | null = null;
/** The current platform, worked out once from the real browser globals. */
export function platform(): PlatformInfo {
  if (cached) return cached;
  cached = typeof window === 'undefined'
    ? { shell: 'web', os: 'unknown', isNative: false, engine: 'none' }
    : describePlatform(window as unknown as ShellGlobals, navigator);
  return cached;
}
