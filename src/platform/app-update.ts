/* Detects that a newer CORTEXA build has been deployed while this page is still open.
   Mobile browsers keep tabs alive for days and rarely re-fetch the page, so without this
   a phone can keep running an old build long after a deployment. The check compares the
   hashed entry script named by the live index.html with the one this page is running. */

/** Pulls the hashed entry script path (for example /assets/index-AbC123.js) out of an index.html. */
export function entryScriptFromHtml(html: unknown): string | null {
  if (typeof html !== 'string') return null;
  const m = html.match(/<script[^>]*type=["']module["'][^>]*src=["']([^"']*\/assets\/[^"']+\.js)["']/i)
    ?? html.match(/<script[^>]*src=["']([^"']*\/assets\/[^"']+\.js)["'][^>]*type=["']module["']/i);
  if (!m) return null;
  try { return new URL(m[1], 'https://x.invalid').pathname; } catch { return null; }
}

/** True only when both builds are known and different. Unknown is never reported as an update. */
export function isNewBuild(running: string | null, live: string | null): boolean {
  return !!running && !!live && running !== live;
}

function runningEntry(): string | null {
  const el = document.querySelector('script[type="module"][src*="/assets/"]') as HTMLScriptElement | null;
  if (!el) return null;
  try { return new URL(el.src, location.href).pathname; } catch { return null; }
}

async function liveEntry(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL || '/'}index.html?v=${Date.now()}`, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return null;
    return entryScriptFromHtml(await res.text());
  } catch { return null; }
}

function showBanner(): void {
  if (document.getElementById('cortexa-update-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'cortexa-update-banner';
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:2147483000;max-width:420px;margin:0 auto;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:12px;background:#170F42;color:#fff;font:500 14px/1.3 Inter,system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35)';
  const text = document.createElement('span');
  text.textContent = 'A new version of CORTEXA is ready.';
  const go = document.createElement('button');
  go.type = 'button';
  go.textContent = 'Update now';
  go.style.cssText = 'min-height:40px;padding:0 14px;border:0;border-radius:8px;background:#20B9EA;color:#170F42;font:600 14px Inter,system-ui,sans-serif;cursor:pointer';
  go.addEventListener('click', () => { go.disabled = true; go.textContent = 'Updating…'; location.reload(); });
  bar.append(text, go);
  document.body.appendChild(bar);
}

/** Starts the checks: when the tab returns to the foreground, when the phone comes back online, and every 10 minutes. */
export function watchForNewBuild(reg?: ServiceWorkerRegistration): void {
  const running = runningEntry();
  if (!running) return;                    /* dev server or unusual host: nothing to compare */
  let busy = false;
  const check = async () => {
    if (busy || document.visibilityState !== 'visible' || navigator.onLine === false) return;
    busy = true;
    try {
      reg?.update().catch(() => undefined);
      if (isNewBuild(running, await liveEntry())) showBanner();
    } finally { busy = false; }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  window.addEventListener('online', () => void check());
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) void check(); });
  window.setInterval(() => void check(), 10 * 60 * 1000);
  window.setTimeout(() => void check(), 5000);
}
