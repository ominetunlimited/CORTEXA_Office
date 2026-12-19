# Stage 10B report: account deactivation, data backup and deletion

## Implementation summary
A person can now, from Account, "Your data & account": download a backup of their own data, deactivate their account (reversible), or schedule its permanent deletion after a 30 day grace period (cancellable). Each choice is explained on the same page and on the screen a deactivated or pending person sees when they sign in. This also satisfies the store rule that apps allowing account creation must offer in-app deletion (Apple guideline 5.1.1(v)), which matters for the native shells in 10D and 10E.

## Design rules
- Institutional records belong to the organisation. Deletion erases the sign-in identity and personal content, and turns the profile into an anonymous "Former staff member" tombstone, so minutes, approvals, documents and audit history stay intact.
- Everything is decided in the database. The browser only calls it.
- Deletion and deactivation need a sign-in made in the last 10 minutes, read from the signed token (`amr` claim), so a stolen idle session cannot delete an account. The browser confirms the password on a separate, non-persistent client and runs the call with that fresh sign-in, leaving the person's real session alone.
- The only owner, or only holder of organisation management, cannot leave until someone else holds the role (the database already requires one active owner; this found a real conflict during live checks, see below).

## Database changes
- `20261227090000_account_lifecycle.sql`: `profiles` loses its foreign key to the sign-in table and gains `account_status`, `deactivated_at`, `deletion_requested_at`, `deletion_due_at`, `deleted_at`. Five columns that pointed straight at `auth.users` without cascade (`organisations.created_by`, `invitations.invited_by`, `access_grants.issued_by`, `entitlement_grants.granted_by`, `org_config.updated_by`) now point at `profiles`. New tables `account_events` and `account_membership_holds` (RLS on, no policies, reachable only through functions). New setting `account.deletion_grace_days` (30). New functions `my_account_status`, `export_my_data`, `deactivate_my_account`, `reactivate_my_account`, `request_account_deletion`, `cancel_account_deletion`, private helpers, `purge_one_account`, `purge_due_accounts`, a daily pg_cron job `purge-due-accounts` at 02:43, and a replaced `set_member_status` that refuses to reactivate someone who deactivated themselves.
- `20261227090100_account_blockers_owner.sql`: sole owner counts as a blocker; the nightly job skips one failing account instead of stopping.
Both applied to the live project.

## Files
Created: `src/lib/account.ts`, `src/components/AccountLifecycle.tsx`, `src/views/AccountHold.tsx`, `tests/e2e-account-lifecycle.cjs`, the two migrations, this report.
Modified: `src/lib/store.tsx` (new `account_hold` sign-in state, checked after device registration; a failed or unknown answer never blocks sign-in), `src/App.tsx` (hold screen, toasts also on public pages so "you are signed out" messages are visible), `src/views/Account.tsx` (new tab), `scripts/test-db.mjs`.

## What the user gets
- Backup: a dated JSON file with profile, memberships, own notes, tasks, minutes and comments, owned document titles, notifications and account history. Not the organisation's records in bulk, and not encrypted (the help says so).
- Deactivate: signed out everywhere, memberships paused (only the ones that were active), seat stays reserved, nothing erased, reactivate by signing in.
- Delete: access stops at once, 30 days to cancel, then erased by the scheduled job: sign-in identity, email, name, phone, photo, preferences, private notes, notifications, devices. Kept: documents, official minutes, comments, approvals, audit history, shared notes. Open assigned tasks become unassigned, delegations end. The same email can register again.
- Administrators see "deactivated", "deletion requested" (with the date) and "deleted" in the organisation audit log, with no reason and no personal content.

## Tests
- `npm run test:db`: 1078 passed, 0 failed (about 53 new checks: status, export contents and isolation, recent sign-in enforcement including stale and token-refresh claims, deactivate and reactivate, administrator cannot reactivate someone who deactivated, grace period, cancel, due and not-yet-due purge, tombstone, kept records, email reuse, sole owner and sole administrator guards, erasing someone who sent invitations, no direct table access, anonymous refused).
- `tests/e2e-account-lifecycle.cjs` (mock backend): 22 passed. Related suites rerun: startup 22, devices 10, lock 19, switcher 22, subsector 9, config-history 12, all passing. `tsc` clean, production build passes.
- Live, in a transaction that was rolled back (no residue confirmed): sole owner refused; with a second owner present, deactivate, reactivate, request deletion (30 days), forced due purge, sign-in identity gone, tombstone written, organisation and `created_by` kept, four audit rows written, token-refresh-only claim refused. This is the first time deleting a real `auth.users` row with the new foreign keys was exercised, and it works.
- Security advisors re-run: only the expected findings (new tables RLS with no policy by design; the six new functions are authenticated-callable and check `auth.uid()` inside).

## Problems found and fixed
- The live check exposed that the database refuses to suspend the last active owner, which my first blocker rule (organisation management only) missed. The PGlite tests had not covered an owner. Fixed and tested.
- A toast shown at sign-out was invisible on public pages. Fixed.

## Not verified, and why
- The `amr` claim in a real Supabase token after a real password sign-in on the second client. The database logic is tested with realistic claims and the documentation describes the shape, but a real end-to-end run needs a live account. After merge, Omini should do one test with a throwaway account (steps below). If it fails the user sees "confirm your password" and nothing is lost.
- Nothing was run against a real browser session on production; the mock backend stands in.
- Email notice to administrators on deletion: not built, they see it in the audit log only.
- Deactivated people keep a reserved seat until deleted.
- Native shells and iOS: not touched in this stage.

## Next
10A platform adapter and proof-of-concept shells (needs Omini's Windows and Android devices), then 10C native push.
