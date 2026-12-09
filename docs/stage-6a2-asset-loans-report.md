# CORTEXA Stage 6A addendum: Asset loans and custody

Prepared 9 December 2026.

## Implementation summary
Staff can now record taking office equipment, tools or materials out of the office. Any member can request (item, serial number, quantity, purpose, destination, hand-off date, return date, condition out). An administrator, secretary or registry officer approves or declines (with a reason), hands the item over, records the return with its condition and quantity, edits details, cancels, or marks the item lost. Overdue loans are flagged on screen and reminded daily.

## Architecture changes
Loans are a separate record from the asset register, so consumables and unregistered tools can be lent as well as registered assets. A registered asset links to its loan: hand-over marks it Assigned to the borrower, a full return makes it Available again (or Under Repair if flagged) and updates its condition. The register cannot be changed by hand while an approved or open loan exists. Approval authority follows server permissions org.manage or registry.manage (Owner, Admin, Secretary, Registry). A borrower who is not an administrator cannot approve their own request.

## Database changes
Migration `20261209090000_asset_loans.sql` (applied to the live project): table `asset_loans` (select-only RLS, readable by borrower, requester, approvers, finance and audit); RPCs `list_loanable_assets`, `request_asset_loan`, `decide_asset_loan`, `hand_over_asset_loan`, `return_asset_loan`, `mark_asset_loan_lost`, `edit_asset_loan`, `cancel_asset_loan`; redefined `set_asset_status`; `private.remind_overdue_loans` with pg_cron job `remind-overdue-loans` daily at 07:05 UTC. Optimistic concurrency, audit rows for every action, notifications to approvers and borrower.

## Files
Created: `src/views/Loans.tsx`, `supabase/migrations/20261209090000_asset_loans.sql`, `tests/e2e-loans.cjs`. Modified: `src/lib/types.ts`, `ops-service.ts`, `store.tsx`, `seed.ts`, `src/views/Operations.tsx`, `scripts/test-db.mjs`.

## Features preserved
All earlier behaviour. The asset register is unchanged apart from the new "Loans and custody" tab; non-finance staff open on the Loans tab.

## Security
Server-enforced permissions and state rules; staff see only their own loans and a cost-free list of loanable assets; other organisations see nothing; clients cannot write the table. Advisors show only the intended authenticated RPC grants, no new table findings.

## Tests
- Database: 628 passing (36 new loan tests: request, duplicates, approvals, self-approval, hand-over, partial return, condition, repair, overdue reminders once a day, lost, cancel, isolation, audit).
- Browser (mocked server): 15 passing for loans; all nine earlier suites still pass (11, 14, 14, 9, 12, 12, 9, 15, 9).
- Demo mode smoke: 7 passing (non-approver request, secretary approve, hand over, overdue flag, return with condition, register shows assigned).
- Live database, rolled back: org, staff request, staff refused approval, owner approve, hand over (asset Assigned), return (asset Available, loan Returned), 4 audit rows, no residue. pg_cron job confirmed.

## Outstanding
- Branch `stage-6a2-asset-loans` is committed locally but NOT pushed: GitHub returned 403 (Claude GitHub App access for the organisation lapsed). No pull request or merge yet, so the screens are not on production; the database migration is already live and harmless.
- Demo-mode approver capability is role-based on the client; the server is the authority in backend mode.
- No photo evidence, signatures or printable hand-over slip yet (fits later with PdfCraft and e-signature).
- Borrower cannot edit own request (by design); they can cancel it.

## Next stage
6B finance on the server (transactions, budgets, vendors, invoices, payment approval so nobody approves their own).
