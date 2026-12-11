# CORTEXA Stage 6D Report: Decision links and reminders, offices, executive reports

## Implementation summary
Three follow-ups from Stage 6C, done together and server-backed.
1. **Decision links.** The Record decision form now offers a related matter and a related task. The decision card shows both as links.
2. **Decision reminders.** A daily job (07:20 UTC) reminds the responsible officer two days before the deadline, on the day, and once when overdue. The decision maker is also told when it becomes overdue. Each stage is sent once. Closed decisions are never reminded.
3. **Offices and executive reports.** Neither had a screen, so both were designed and built properly rather than left as seed data.
   - **Offices** (Admin Console, Offices tab): a hierarchy of executive and administrative units with a head and a team (Head, Chief of Staff, Executive Secretary, Special Assistant, Personal Assistant, Member). Structure only: membership grants no access.
   - **Executive reports** (Reports, Executive reports tab): compiled from the organisation's real records for a chosen period (correspondence, documents, tasks, approvals, meetings, decisions, equipment on loan, and finance counts only when the compiler may see finance). The author adds commentary, a different authorised officer approves, and the approved report is frozen with a snapshot. The database itself refuses to alter an approved report.

## Architecture changes
- Offices are readable by every active member and administered by org.manage. Reports are readable by those with reports.view, approval, administration or audit rights; compiled by approvers, administrators and executive-desk holders (auditors read only); approved by documents.approve holders who did not prepare the report.
- A trigger freezes title, sections, counts, period and snapshot once a report is approved or archived.
- No amounts leave the finance desk: the finance section is counts only.

## Database changes
`20261212090000_decision_reminders_offices_exec_reports.sql` (applied live): column `exec_decisions.remind_stage`; `private.remind_decisions` and pg_cron job `remind-decisions`; tables `offices`, `office_members`, `exec_reports`; RPCs `create_office`, `update_office`, `set_office_member`, `remove_office_member`, `compile_exec_report`, `update_exec_report`, `approve_exec_report`, `archive_exec_report`; helper `private.can_read_reports`.

## Files
New: migration, `src/lib/exec-service.ts`, `src/views/OfficesAdmin.tsx`, `src/views/ExecReports.tsx`, `tests/e2e-exec.cjs`, this report. Modified: `scripts/test-db.mjs`, `src/lib/dec-service.ts`, `src/lib/store.tsx`, `src/lib/types.ts`, `src/components/DecisionRegister.tsx`, `src/views/Admin.tsx`, `src/views/Reports.tsx`, `tests/e2e-decisions.cjs`.

## Preserved
Existing analytics reports, the decisions register, approval delegations, all earlier modules and demo mode (offices and reports work there with the same rules, compiled from demo data).

## Security
Server-side permission checks, select-only RLS, no client write grants, optimistic concurrency, four-eyes on report approval, audit on every change.

## Tests
- DB (PGlite): 721 passed (33 new).
- New mocked-backend e2e: 15 passed. Updated decisions e2e: 13 passed. Regression e2e: tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, meetings 12, ops 9, external-edit 15, fallback 9, loans 15, finance 18, all passing.
- Demo smoke: 5 passed. Sector seed check passes.
- Live rolled-back check: staff cannot create offices but can read the team list, auditor cannot compile, author cannot approve own report, approved report frozen, 1 reminder sent, 5 audit rows, cron job present, nothing left behind.
- Security advisors: only the accepted authenticated RPC grant warnings and earlier known items.

## Outstanding
- Reminders reach people through in-app notifications only; email and push come in the notification stage.
- Reports compile counts only. Charts, PDF export and narrative AI drafting are future work; the Download button gives a plain text copy.
- Offices do not yet drive document routing or desk access; that is deliberate until the workflow engine exists.
- Production remains in demo mode.

## Next stage
Go-live preparation (Supabase Auth settings, Mailgun, Vercel variables, full rehearsal) or Stage 7 (Scan and OCR), your choice.
