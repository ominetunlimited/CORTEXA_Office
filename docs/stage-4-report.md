# CORTEXA Office: Stage 4 Report (4A, 4B, 4C)

Stage 4 moves the everyday work of an office onto the server: tasks, notes and notifications (4A), the correspondence register (4B), and approvals with delegation and deadlines (4C). Production remains in demo mode on purpose (see Outstanding issues).

## 1. Implementation summary
- **4A** Tasks with comments, private and shared notes with reminders, and a notification centre, all server-backed and permission-checked.
- **4B** Incoming and outgoing correspondence register with server-issued reference numbers, assignment, routing, response tracking, comments and archive.
- **4C** Approval chains built from roles, decisions recorded only by the database, time-limited delegation of approval authority, deadlines with overdue reminders, and a "waiting for me" view driven by the server.

## 2. Architecture changes
- Same pattern throughout: clients have read-only table grants; every change is a security definer function that checks permission and tenancy, writes the audit trail, and is protected by optimistic concurrency (`row_version`).
- Approval authority is decided in one place, `private.step_authority`: your own role (which must hold `documents.approve`), or a live delegation from an active delegator who still holds that role. There is no administrator override and no sub-delegation.
- The document statuses Approved and In Review are set only by the approval functions. The Circulated status is reserved and is not yet set by anything.
- New read-only RPC `my_approval_roles` lets the interface show what is waiting for you without copying the authority rules into the client. The decision is always re-checked on the server.

## 3. Database changes
- `20261206090000_tasks_notes_notifications.sql` (4A)
- `20261206150000_correspondence_register.sql` (4B)
- `20261206210000_approvals_delegation_deadlines.sql` (4C): `approval_requests`, `approval_steps`, `approval_delegations`; functions `request_approval`, `decide_approval`, `cancel_approval`, `create_approval_delegation`, `revoke_approval_delegation`, `my_approval_roles`; hourly pg_cron job `notify-overdue-approvals` (minute 41). All three applied to the live project.

## 4. Files
- Created: `src/lib/tasks-service.ts`, `src/lib/corr-service.ts`, `src/lib/approvals-service.ts`, `src/components/ApprovalDelegation.tsx`, `tests/e2e-tasks.cjs`, `tests/e2e-correspondence.cjs`, `tests/e2e-approvals.cjs`.
- Modified: `src/lib/store.tsx`, `src/lib/types.ts`, `src/views/Approvals.tsx`, `Documents.tsx`, `Notes.tsx`, `Admin.tsx`, `src/components/shell.tsx`, `quick.tsx`, `scripts/test-db.mjs`.

## 5. Features implemented (4C detail)
- Send a Draft for approval (default chain: executive, else owner, else admin; custom chains of up to five distinct roles are supported by the function). Withdraw a pending request.
- Approve, reject or request changes. Rejection and change requests must give a reason. Nobody decides their own request, including through a delegation.
- Delegate approval authority for 1 to 90 days from the Approvals screen or Admin. The delegate's decisions are marked as made on behalf of the delegator. Revocation takes effect at once.
- Optional deadline per request. An hourly job reminds the approvers and the requester once when it passes.
- Memos created in backend mode become a server document and an approval request in one step.

## 6. Features preserved
Digital minuting, the demo-mode experience (approval flow checked with a smoke test), documents and versions, switcher, sector engine, all earlier DB tests.

## 7. Integrations touched
Supabase database and pg_cron only. No email or push yet, so reminders are in-app.

## 8. Security considerations
- Self-approval, administrator override and sub-delegation are refused in the database, with tests.
- A NULL-comparison hole in 4B (items with no assignee) was found by a test and fixed with `coalesce`.
- Security advisors re-run after the 4C migration: only the known, intended warnings (authenticated RPCs that check permission inside, the public invitation preview, and RLS-only tables with no client policy).
- Live checks ran in a rolled-back transaction: self-approval refused, reason required, executive approval moves the document to Approved, delegation created and revoked, four audit rows, no residue (0 organisations, 0 requests, 0 users afterwards).

## 9. Tests
- Database (PGlite): 482 passing, 0 failing (4A 53, 4B 46, 4C about 90 including delegation, expiry, revocation, overdue reminders, isolation between organisations).
- Mock-backend browser tests: tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, all passing.
- Demo-mode smoke tests: tasks, notes, correspondence, approvals pass with no page errors.
- TypeScript and production build clean; sector seed check passes.

## 10. Outstanding issues
1. A document In Review can still receive a new version. The approved version number is recorded on the request, but editing is not yet blocked. Recommended next fix.
2. Production stays in demo mode: meetings, matters, calendar and finance are still session-only in backend mode. Do not set `VITE_DEMO_MODE=false` yet.
3. No attachments on correspondence, no executive-office inbox, no email-to-correspondence.
4. The Documents screen still filters the first 500 loaded records on the client.
5. Reminders are in-app only. Email and push belong to the notifications stage.
6. No retention scheduler or malware scanning.
7. Decision for Omini: Secretary currently holds `registry.manage` (4B). Keep it?
8. User-only actions from the handover (Supabase Auth settings, Mailgun, Vercel variables) are still pending.

## 11. Next stage
Meetings, matters and calendar on the server, which is what remains before production can leave demo mode. Then the document-in-review lock and Circulated status.
