# Device check: how to test the proof-of-concept shells

The Windows installer and the Android app open the **Device check** page first. The same page opens in any browser at `https://<your site>/#device-check`.

## Get the apps
1. Open the GitHub Actions run for the pull request, scroll to **Artifacts**, and download `cortexa-windows-poc-unsigned` and `cortexa-android-poc-debug` (each is a zip with one file inside).
2. Windows: unzip, run the `.exe`. Windows will warn because the file is unsigned: choose **More info**, then **Run anyway**. It installs for the current user only. Remove it later from Settings, Apps.
3. Android: unzip, copy the `.apk` to the phone, open it, and allow "install unknown apps" for the app you opened it from. Play Protect may warn about a debug build. Remove it later like any app.

## On each device
1. Read the automatic checks. Note anything marked **Problem**.
2. Do the three tests that need you (save a file, open a web link, camera) and answer Yes, No or Not sure.
3. **Closing and reopening is the most important test.** Close the app completely, open it, and look at "Saved data survives closing the app". Repeat after restarting the device, and again the next day.
4. Press **Copy report** and paste it into the chat. If copying is blocked, use **Download report** or copy the text in the box.

## Optional: test the real backend from the shell
By default the shells are built without a backend address, so the "Reach the CORTEXA backend" line says it is in demo mode. To test the real thing, in GitHub open the repository, Settings, Secrets and variables, Actions, **Variables**, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (both public values, the same ones set on Vercel). Then Actions, **Shells proof of concept**, **Run workflow**. Never put a secret key in either variable.

## What a failure means
- Saved data lost between launches: the shell cannot hold the offline vault as built. Tell me before anything else.
- Backend unreachable: a cross-origin or security setting in the shell needs changing.
- Save file did nothing: the shell needs a native save adapter (planned if the test shows it).
- Camera failed: the shell needs a camera permission or a native scanner plugin.
