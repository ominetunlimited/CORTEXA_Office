# Stage 10: Native shell framework evaluation

Status: **proposal for approval. No native code has been written.**
Prepared: 17 December 2026
Governing text: master directive Section 19 (Windows, iOS and Android application architecture), Section 20 (notifications), Section 25 (offline), Section 26 (hybrid and field work), Section 35.5 (device tests), Section 37 rule 27 ("no treating a web preview as proof of native mobile or desktop readiness").

How to read the evidence tags used below:

- **[V]** read from a named source during this evaluation (sources at the end).
- **[R]** read in the CORTEXA repository today.
- **[K]** my own working knowledge, not re-verified in this session. Treat as a hypothesis.
- **[PoC]** cannot be settled by reading. It must be tested on a real device in the proof of concept.

Nothing here has been run on a Windows machine, an iPhone or an Android phone. This document is a reasoned recommendation, not a test result.

---

## 1. What the shells must carry

CORTEXA today is a React 18, TypeScript and Vite single page application, served from Vercel, talking to Supabase. The native shells are not a second application. They are a host for the same build. So the real question is which host keeps each of these web-platform dependencies alive, or replaces it with a proper native equivalent.

| Dependency in the repo [R] | Where | What a shell must do |
| --- | --- | --- |
| Service worker app-shell cache (`public/sw.js`, cache v8) | offline start | Inside a native shell the app assets should ship inside the binary, so offline start does not depend on a service worker. Service worker support inside mobile WebViews is limited [K][PoC]. |
| Web Push with VAPID (`notif-service.ts`, `dispatch-notifications` function sends `endpoint, p256dh, auth`) | Stage 8 | Native shells receive pushes through APNs (iOS) and FCM (Android), not VAPID. The dispatcher needs two new delivery adapters and a device-token table. |
| WebAuthn biometrics (`biometrics.ts`, `rp: { id: rpId() }`) | Account, lock screen | WebAuthn is bound to a web origin. A bundled app has a different origin. Native biometric APIs (Face ID, Android BiometricPrompt, Windows Hello) are the correct replacement inside shells [K][PoC]. |
| Encrypted IndexedDB vault and outbox (`vault.ts`, `outbox.ts`, AES-GCM, non-extractable key held in IndexedDB) | Stages 9A, 9B | The server is the source of truth, but the outbox holds unsynced work. If the WebView evicts IndexedDB, unsynced work is lost. This is the most serious technical risk in this stage (section 6). |
| `getUserMedia` camera and `ImageCapture` (`scan/CameraOverlay.tsx`) | CORTEXA Scan | Works in a WebView only if the shell grants the camera permission correctly. A native scanner plugin gives better edge detection and on-device OCR later. |
| Localhost scan bridge (`bridge/`, port 47631, eSCL, SANE, WIA) | scanner hardware | Desktop only. A Windows shell could eventually absorb the bridge, but this stage should not change it. Phones use the camera. |
| Supabase Auth redirects, invitation links, `/join` page | sign-in, onboarding | A bundled app needs deep links (custom scheme or verified app links) added to the Supabase redirect allow-list. |
| No in-app account deletion | none found [R] | Apple requires it for any app that supports account creation (section 5). A real gap, independent of framework. |

---

## 2. Options considered

**A. Tauri 2 for all three platforms.** One shell technology. Windows uses WebView2, iOS uses WKWebView, Android uses the system WebView, with a Rust core.

**B. Tauri 2 for Windows, Capacitor for iOS and Android.** Two shell technologies around the same web build. This was my earlier leaning. It is not binding and is tested here.

**C. Electron for Windows, Capacitor for iOS and Android.** Electron bundles Chromium and Node.

**D. React Native, Flutter or .NET MAUI.** These replace the user interface layer with a new one.

**E. Progressive Web App and Trusted Web Activity only.** No shell.

---

## 3. Findings per option

### A. Tauri 2 everywhere

- Tauri 2.0 went stable on 2 October 2024 with iOS and Android as a headline feature [V1]. The same announcement says the mobile developer experience was "not completely" satisfactory, that not all official plugins support mobile, that "not all plugins are as stable as Tauri itself", and that the release GitHub action did not yet automate mobile builds [V1]. That text is more than two years old. It tells me what to test, not what is true today.
- The official notification plugin covers local notifications. Server push on iOS and Android comes from third-party plugins. One I read has 11 commits, a "0.1" version, and says its iOS listeners "register but don't deliver events on iOS yet" [V2]. Another is more active (593 commits, MIT, FCM and APNs behind a feature flag) but is a single-maintainer project and states "Windows support is not yet available" for push [V3].
- Windows code signing is documented, including Azure Artifact Signing and custom sign commands [V4].
- Strengths: one toolchain, small binaries, scoped permission model, a Rust core usable for secure storage and the scanner bridge [V5 for the general claims].
- Risk concentrated here: **mobile push is the weakest link**, and push is central to this product (Master Section 20, 35.6).

### B. Tauri 2 for Windows, Capacitor for mobile

- Capacitor ships an official Push Notifications plugin. On iOS the token is the APNs token. On Android the plugin bundles FCM and needs `google-services.json`. It supports a separate white-on-transparent notification icon on Android [V6].
- Limits stated in the same docs: **iOS silent push is not supported**, data-only Android messages do not reach the app when it was killed without extra native code, and Doze can delay delivery [V6]. Capacitor 9 also drops the `alert` foreground presentation option on iOS [V7].
- Capacitor 9 requirements: iOS 16 or later, Android minSdk 26 (target 37), **Xcode 27 or newer, Node 24 or newer, Android Studio 2026.1.4 or newer** [V7]. Capacitor 8 was announced on 8 December 2025 with Swift Package Manager as the new iOS default [V8]. CocoaPods repositories become read-only on 2 December 2026 [V7], so new work must use Swift Package Manager.
- This is the strongest mobile ecosystem on the evidence I could read: camera, biometrics, secure storage, share sheet and file plugins exist as maintained packages [K].
- Cost: two shell toolchains (Rust and Cargo for Windows, Xcode and Gradle for mobile) around one web codebase.

### C. Electron for Windows

- Electron does not support the Web Push API out of the box. `pushManager.subscribe()` fails with "push service not available". Workarounds reverse-engineer Chromium's FCM client, or use your own WebSocket connection, which is what Slack is reported to do [V9]. The source is an individual's article, so it is an indication, not a specification.
- Advantages: mature updater and signing practice, identical rendering on every Windows machine [V5].
- Disadvantage: larger installers and memory use [V5], and it still needs a custom push path on Windows, so it does not remove the hardest Windows problem.

### D. React Native, Flutter, .NET MAUI

These need the user interface rebuilt. Master Part 0 and Section 1 forbid an indiscriminate rewrite, and the repository holds a full set of working screens, a design system, and offline logic already built in web technology. A rebuild would throw away verified work to gain nothing the Capacitor route does not already give. **Rejected.**

### E. PWA and Trusted Web Activity only

- The master is explicit that a browser deployment is not a native application (Section 19.1, rule 27). The web app remains a supported channel, but it cannot be the answer to this stage.
- Apple's guideline 4.2 says an app "should include features, content, and UI that elevate it beyond a repackaged website" [V10]. That is a risk for any shell on iOS, and I address it in section 5. It also means a bare wrapper should not be the plan on iOS.
- WebKit documents that Home Screen web apps get the same quota as in the browser and that eviction can follow "a long period without user interaction" [V11]. That is a reason not to rely on browser storage for unsynced work, in any option.
- **Rejected as the deliverable, kept as the fallback channel.**

---

## 4. Criteria matrix (master Section 19.1 list)

Cells give the position of each option. They are qualitative, with an evidence tag. I have not invented scores.

| Criterion | A. Tauri everywhere | B. Tauri Windows + Capacitor mobile | C. Electron Windows + Capacitor mobile |
| --- | --- | --- | --- |
| Windows packaging | WebView2 shell, MSI or NSIS installers [V4][K] | Same as A | Mature builders, larger installer [V5] |
| Windows notifications | Local toast via plugin [V3]. Push when the app is closed is unsolved [V3][PoC] | Same as A | Local toast works. Web Push absent, needs FCM workaround or socket [V9] |
| iOS packaging | Supported, rough edges reported [V1][PoC] | Xcode project from Capacitor, SwiftPM default [V8] | Same as B |
| Android packaging | Supported [V1] | Gradle project, mature [K] | Same as B |
| Native camera | Plugin dependent [PoC] | Mature plugins [K][PoC] | Same as B |
| File access | Strong on desktop, mobile plugin dependent [PoC] | Share and file plugins exist [K] | Same as B |
| Secure storage | Rust side can use OS keystores [K] | Keychain and Keystore plugins [K] | Node side, OS keychain via libraries [K] |
| Push (APNs, FCM) | Third-party only, iOS immature [V2][V3] | Official plugin, silent push unsupported on iOS [V6] | Same as B on mobile |
| Biometrics | Official plugin exists for mobile [K][PoC] | Maintained plugins [K][PoC] | Same as B on mobile |
| Offline persistence | WebView storage, eviction behaviour unproven [PoC] | Same, with option of native SQLite plugin [K] | Same |
| Background sync | Limited on mobile by the operating systems [K] | Same | Same |
| Performance | Native WebView, small footprint [V5] | Same | Heavier on Windows [V5] |
| Accessibility | Inherits WebView accessibility [K][PoC] | Same | Chromium accessibility [K] |
| App Store | Review risk under 4.2 for all options [V10] | Same | Same |
| Google Play | Account testing rule applies (section 5) [V12] | Same | Same |
| Windows installer and update | Built-in updater with signing [V4][K] | Same as A | Established updater [V5] |
| Maintenance cost | One shell stack, but immature mobile plugins | Two shell stacks, mature mobile ecosystem | Two shell stacks, larger Windows runtime |

---

## 5. Recommendation

**Option B, subject to a proof of concept that must pass before any production work: Tauri 2 for Windows, Capacitor for iOS and Android, one shared web build, one thin platform adapter layer.**

Reasons, in order of weight:

1. **Push decides the mobile choice.** Push is a master requirement and is already shipped for the web. On the evidence I could read, Capacitor is the only option with an official, maintained APNs and FCM path. Tauri's mobile push is third-party and, in the one case I read in detail, not yet delivering iOS events [V2][V3].
2. **Windows does not need Electron's weight to solve the same problem.** Both Tauri and Electron lack ready web push on Windows [V3][V9]. The practical Windows design is the same either way: the app lives in the system tray, holds a live Supabase Realtime connection, and raises native toasts. True push to a closed Windows app through WNS needs an Azure app registration [V13] and is a stretch goal, not a launch dependency.
3. **No rewrite.** Options B and C keep the existing UI, tests and offline code. D is rejected.
4. **Honest cost.** Option B has two shell toolchains. I judge that cheaper than building mobile push plumbing in Tauri plugins and carrying it ourselves, but that judgement is a hypothesis until the proof of concept runs.

What would change my recommendation: if the Tauri mobile spike passes every push and camera test cleanly, one stack (option A) becomes attractive because it halves the shell maintenance. The proof of concept is designed to let that happen.

### The architecture that makes this safe

Add one thin layer, `src/platform/`, with a single interface the web app calls: `push`, `secureStore`, `biometric`, `camera`, `files`, `share`, `deepLink`, `lifecycle`. The web implementation is what exists today. The Tauri and Capacitor implementations live in `native/desktop` and `native/mobile` and are loaded only inside those shells. The main application never imports `@tauri-apps` or `@capacitor` directly. This keeps the web build clean, keeps all 1,025 database tests and the mock end-to-end suites unaffected, and lets us swap a shell later.

Other decisions that follow from the findings:

- **Bundle the web build inside each shell.** It gives offline start without a service worker, removes dependence on live hosting, and helps against the "repackaged website" objection. The shell checks the server for a newer compatible version and tells the user to update. Remote-loading the live site is rejected for offline and review reasons.
- **Server stays the source of truth for push.** Add a `device_tokens` table (platform, token, user, organisation, last seen) beside the Web Push table, and two adapters in the dispatcher: FCM HTTP v1 and APNs. Tokens are registered through an RPC that checks the caller, never through client-side writes. Revocation and the two-device limit already built apply to these tokens too.
- **Move the outbox to durable native storage inside the shells.** See section 6.
- **Native biometrics, not WebAuthn, inside shells.** The existing WebAuthn path stays for the web.
- **Deep links.** Invitation and Supabase Auth links need an app link or custom scheme and the matching redirect URLs in Supabase. This is a dashboard change for Omini at that stage.

### iOS and store realities

- Apple's guideline 4.2 requires more than a repackaged website [V10]. The iOS app must lean on real native value: camera scanning, push, Face ID, share sheet, offline vault. This is also why the proof of concept tests those features first.
- Apple requires in-app account deletion where accounts can be created [V10]. CORTEXA has none today [R]. It must be designed (what deletion means for an organisation member, audit records that must survive, last-administrator guard). **This is a pre-submission requirement and should be its own small stage.** It also fits the master's offboarding rules.
- Apple's 3.1.3(c) addresses apps sold directly to organisations [V10]. Because subscriptions belong to the organisation and are bought outside the app, I expect to be able to rely on it, but I have not confirmed this reading and it needs a check against the full guideline text before billing goes live.
- Google Play: new personal developer accounts created after 13 November 2023 must run a closed test with at least 12 testers opted in for 14 days before production [V12]. The page does not say whether organisation accounts are exempt. Register as an organisation if the store allows it, and confirm on the store's page.
- iOS builds need macOS and Xcode. Capacitor 9 asks for Xcode 27 [V7]. I cannot build iOS in my Linux sandbox. iOS must be built on a GitHub macOS runner or a Mac, and signed with Apple credentials I will not handle.
- Windows: signing is needed to avoid SmartScreen warnings, and Smart App Control can block unsigned apps outright. Since 2024 even EV certificates do not give instant reputation, so early releases may still warn [V4]. Whether Azure Artifact Signing is available to a Nigerian organisation is **not verified** here. The alternatives are an OV certificate from a certificate authority or a Microsoft Store (MSIX) route. This must be checked before the Windows release is planned.

---

## 6. The biggest technical risk: durable storage

The unsynced outbox and the offline vault live in IndexedDB today [R]. WebKit documents LRU eviction per origin and eviction after long inactivity for browser apps, and gives different, smaller quota fractions to non-browser apps [V11]. The same page does not say how a WKWebView inside a native app is treated, and I could not find a clear statement. Apple developer forum threads about IndexedDB disappearing in WebViews exist [search result, not read in full]. I therefore cannot promise that IndexedDB inside a Capacitor shell is durable.

Design response, to be proven in the proof of concept:

1. In shells, keep the encrypted outbox in a native durable store (SQLite or an app-private file) through the platform adapter. The encryption format stays the same.
2. Put the vault key in the Keychain, Android Keystore or Windows credential store, not in IndexedDB.
3. Keep the existing IndexedDB path for the web.
4. Test it deliberately: force-quit, low-storage, app update, and a week of disuse, on a real iPhone.

Until step 4 passes, the app must not tell a user that offline work is safe on iOS. The master (Section 25.2, rule 13) forbids false claims.

---

## 7. Proof of concept plan (Stage 10A)

Scope: a minimal shell for each platform around the real production build. No feature work. It exists to answer questions. Each test is pass or fail, run on a physical device, and recorded with the OS version and device model.

Common tests (all three platforms):

1. App installs from a signed or developer-signed build and starts offline from bundled assets.
2. Sign in, load a workspace, and read documents against the live Supabase project.
3. Follow an invitation deep link into the join page.
4. Camera scan opens, captures a multi-page document and uploads it.
5. Biometric unlock through the native API.
6. Offline: create a note and a task with the network off, force-quit the app, reopen, and see the unsynced work intact. Then reconnect and confirm it syncs with the real status shown.
7. Lock screen and idle lock still work.
8. Device registration counts against the two-device limit and can be revoked.
9. Keyboard, screen reader and large-text checks on one core screen.
10. Measure installer or app size and cold start time on the lowest-spec device we have.

Platform tests:

- **iOS and Android:** a real push arrives with the app in the background and killed, with the CORTEXA monochrome icon on Android. State plainly that iOS cannot show a custom monochrome small icon. Tap opens the right record. Preview text hides content by default.
- **Windows:** tray residency, native toast from a Realtime event, installer with an update path, and the signing route chosen.
- **Tauri mobile spike (to challenge option B):** the same camera, biometric, push and storage tests on Android and iOS under Tauri 2, so the comparison with Capacitor is based on our own results, not on the documents above.

Exit: a short report with the results table, a final framework decision, and a list of anything that failed. Production shell work (Stage 10B onward) starts only after Omini approves that report.

Proposed sequence after approval:

| Part | Content | Depends on |
| --- | --- | --- |
| 10A | Platform adapter interface, proof of concept shells, test report | approval, devices |
| 10B | In-app account deletion design and build (needed by Apple) | none, can run in parallel |
| 10C | Native push adapters (`device_tokens`, FCM, APNs), tied to the notification service | 10A, Firebase and Apple keys |
| 10D | Android app to internal testing | 10A, Google Play account |
| 10E | iOS app to TestFlight | 10A, Apple Developer account, macOS build |
| 10F | Windows installer, signing, updater | 10A, signing route |
| 10G | Device-matrix test report against Section 35.5 | all |

---

## 8. What I need from Omini (nothing is needed to read this document)

Approval and information, no secrets:

1. Approve or amend the recommendation (option B subject to the proof of concept) and the `src/platform/` adapter approach.
2. Which devices exist for testing: Windows version, Android phone model and version, iPhone or iPad model and iOS version, and whether any Mac is available. Without a real iPhone the iOS claims cannot be made.
3. Whether an Apple Developer Program account and a Google Play Console account exist, and whether they are personal or organisational.
4. Windows distribution preference: direct installer with signing, or Microsoft Store.
5. Whether Stage 10B (account deletion) can start now in parallel.

Later, only when each stage needs it: a Firebase project for FCM, an APNs key, store accounts, and a Windows signing route. Secret values go into Supabase secrets or CI secrets set by Omini, never into chat.

---

## 9. Limits of this evaluation

- Several sources are older than the products they describe (the Tauri 2.0 announcement is from October 2024). The proof of concept replaces them.
- I did not read vendor documentation for biometric, secure storage, camera or file plugins in this session. Those rows are marked [K] or [PoC].
- I did not verify store fees, the D-U-N-S requirement for organisation accounts, or Azure Artifact Signing eligibility by country.
- No performance, size or accessibility measurements exist yet.
- The Capacitor 9 release date was not stated on the page I read. Pin the version when the proof of concept starts, and check that our continuous integration can run Xcode 27 and Node 24 before choosing it over version 8.

---

## Sources

- V1: [Tauri 2.0 Stable Release](https://v2.tauri.app/blog/tauri-20/)
- V2: [tauri-plugin-mobile-push](https://github.com/yanqianglu/tauri-plugin-mobile-push) (stored copy, 20 October 2026)
- V3: [tauri-plugin-notifications](https://github.com/Choochmeque/tauri-plugin-notifications) (stored copy, 21 September 2026)
- V4: [Tauri: Windows Code Signing](https://v2.tauri.app/distribute/sign/windows/)
- V5: [PkgPulse, best desktop app frameworks 2026](https://www.pkgpulse.com/guides/best-desktop-app-frameworks-2026) (qualitative, no benchmarks)
- V6: [Capacitor Push Notifications API, v7 docs](https://capacitorjs.com/docs/v7/apis/push-notifications)
- V7: [Updating to Capacitor 9](https://capacitorjs.com/docs/updating/9-0)
- V8: [Announcing Capacitor 8](https://ionic.io/blog/announcing-capacitor-8)
- V9: [Bringing Web Push support to Node and Electron](https://medium.com/p/ce70eea1c0b0) (individual author)
- V10: [Apple App Review Guidelines](https://developer.apple.com/APP-store/review/guidelines/)
- V11: [WebKit: Updates to Storage Policy](https://webkit.org/?p=14403)
- V12: [Google Play: testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- V13: [Microsoft Learn: Windows push notifications](https://learn.microsoft.com/en-za/windows/apps/develop/notifications/push-notifications/)
