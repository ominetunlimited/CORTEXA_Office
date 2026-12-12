/* CORTEXA boot watchdog (external file so the production CSP can stay strict).
   Purpose: if the application fails to START, show a readable diagnostic
   instead of a blank page. It must never interfere once the app is running:
   after React has mounted, runtime errors belong to the in-app ErrorBoundary
   and are not allowed to cover the workspace. */
(function () {
  var boot = (window.__cortexaBoot = { started: Date.now(), mounted: false });
  /* apply the saved appearance before first paint to avoid a light flash */
  try {
    var t = localStorage.getItem('cortexa.theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) { /* ignore */ }

  var BENIGN = /ResizeObserver loop|Script error\.?$|Non-Error promise rejection/i;

  /* Failures to LOAD the app (a stale cache after a release, a chunk that no
     longer exists) are repaired automatically, once: drop the old worker and
     caches, then reload. Only if that has already been tried do we show the
     diagnostic, so people do not see an error screen for a self-healing glitch. */
  var LOADFAIL = /dynamically imported module|Importing a module script failed|Loading chunk|Loading CSS chunk|error loading dynamically|Unable to preload|Failed to fetch dynamically/i;
  var GUARD = 'cortexa.recovered';

  function recover() {
    try { if (sessionStorage.getItem(GUARD)) return false; sessionStorage.setItem(GUARD, '1'); } catch (e) { return false; }
    var jobs = [];
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
      }
      if (window.caches && caches.keys) {
        jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      }
    } catch (e) { /* ignore */ }
    Promise.all(jobs).then(function () { location.reload(); }, function () { location.reload(); });
    return true;
  }

  var diagTimer = 0;
  function showDiag(title, detail) {
    if (boot.mounted) return;
    if (LOADFAIL.test(detail || '') && recover()) return;
    /* brief grace period: if the app mounts a moment later, never flash an error */
    clearTimeout(diagTimer);
    diagTimer = setTimeout(function () {
      if (boot.mounted) return;
      var el = document.getElementById('boot-error');
      if (!el) return;
      document.getElementById('boot-error-title').textContent = title;
      document.getElementById('boot-error-detail').textContent = String(detail || '').slice(0, 160);
      el.style.display = 'flex';
      var splash = document.getElementById('boot-splash');
      if (splash) splash.style.display = 'none';
    }, 1500);
  }

  /* the app mounted and stayed up: allow self-repair again on a later release */
  setInterval(function () {
    if (boot.mounted && Date.now() - boot.started > 15000) {
      try { sessionStorage.removeItem(GUARD); sessionStorage.removeItem('cortexa.chunk-reload'); } catch (e) { /* ignore */ }
    }
  }, 5000);

  /* a script or stylesheet that cannot be fetched */
  window.addEventListener('error', function (e) {
    var t = e && e.target;
    if (t && t !== window && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
      var src = t.src || t.href || '';
      if (/\/assets\//.test(src)) showDiag('CORTEXA could not load', 'Failed to fetch dynamically imported module: ' + src);
    }
  }, true);

  /* Retry that really retries: drop the service worker and cached copies of the
     app, optionally the demo data saved in this browser, then load a fresh copy. */
  function repair(clearData) {
    var jobs = [];
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
      }
      if (window.caches && caches.keys) {
        jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      }
    } catch (e) { /* ignore */ }
    try {
      sessionStorage.removeItem(GUARD); sessionStorage.removeItem('cortexa.chunk-reload');
      if (clearData) {
        Object.keys(localStorage).filter(function (k) { return /^cortexa\.db\./.test(k); }).forEach(function (k) { localStorage.removeItem(k); });
      }
    } catch (e) { /* storage blocked: nothing to clear */ }
    var go = function () { try { var u = new URL(location.href); u.searchParams.set('r', String(Date.now())); location.replace(u.toString()); } catch (e) { location.reload(); } };
    Promise.all(jobs).then(go, go);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var a = document.getElementById('boot-reload');
    var b = document.getElementById('boot-reset');
    if (a) a.addEventListener('click', function () { repair(false); });
    if (b) b.addEventListener('click', function () { repair(true); });
  });

  window.addEventListener('error', function (e) {
    var msg = (e && e.message) || '';
    if (BENIGN.test(msg)) return;
    showDiag('CORTEXA hit a startup error', msg || 'Unknown error');
  });
  window.addEventListener('unhandledrejection', function (e) {
    var reason = e && e.reason ? (e.reason.message || String(e.reason)) : '';
    if (BENIGN.test(reason)) return;
    showDiag('CORTEXA hit a startup error', reason || 'Unknown rejection');
  });

  /* If the app has not mounted after 12s, surface a hint rather than spinning. */
  setTimeout(function () {
    showDiag(
      'CORTEXA is taking a while to start',
      'The application bundle may still be loading, or script execution is blocked. Try a hard refresh (Ctrl/Cmd+Shift+R). If it persists, check the browser console and the deployment build logs.'
    );
  }, 12000);
})();
