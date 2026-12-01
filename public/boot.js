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

  function showDiag(title, detail) {
    if (boot.mounted) return;
    var el = document.getElementById('boot-error');
    if (!el) return;
    document.getElementById('boot-error-title').textContent = title;
    document.getElementById('boot-error-detail').textContent = detail || '';
    el.style.display = 'flex';
    var splash = document.getElementById('boot-splash');
    if (splash) splash.style.display = 'none';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('boot-reload');
    if (btn) btn.addEventListener('click', function () { location.reload(); });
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
