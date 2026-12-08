# CORTEXA Office: Stage 6A report (contacts, announcements and assets on the server)

Stage 6 is split in three so each part can be verified honestly: 6A contacts, announcements and assets (this report), 6B finance, 6C the executive desk.

## Implementation summary
The address book, organisation announcements and the asset register now live in the database. Each change is a permission-checked database function that writes an audit row; clients cannot write the tables.

## Architecture changes
- Select-only row-level security; security definer functions with an empty search_path; optimistic concurrency (row_version) on contacts and assets.
- Client: new `src/lib/ops-service.ts`; the store loads the three lists with the other server data and switches the five actions to the server in backend mode. Demo mode is unchanged.

## Database changes
Migration `20261208100000_contacts_announcements_assets.sql` (applied live as `contacts_announcements_assets`): tables `contacts`, `announcements`, `assets`; functions `create_contact`, `update_contact`, `publish_announcement`, `register_asset`, `set_asset_status`; helper `can_manage_assets`.

Rules: every member reads the address book; adding needs documents.create; changing a contact needs its creator, the registry or an administrator. Announcements are published by administrators or the executive desk; department-targeted ones are seen by that department, the publisher, administrators and the executive desk, and notify only that audience. The asset register (it holds cost) is read by finance.view, finance.manage, org.manage and the person holding the asset, and managed by finance.manage or org.manage. Register codes come from the server counter; a disposed asset cannot be changed.

## Files
Created: the migration, `src/lib/ops-service.ts`, `tests/e2e-ops.cjs`, this report.
Modified: `scripts/test-db.mjs`, `src/lib/store.tsx`, `src/lib/types.ts`, `tests/e2e-switcher.cjs` (removed a timing race in one assertion).

## Features preserved
Everything from Stages 1 to 5B; all earlier suites pass.

## Security considerations
Tenant isolation, role limits, direct-write refusal, stale-version refusal and audit rows are tested. Live advisors show only the intended authenticated function grants (five more functions).

## Tests
- Database: 584 passing (41 new). Mocked-backend browser test for this stage: 9 passing. Earlier suites all pass (tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, meetings 12, external edit 15 and 9). Build and seed check pass; demo-mode smoke passes.
- Live: migration applied; contact, announcement, asset flow, assignee visibility, staff refusal, cross-organisation isolation and audit rows verified in a rolled-back transaction; nothing left behind.

## Outstanding
- The screens still decide button visibility from the older role list, so an Executive or Department Head may see asset buttons that the server will refuse with a plain message. To be aligned to server permissions when the Admin Centre permissions screen is built.
- No editing or retracting an announcement, no contact deletion, no asset depreciation or movement history beyond the audit log.
- Still session-only in backend mode: finance (transactions, budgets, vendors, invoices), the executive desk, emails.
- Production remains in demo mode; Supabase Auth, Mailgun and Vercel steps are still pending.

## Next stage
6B finance, then 6C the executive desk.
