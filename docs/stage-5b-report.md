# CORTEXA Office: Stage 5B report (meetings and matters on the server)

## Implementation summary
Matters (case files that gather correspondence, documents, meetings and tasks) and meetings now live in the database. Every change is a permission-checked database function that writes an audit row. The calendar needed no table of its own, because it is built from meetings, tasks and correspondence deadlines, so it follows automatically.

## Architecture changes
- Clients cannot write the new tables. Each action is a security definer function (search_path empty) with permission, clearance and tenancy checks inside, and row-level security decides what can be read.
- Matter history is append-only (database trigger). Optimistic concurrency (row_version) on matters and meetings.
- Meeting times are stored as the wall-clock date and times the organiser entered (organisation timezone), exactly as shown.
- Client: new `src/lib/matters-service.ts`; the store loads matters and meetings with the other server data and switches every matter and meeting action to the server in backend mode. Demo mode behaves as before.

## Database changes
Migration `20261207150000_matters_meetings.sql` (applied live as `matters_meetings`): tables `matters`, `matter_events`, `meetings`, `meeting_participants`; column `documents.matter_id`; helpers `can_view_matter`, `can_view_meeting`, `matter_event`, `check_participants`; functions `create_matter`, `update_matter`, `add_matter_note`, `link_to_matter`, `create_meeting`, `update_meeting`, `respond_meeting`, `complete_meeting`.

Visibility: a matter is seen by its owner, or by members with documents.view whose clearance covers its level and who are in its department, hold the registry, the executive desk or audit view (Public and Internal matters are open to colleagues). A meeting is seen by its organiser, its participants and audit viewers.

## Files
Created: `supabase/migrations/20261207150000_matters_meetings.sql`, `src/lib/matters-service.ts`, `tests/e2e-meetings.cjs`, this report.
Modified: `scripts/test-db.mjs`, `src/lib/store.tsx`, `src/lib/types.ts`, `src/lib/docs-service.ts`, `src/views/Matters.tsx`, `src/views/CalendarView.tsx`, `src/components/quick.tsx`.

## Features implemented
Open a matter with a server file number; close, reopen, archive, change owner; add notes; link a document, letter, meeting or task (caller must see both, matter must be active); schedule a meeting with participants, agenda and external organisations; notify participants of invitations, moves and cancellations; respond to an invitation; complete a meeting and file its minutes as a draft Minutes document under the matter.

## Features preserved
Digital minuting, approvals and delegation, external editing, correspondence, tasks and notes, switcher, sector engine. All earlier suites pass unchanged.

## Integrations touched
None external. Notifications use the existing server notification table (Meetings category).

## Security considerations
Tenant isolation and clearance tested; auditors can read but not link; participants cannot edit; non-organisers cannot complete; another organisation sees nothing. Live advisors: no new findings beyond the intended authenticated function grants.

## Tests
- Database: 543 passing (54 new).
- New browser test against a mocked backend: 12 passing. Earlier suites: tasks 11, documents 14, switcher 14, correspondence 9, approvals 12, external edit 15 and 9, all passing. Build and sector seed check pass.
- Live: migration applied; full flow (matter, meeting, note, completion, isolation, audit rows) verified in a rolled-back transaction, nothing left behind.
- A real bug was caught by the demo check and fixed: a stale closure stopped matter notes appearing in demo mode.

## Outstanding
- Individual participant RSVPs (only the office-level response to an invitation is recorded).
- Recurring meetings, room booking, meeting reminders by email or push (Stage 8).
- Still session-only in backend mode: contacts, announcements, finance, assets, executive desk, emails. Correspondence attachments are not on the server.
- Production remains in demo mode. User-only Supabase Auth, Mailgun and Vercel steps in the handover are still pending.

## Next stage
Move the remaining session-only data (contacts, announcements, executive desk, finance, assets) onto the server, then production go-live preparation. Awaiting your choice.
