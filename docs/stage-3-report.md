# CORTEXA Office: Stage 3 report (server-backed documents)

Date: 6 December 2026. Stage 3 delivered in two parts: 3A (database and storage service, PR #25) and 3B (client wiring, PR #26). Both merged and deployed (production deployment `dpl_DFjniCYmbzjozmwPY4trXrWL58Dn`, commit `c04ca726`, READY).

## 1. Implementation summary
Documents are no longer session-only in backend mode. A document, its immutable versions, its minutes, comments, shares and edit lock now live in the database. Files live in a private storage bucket. Registry numbers are issued by the server. Search is permission-aware. The client displays what the server returns and never decides who may see a record.

Production is still in demo mode. That is deliberate (see section 10).

## 2. Architecture changes
- One visibility rule, `private.can_view_doc`, used by row-level security on every document table, by the storage policies and by search. Anything built later (AI retrieval, offline cache, notifications) must reuse it.
- Clients cannot write document tables at all. Every change is an RPC that checks permission, clearance and tenancy, then writes an audit row.
- Upload is a two-step act: the server mints a path and a pending version; the client uploads; the server confirms size, SHA-256 and storage limit before the version becomes real.
- Role clearance (0 to 3) added to roles; system roles receive it by trigger.

## 3. Database changes
Migration `20261205120000_documents_storage_registry.sql` (applied live): `roles.clearance`; tables `registry_counters`, `documents`, `document_versions`, `document_shares`, `document_minutes`, `document_comments`; 16 RPCs (`create_document`, `confirm_document_version`, `add_document_version`, `restore_document_version`, `update_document_meta`, `lock_document`, `unlock_document`, `share_document`, `revoke_document_share`, `minute_document`, `comment_document`, `archive_document`, `set_legal_hold`, `delete_document`, `document_download_path`, `search_documents`); private bucket `org-documents` with read and insert policies only.

## 4. Files
Created: the migration, `src/lib/docs-service.ts`, `tests/e2e-documents.cjs`, this report. Modified: `scripts/test-db.mjs`, `supabase/tests/prelude.sql` (storage stand-in), `src/lib/store.tsx`, `src/components/quick.tsx`, `src/views/Documents.tsx`, `src/views/MinutingPanel.tsx`.

## 5. Features implemented
Registry numbers `PREFIX/DEPT/YEAR/0001`, atomic and per department. Versions 1.0, 1.1, 2.0 with optimistic concurrency, restore as a new version, 30 minute edit locks. Minuting, forwarding, response, return and close, append-only. Comments (append-only), person and department shares with clearance checks, archive, legal hold, removal that keeps history, audited downloads with 60 second signed links, server search.

## 6. Preserved
Demo mode behaves as before (browser smoke test: 27 documents, a local minute recorded, compress still offered, no errors). Digital minuting UI, approvals, delegation, sector engine, switcher, onboarding design.

## 7. Integrations
Supabase Storage (new bucket and policies). No third-party service added.

## 8. Security
Server-side only: permission, clearance, department, route-to, share and executive-desk rules. Stored versions, minutes and comments cannot be changed even by the database owner. Storage objects cannot be renamed or deleted by clients. Executables are refused; 50 MB cap; file names with path characters refused; storage limit enforced from the plan. Security advisors re-run after the migration: no new anonymous exposure. New WARNs are the intended authenticated RPC grants; `registry_counters` has RLS and no policy on purpose (service only).

## 9. Tests
- Database: 308 passing (83 new): numbering, clearance, isolation, concurrency conflicts, immutability, locks, minutes, shares, search visibility, storage policies, size and checksum confirmation, storage limit, audit rows.
- Mocked-backend end to end: 14 passing (server data shown, lock, minute, audited download, real upload order register, upload, confirm with correct SHA-256). Organisation switcher e2e: 14 still passing.
- Live: rolled-back transaction on the real project created an organisation and a document, found it by search, and proved version tampering is blocked.
- Not tested: a real browser upload to real storage (needs Auth and the Vercel flip); true parallel numbering (PGlite is single connection; the counter uses an atomic upsert).

## 10. Outstanding issues (honest list)
1. Backend mode is still not usable end to end: correspondence, tasks, notes, meetings, matters and approvals remain session-only there. Do not flip production until those are server-backed.
2. Approved and Circulated statuses are reserved for the Stage 4 workflow engine; the RPCs cannot set them.
3. Minute attachments are hidden in backend mode until the server supports them.
4. The Documents screen filters the first 500 loaded records in the browser. `search_documents` is built and tested but not yet wired to the box.
5. Compression of stored files is not offered in backend mode.
6. Clearance values for finance, HR and auditor are provisional. The owner holds the executive desk and so can read Confidential documents.
7. Organisations cannot be deleted (the audit log is append-only); no purge or retention scheduler yet.
8. Mime sniffing relies on declared type; no malware scanning yet.
9. A document whose upload fails is registered without its file and says so; there is no retry screen yet.

## 11. Next stage
Stage 4: workflow engine (approval statuses, routing rules, deadlines) and server-backed correspondence, tasks and notes, which is what actually unlocks production backend mode. Needs your confirmation of scope.
