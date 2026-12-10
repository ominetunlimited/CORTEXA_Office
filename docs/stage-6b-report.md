# CORTEXA Stage 6B Report: Finance on the server

## Implementation summary
Transactions, budget lines, vendors and invoices now live in the database with approval controls enforced there, not in the browser. Auditors read only. Staff see nothing.

## Architecture changes
- Finance tables are select-only for clients (RLS: active member with finance.view or finance.manage). Every change goes through security definer RPCs.
- Permission helpers: `private.can_view_finance`, `can_manage_finance` (finance.manage), `can_approve_payments` (currently documents.approve, wrapped so it can become a dedicated `finance.approve`).
- Four-eyes rules in SQL: nobody decides a transaction or invoice they recorded or registered; nobody marks paid what they approved. Approval is refused (53400) if it would exceed the budget line. Rejection needs a reason. Optimistic concurrency by `row_version`.

## Database changes
`20261210090000_finance_server.sql` (applied live as `finance_server`): tables `budget_lines`, `vendors`, `finance_txns`, `invoices`; RPCs `record_finance_txn`, `set_finance_status`, `create_budget_line`, `create_vendor`, `update_vendor`, `register_invoice`, `set_invoice_status`; helper `notify_permission_holders`. References: `EXP/`, `INC/`, `INV/` prefixes on the registry numbering.

## Files
New: migration, `src/lib/fin-service.ts`, `tests/e2e-finance.cjs`, this report. Modified: `scripts/test-db.mjs`, `src/lib/types.ts`, `src/lib/store.tsx` (backend branches, demo path now enforces four-eyes), `src/views/Finance.tsx` (reject-with-reason, buttons hidden when the rule would refuse).

## Preserved
All earlier modules and the demo experience. Petty cash view, reports and the receipts screens are untouched.

## Security
Finance roles cannot approve; executive and owner approve but cannot pay (no finance.manage) and cannot approve their own records. Cross-organisation reads return nothing. Notifications go to approvers on recording and to the recorder on decision. Nine audit actions recorded in the live check.

## Tests
- DB (PGlite): 667 passed (39 new).
- New mock e2e finance: 18 passed. Regression e2e: tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, meetings 12, ops 9, external-edit 15, fallback 9, loans 15, all passing.
- Demo smoke: 5 passed. Sector seed check passes.
- Live rolled-back check: finance cannot approve, staff 0 rows, auditor 1 row and cannot record, executive cannot pay, budget block 53400, invoice approved then paid by different officers, 9 audit rows, status Paid, nothing left behind.
- Security advisors: only the accepted authenticated RPC grant warnings and earlier known items.

## Outstanding
- No budget line editing or re-allocation yet.
- Petty cash, receipts and document links are not server-backed.
- Approval uses documents.approve until a dedicated finance.approve exists.
- Client `canUser` capabilities still differ from server permissions; the server is authoritative.
- Production remains in demo mode.

## Next stage
6C: executive desk (offices, executives, delegations, decisions, reports) on the server.
