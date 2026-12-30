/* CORTEXA boot watchdog (external file so CSP stays strict). */
(function () {
  var boot = (window.__cortexaBoot = { started: Date.now(), mounted: false });
  /* Apply saved working atmosphere & independent document canvas before first paint */
  try {
    var t = localStorage.getItem('cortexa.theme') || 'dark';
    if (t === 'ash') t = 'dark';
    var mode = t;
    if (t === 'system') {
      mode = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    if (mode !== 'light' && mode !== 'dark' && mode !== 'paper' && mode !== 'soft') mode = 'dark';
    document.documentElement.setAttribute('data-theme', mode);
    if (mode === 'dark') document.documentElement.classList.add('dark');
    var canvas = localStorage.getItem('cortexa.doc-canvas') || 'paper';
    if (canvas !== 'white' && canvas !== 'paper' && canvas !== 'sage' && canvas !== 'dark') canvas = 'paper';
    document.documentElement.setAttribute('data-doc-canvas', canvas);
  } catch (e) { /* ignore */ }

  var BENIGN = /ResizeObserver loop|Script error\.?$|Non-Error promise rejection/i;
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

  setInterval(function () {
    if (boot.mounted && Date.now() - boot.started > 15000) {
      try { sessionStorage.removeItem(GUARD); sessionStorage.removeItem('cortexa.chunk-reload'); } catch (e) { /* ignore */ }
    }
  }, 5000);

  window.addEventListener('error', function (e) {
    var t = e && e.target;
    if (t && t !== window && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
      var src = t.src || t.href || '';
      if (/\/assets\//.test(src)) showDiag('CORTEXA could not load', 'Failed to fetch dynamically imported module: ' + src);
    }
  }, true);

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
    } catch (e) { /* storage blocked */ }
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

  setTimeout(function () {
    showDiag(
      'CORTEXA is taking a while to start',
      'The application bundle may still be loading, or script execution is blocked. Try a hard refresh (Ctrl/Cmd+Shift+R).'
    );
  }, 12000);
})();
