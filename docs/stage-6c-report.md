# CORTEXA Stage 6C Report: Executive decisions on the server

## Implementation summary
After inspecting the code, Stage 6C was scoped to what was genuinely missing. Delegation of authority already runs on the server (Phase 5 approval delegations plus access grants), and the older demo-only "executive delegations", "offices" and "executive reports" have no screens anywhere. Building tables for them would have been fake functionality. What was missing and valuable is the decisions register: what was decided, who is accountable, by when, and what came of it. That is now server-backed and shown on the Executive Desk.

## Architecture changes
- `exec_decisions` is select-only for clients. Visible to approvers (documents.approve), administrators (org.manage), auditors (audit.view), the person who recorded it and the responsible officer. Other staff and other organisations see nothing.
- Only an approver can record a decision. The responsible officer starts and completes it (an outcome note is required). Only the decision maker or an administrator can cancel (a reason is required). Closed decisions cannot change. Stale edits are refused by row version.
- The responsible officer is notified on assignment; the decision maker is notified on completion or cancellation. Every change is audited.
- Overdue is derived from the deadline, not stored.

## Database changes
`20261211090000_exec_decisions.sql` (applied live as `exec_decisions`): table `exec_decisions`, helper `private.can_see_decisions`, RPCs `record_exec_decision`, `set_exec_decision_status`. References are `DEC/DEPT/YEAR/0001`.

## Files
New: migration, `src/lib/dec-service.ts`, `src/components/DecisionRegister.tsx`, `tests/e2e-decisions.cjs`, this report. Modified: `scripts/test-db.mjs`, `src/lib/types.ts`, `src/lib/store.tsx`, `src/views/Desk.tsx`.

## Preserved
Executive Desk approvals, correspondence, delegated tasks, agenda and overdue panels; approval delegations; demo mode (the register works there too, with the same rules).

## Security
Server-side permission checks on every call, select-only RLS, no client write grants, audited. No AI or integration touched.

## Tests
- DB (PGlite): 688 passed (21 new).
- New mocked-backend e2e: 13 passed. Regression e2e: tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, meetings 12, ops 9, external-edit 15, fallback 9, loans 15, finance 18, all passing.
- Demo smoke: 4 passed. Sector seed check passes.
- Live rolled-back check: staff and auditor cannot record, staff see 0, auditor 1, officer 1, completion needs a note, 3 audit rows, status Completed, nothing left behind.
- Security advisors: only the accepted authenticated RPC grant warnings and earlier known items.

## Outstanding
- Decisions cannot yet be linked to a matter or task from the screen (the database accepts both; no picker yet).
- No dedicated executive reports or offices screens exist, so none were built. If wanted, they need design first.
- The legacy demo "executive delegation" tab still shows demo data only in demo mode; backend mode uses approval delegations.
- Deadline reminders for decisions are not scheduled yet (Stage 8 notifications).
- Production remains in demo mode.

## Next stage
Go-live preparation or Stage 7, your choice. Before production can use the real backend: Supabase Auth settings, Mailgun, and the Vercel variables listed in the handover section 7.
