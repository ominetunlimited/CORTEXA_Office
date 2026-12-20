# Stage 10C report: push notifications on phones (Android)

## Implementation summary
Phones can now register for push alerts. The Android app asks permission, registers with Firebase Cloud Messaging (FCM), and stores the token on the server. The existing dispatcher sends the same generic line it sends to browsers ("You have a new approval") plus a link, so no confidential content passes through Google. Tapping an alert opens the item it was about, whether the app was closed or already open. Signing out removes the phone from the server so the next person on a shared phone is not sent the previous person's alerts.

Not in this stage, and why:
- **Windows**: direct (non-Store) installers have no push channel. Windows Notification Service needs a Microsoft Store identity. The plan for 10F is a tray helper that polls while the app is running, with Store distribution as a later option.
- **iOS**: deferred to 10E. It needs an Apple Developer account, APNs key and a Mac, none of which exist yet. Nothing about iOS has been tested.

## Architecture changes
- `device_push_tokens` table, select-only RLS, `token` column hidden from the browser by column grants. A token belongs to one person at a time and follows the last sign-in. Maximum ten phones per person.
- `private.enqueue_deliveries` queues a push delivery if the person has a web subscription or a phone token.
- `private.close_sessions` (deactivation and deletion, from 10B) also forgets phone tokens.
- Edge Function `dispatch-notifications` sends to browsers through Web Push and to Android through FCM HTTP v1. The FCM channel switches on only when `FCM_SERVICE_ACCOUNT_JSON` exists.
- Client: `src/platform/push.ts` (loads the Capacitor plugin only inside the Android shell), `push-link.ts` (strict link parsing), a "Notifications on this phone" control in Account, Notifications.

## Database changes
`20261228090000_native_push.sql`. Applied live to project `qbxvukizvfzjhdmfwzpf`.

## Files created and modified
Created: `supabase/migrations/20261228090000_native_push.sql`, `supabase/functions/_shared/fcm.ts`, `src/platform/push.ts`, `src/platform/push-link.ts`, `tests/unit/fcm.test.mts`, `tests/unit/push-link.test.mts`, `tests/e2e-native-push.cjs`, Android icons `ic_stat_cortexa` (five densities) and `colors.xml`, this report.
Modified: `dispatch-notifications/index.ts`, `src/lib/store.tsx`, `src/components/NotificationSettings.tsx`, `AndroidManifest.xml`, `.github/workflows/shells-poc.yml`, `.gitignore`, `package.json`, `shells/capacitor/package.json`, `scripts/test-db.mjs`.

## Features preserved
Web push, email delivery, in-app inbox and realtime, deep links from email, account lifecycle, device check, offline start, organisation switcher.

## Integrations touched
Firebase Cloud Messaging (code only, no Firebase project exists yet). `@capacitor/push-notifications` 9.0.2.

## Security considerations
- Alert text is generic. The link carries only a notification id, which the server returns only to its recipient, and the record then opens through its own permission checks.
- Tokens are unreadable to the browser, and the sender-only functions are refused to signed-in users (checked live in a rolled-back transaction).
- Deactivated or deleted accounts cannot register and lose their tokens.
- The service account key is a Supabase secret that Omini sets. It never enters the repository or chat.
- `google-services.json` is gitignored and supplied to CI from a secret.
- A bug found by the new test: the Capacitor plugin object looks like a promise to JavaScript, so returning it from an async function hangs forever. It would have broken the feature silently on a real phone. Fixed by holding it in a plain object.

## Tests performed
- Database: 1099 passed, 0 failed (new 10C block covers validation, visibility, takeover, ten-phone cap, delivery queueing, deactivation).
- Unit: 17 passed (FCM signing with a real RSA key, message shape, error mapping, link parsing).
- New mock end-to-end in a simulated Android shell (real plugin JavaScript against a faked native bridge): 19 passed.
- Regression: notifications 20, account lifecycle 22, device check 12, switcher 22, startup 22, offline start 11, all passed. Typecheck and production build clean. `cap sync android` succeeds.
- Live: migration applied; token save, bad input refusal, hidden token column, sender-only functions and removal verified in a rolled-back transaction. Security advisor shows only the intended authenticated-function warnings.

## Not verified (honest list)
- No real FCM delivery. There is no Firebase project yet, and the sender and the Android registration path are untested against Google.
- No test on a real phone. The simulated bridge proves our code, not the Android notification stack.
- The Edge Function was syntax-checked (esbuild) but not type-checked (no Deno here), and **it is not deployed yet**. I will deploy it once the Firebase secret exists, so a live run follows immediately.
- The Android application ID is now the final `app.cortexa.office` (chosen by Omini on 20 December). Firebase binds to it, and it is permanent once on Google Play. The Windows shell keeps its placeholder identifier until 10F.

## Outstanding issues
Device check reports from Windows and Android (10A) are still owed. Windows has no push route. iOS is deferred.

## Next stage
10D: Android internal testing build (final application ID, signing, Play internal track once a Google Play account exists), then 10E iOS, 10F Windows installer and tray notifications, 10G device matrix report.

## Addendum, 20 December: first real-phone test
Omini installed the build on an Infinix phone (Android 13, WebView 159) and ran the Device check. Results: storage, durability across app restarts (records from 62 minutes earlier intact), encryption, camera present, and backend reach (HTTP 200) all passed. Fingerprint unlock is unavailable (needs a native biometric adapter, a later item). The phone registered with the server (one token row), so the registration path works on real hardware.

Two findings from the same test:
1. **No alert when a meeting was due.** Not a push fault. The server only ever notified for invitations, reschedules, cancellations and replies, never for a meeting about to start (the Stage 5B migration deferred it to "Stage 8" and it was not built), and note reminders fired only while the app was open. Fixed with migration `20261229090000_due_reminders.sql`: a per-minute job `send-due-reminders` that tells the organiser and non-declining participants once, 15 minutes before the start (setting `meeting.reminder_minutes`), reading times in the organisation's timezone, and fires due note reminders for closed apps. Applied live; the job is active. Database tests now 1114 passing (14 new).
2. **App icon.** The launcher icon and splash screen were the Capacitor defaults. Replaced with the CORTEXA logo (adaptive icon on the brand navy, legacy and round variants, splash on navy).

Still not verified: delivery of a real FCM alert to the phone and tap-to-open on the device. That is the next test after rebuilding the APK.
