# Stage 11D report: live safety

26 December 2026. Branch `stage-11d-live-safety`.

## Inspected
Production mode, live data, sign-up, sign-in, password and storage code, Supabase plan and advisors.

## Found
- Production runs on the real backend (the handover said demo).
- Change password on the live app compared against the demo store and never changed the real password.
- There was no forgot-password screen.
- The repository is public.
- Supabase Free plan: no automatic backups.

## Changed
- Passwords: 8 to 12 characters when chosen. Sign-in accepts older longer passwords. The maximum is enforced by the app only; Supabase can enforce a minimum, not this maximum.
- Change password now checks and changes the real password and signs out other sessions.
- Forgot password: emailed code, new password, all sessions signed out. Needs the Supabase reset email template to include the code.
- "Account exists" at sign-up now offers sign-in and reset.
- Organisations: shared names allowed, shared email addresses refused, one account cannot open a second organisation of its own. Invitations to other organisations are unaffected.
- Nightly encrypted backup to Cloudflare R2, restore script, guide.
- Guide for moving file storage to R2 (not built).

## Database
`20270104090000_one_email_one_organisation.sql`. **Not yet applied to the live project**: the database tool asked for confirmation and none was given in time.

## Tests
- Database 1198 passed (5 new). Platform 47 passed. Connectors, type check and build passed.
- Browser: new account-access suite 12 passed. All other suites passed except two (below).
- Backup rehearsal on local Postgres 16: all checks passed.

## Not done or not proven
- `tests/e2e-offline.cjs` and `tests/e2e-offline-docs.cjs` time out, identically on `main`. Cause not yet investigated; offline behaviour should not be treated as verified until it is. CI does not run the browser suites.
- Backups are not running until the repository secrets are added and the branch is merged. No run or restore against the live project yet.
- Password reset has been tested against a mocked server only.
- The five duplicate test organisations remain; organisations are not deleted. The first is backfilled with the owner's email when the migration runs.
- R2 file storage (Stage 11E) not started.
- Demo code is kept: it is off in production and the automated tests use it.

## Follow-up, 27 December: CORTEXA Word (merged separately in #66)

- **Fixed on live:** the Word migration had not been applied, so saving a Word document failed. It is now applied, and create, save and search were proven on the live database in a rolled-back transaction.
- **Fixed:** a failed save said "queued locally" when nothing was queued; a document was marked changed just by opening it; an invented "Retention: 7 years" was shown.
- **Added:** `tests/e2e-word.cjs` (demonstration build) and one database test for the Word save path.
- **Renumbered:** the one-email migration, which shared a version number with the Word migration.
- **Not reviewed:** import and export fidelity, printing, the writing checks and mail merge.
- **Fixed:** the first press of Escape could be ignored by any dialog or side panel.
- **Correction to this report:** the two offline browser suites were not broken on `main` in the way described above. Leftover preview servers from earlier runs were serving a deleted folder, and the two real causes were the Escape fault (one suite) and a test that never closed a record before signing out (the other). Both now pass (14 and 10 checks).
- **Still unresolved:** `e2e-loans` and `e2e-subsector` fail intermittently (loans about half the time). The cause has not been established. CI does not run any browser suite.
