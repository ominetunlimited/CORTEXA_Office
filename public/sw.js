/* CORTEXA service worker — app-shell cache + offline fallback.
   Strategy:
   - Install: warm the shell cache (best-effort; never blocks activation).
   - Navigation requests: network-first, fall back to the cached shell offline.
   - Same-origin hashed assets: cache-first with background refresh.
   - A new deployment activates immediately (skipWaiting) and claims clients
     (clientsClaim) so users are never stranded on a stale cached build.
   Everything resolves relative to the worker's own scope, so the worker is
   safe whether CORTEXA is hosted at a domain root or a sub-path.           */

const CACHE = 'cortexa-shell-v9';

self.addEventListener('install', (event) => {
  const shell = ['./', './index.html', './manifest.webmanifest', './favicon.svg', './favicon.ico',
    './fonts/inter-latin-wght-normal.woff2', './fonts/inter-latin-ext-wght-normal.woff2',
    './fonts/ibm-plex-mono-latin-400-normal.woff2', './fonts/ibm-plex-mono-latin-500-normal.woff2', './fonts/ibm-plex-mono-latin-600-normal.woff2'];
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        /* best-effort warm-up — individual misses must not fail the install */
        Promise.allSettled(shell.map((url) => cache.add(url).catch(() => undefined)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;

  // App navigations: try the network (always fresh), fall back to the shell.
  if (req.mode === 'navigate') {
    /* The network request is never abandoned. If it is slow the visitor is shown the cached shell,
       but the fresh page still finishes and replaces the cached copy, so the next open is current. */
    const net = fetch(req).then((res) => {
      const type = res.headers.get('content-type') || '';
      /* Remember the shell only if it is a genuine page. An error page served
         while a deployment is switching over must never become the offline app. */
      if (res.ok && res.status === 200 && type.includes('text/html')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => undefined);
      }
      return res;
    });
    net.catch(() => undefined);
    event.respondWith(
      Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 3500))])
        .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./') || net))
    );
    return;
  }

  // Static assets (content-hashed by the build): cache-first + refresh.
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});


/* Web push (Stage 8). The payload only ever names a kind of item and a link; it never carries the item itself.
   The alert uses the full-colour icon everywhere and a monochrome badge where the platform supports one
   (Android and Windows). iOS ignores a custom small monochrome icon and shows the app icon instead. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 80) : 'CORTEXA';
  const body = typeof data.body === 'string' && data.body ? data.body.slice(0, 140) : 'You have a notification.';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/badge-mono-96.png',
    tag: typeof data.tag === 'string' ? data.tag : 'cortexa',
    data: { url: typeof data.url === 'string' ? data.url : './' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = new URL('./', self.location.href).href;
  try {
    const u = new URL(event.notification.data && event.notification.data.url, self.location.href);
    if (u.origin === self.location.origin) target = u.href;      /* never follow a link to another site */
  } catch { /* keep the app root */ }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin));
      if (open) return open.focus().then(() => (open.navigate ? open.navigate(target) : undefined)).catch(() => self.clients.openWindow(target));
      return self.clients.openWindow(target);
    })
  );
});
