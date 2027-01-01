import { watchForNewBuild } from "./platform/app-update";
import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { MenuHost } from "./components/ContextMenu";
import { applyDocCanvas, applyTheme, watchSystemTheme } from "./lib/theme";
import { platform, shouldRegisterServiceWorker } from "./platform";

applyTheme();
applyDocCanvas();
watchSystemTheme();

/* CORTEXA bootstraps instantly; the registry persists in local storage so the
   first paint is immediate and data survives refresh, logout and restarts.   */

declare global {
  interface Window {
    __cortexaBoot?: { started: number; mounted: boolean };
  }
}

const rootEl = document.getElementById("root");

function dismissSplash() {
  if (window.__cortexaBoot) window.__cortexaBoot.mounted = true;
  const splash = document.getElementById("boot-splash");
  if (splash) splash.style.display = "none";
  /* Once mounted, a stale startup diagnostic must never cover the workspace. */
  const diag = document.getElementById("boot-error");
  if (diag) diag.style.display = "none";
}

/* Fires only after React has committed the first render. Rendering is
   asynchronous, so marking the app as started right after render() was called
   hid first-render crashes from the boot diagnostic. */
function Started({ children }: { children: React.ReactNode }) {
  React.useEffect(() => { dismissSplash(); }, []);
  return <>{children}</>;
}

/* The device check is a standalone page: it must work with no account, no network and no workspace. It opens at
   /#device-check in any browser, and first in the proof-of-concept shells (built with VITE_POC_SHELL=1). */
const DeviceCheck = React.lazy(() => import("./platform/DeviceCheck"));
const wantsCheck = window.location.hash === "#device-check" ||
  (import.meta.env.VITE_POC_SHELL === "1" && window.location.hash !== "#app");

try {
  if (!rootEl) throw new Error("Missing #root mount node.");
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <Started>
        {wantsCheck ? (
          <React.Suspense fallback={null}><DeviceCheck /></React.Suspense>
        ) : (
          <><App /><MenuHost /></>
        )}
      </Started>
    </React.StrictMode>
  );
} catch (err) {
  /* A synchronous render failure must never leave a blank page. */
  dismissSplash();
  const diag = document.getElementById("boot-error");
  const detail = document.getElementById("boot-error-detail");
  if (diag && detail) {
    detail.textContent = err instanceof Error ? err.message : String(err);
    diag.style.display = "flex";
  }
}

/* Register the CORTEXA service worker (production builds only, so the dev
   server is never hijacked by a stale cache). Registration resolves relative
   to the app base path so sub-path deployments scope correctly, and any
   failure is silent — offline support is progressive enhancement.           */
if ("serviceWorker" in navigator && import.meta.env.PROD && shouldRegisterServiceWorker(platform())) {
  window.addEventListener("load", () => {
    /* Only reload for a genuine update. On a first visit the new worker also
       claims the page, and reloading then would restart the app (and cut the
       start-up animation) a moment after it opened. */
    const hadController = !!navigator.serviceWorker.controller;
    const base = import.meta.env.BASE_URL || "/";
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then((reg) => {
        watchForNewBuild(reg);
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "activated" && hadController) {
              window.location.reload();
            }
          });
        });
      })
      .catch(() => {
        /* offline capability is progressive enhancement — never fatal */
      });
  });
}
