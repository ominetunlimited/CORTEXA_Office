# Stage 10A report: platform adapter and proof-of-concept shells

## Implementation summary
One web build now knows where it runs (browser, Windows shell, Android or iOS shell). A standalone **Device check** page measures, on a real device, the things the native shells depend on. Proof-of-concept Windows (Tauri 2) and Android (Capacitor 9) shells are built by GitHub Actions and open the Device check first. No change to what the web app does for users, except one deliberate policy: native shells do not register the service worker.

## Architecture changes
- `src/platform/detect.ts` and `index.ts`: shell, operating system and engine detection, from injected globals so it is testable. Tauri is detected by `__TAURI_INTERNALS__`, Capacitor by `Capacitor.isNativePlatform()`.
- Service worker policy: shells ship the app files inside the installer, so a service worker would only add a second, older copy that can outlive an update. Offline data already uses IndexedDB, which needs no service worker. Browsers are unchanged.
- `src/platform/check.ts`: the checks, with every browser capability injected. Durability test: each launch writes a 2 MB reproducible test record and re-verifies the records of earlier launches byte for byte. A launch counter in the small settings store tells "first launch" apart from "the database was emptied", which fails loudly.
- `src/platform/DeviceCheck.tsx`: the page. Opens at `/#device-check` in any browser and first in shells built with `VITE_POC_SHELL=1`. It holds no account data and sends nothing anywhere.
- `shells/tauri` (Windows NSIS installer, current user, no plugins, window permissions only, CSP mirroring the web one) and `shells/capacitor` (Android project, camera permission not required).
- `.github/workflows/shells-poc.yml`: web build, Windows installer, Android debug APK. `ci.yml` now also runs `test:platform`.

## Database changes
None.

## Files
Created: `src/platform/*`, `shells/*`, `.github/workflows/shells-poc.yml`, `tests/unit/platform.test.mts`, `tests/e2e-device-check.cjs`, `docs/device-check-guide.md`, this report.
Modified: `src/main.tsx`, `src/vite-env.d.ts`, `package.json`, `.github/workflows/ci.yml`.

## Features preserved
Everything. Startup (22) and offline-start (11) end-to-end suites still pass.

## Security considerations
- The Tauri window is given `core:default` only: no file system, shell or network plugin is exposed to the web app.
- The shells use a placeholder application id, `app.cortexa.office.poc`. The final id is permanent once published to a store, so it is Omini's decision, not mine.
- The builds are unsigned debug builds. They must never be distributed beyond testers.
- The Device check report contains platform and result text only.

## Tests performed
- `npm run test:platform`: 10 passed (shell and OS detection including iPadOS, engine labels, service worker policy, durability first launch, second launch, a flipped byte, an emptied database, trimming to five records, missing capabilities, backend failures).
- `tests/e2e-device-check.cjs` (real Chromium): 12 passed, including a real reload for the second launch and a real database deletion for the emptied-database failure.
- `tsc` clean, production build passes, `verify` job green.
- CI: the web, Windows installer and Android debug APK jobs all succeeded on the PR. Artifact sizes: Windows installer about 2.2 MB, APK about 5.6 MB.

## Not verified, and why
- **Neither shell has been installed or run.** My workspace has no Android SDK, no Windows and no devices, and it cannot download the CI artifacts. A green build proves that it compiles and packages, not that it works.
- The central risk from the evaluation, whether saved data survives in each shell, is exactly what the Device check measures, and the results do not exist until Omini runs it.
- iOS: not built, not tested. No Mac, Apple account or iPhone is available.
- Whether the Windows installer's unsigned warning behaves as described, and whether Play Protect warns about the APK, are expectations, not observations.

## Outstanding issues
- Default launcher and installer icons: the Windows installer uses the brand icon scaled from 512 px (low resolution); the Android app uses Capacitor's generic icon. Proper brand assets belong with release work.
- Email confirmation and invitation links open in the system browser, not the app. Deep links are designed in 10C and 10D.

## Next stage
Omini runs the Device check on Windows and Android and reports. The results decide whether 10C (native push adapters: FCM for Android, WNS or the system toast route for Windows, APNs later) can build on IndexedDB as is, or needs a native storage fallback first.
