# CORTEXA Office: Stage 5A Report (editing in your own application, and the approval freeze)

## 1. Implementation summary
- **Edit in your own application.** From a stored document a user can lock it, save a local copy on their own device, edit it in Word, WPS Office, WordCraft, a PDF editor or any other program, and bring the finished file back as a new version. Earlier versions are preserved. All working files stay on the user's device, as required for now.
- **Approval freeze.** A document that is waiting for approval can no longer gain a new version (including by restoring an old one). The approver decides on exactly what was sent. To revise, the requester withdraws the request, edits, and sends it again. This closes the outstanding item from the Stage 4 report.

## 2. Architecture changes
- The round trip is built on capabilities a browser really has, and is honest about the limits:
  - On desktop Chromium browsers the File System Access API lets the user choose where the copy is saved. CORTEXA keeps a handle to that exact file and can read it back when the user says they have finished.
  - On every other browser (and phones) the copy downloads normally and the user picks the edited file again when finished. The screen says this plainly.
  - A web page cannot start Word or watch a file by itself. The user opens the file; the planned desktop shell can later open it automatically and detect saves.
- The server enforces everything that matters: edit lock, optimistic concurrency, permissions, storage limits, file type and checksum. The lock is renewed every 10 minutes while the window is open and expires after 30 minutes otherwise. If someone else changes the document first, the check-in is refused and the user's edited file is still safe on their device.
- A checksum comparison stops an unchanged file from creating a pointless version.
- The approval freeze is a database trigger on `document_versions`, so it holds for every route into a new version, present and future.

## 3. Database changes
- `20261207090000_no_revision_while_in_approval.sql`: trigger `document_versions_block_in_approval` and private function `block_version_during_approval`. Additive, applied live.

## 4. Files
- Created: `src/lib/external-edit.ts`, `src/components/ExternalEdit.tsx`, `tests/e2e-external-edit.cjs`, `tests/e2e-external-edit-fallback.cjs`, the migration.
- Modified: `src/lib/store.tsx`, `src/lib/docs-service.ts`, `src/views/Documents.tsx`, `scripts/test-db.mjs`.

## 5. Features preserved
Digital minuting, approvals and delegation, documents and versions, tasks, correspondence, switcher, demo mode.

## 6. Integrations touched
None external. Supabase storage and database only.

## 7. Security considerations
- A second person cannot edit while the file is out (server lock), and a stale check-in is refused rather than overwriting.
- The freeze cannot be bypassed by restoring an old version.
- No new grants. The security advisors show only the known, intended warnings.
- Live check in a rolled-back transaction: revision refused while in approval, allowed after withdrawal, no residue.

## 8. Tests
- Database: 489 passing (7 new for the freeze).
- Browser, mocked backend: external edit with a remembered file 15, fallback without file handles 9, plus documents 14, tasks 11, switcher 14, correspondence 9, approvals 12, all passing. Demo smoke passes. TypeScript and build clean.
- Not tested: a real run in Word or WPS on a real device. The browser tests use a stand-in for the file handle. This should be tried by hand in Chrome or Edge once production is on the backend.

## 9. Outstanding issues
1. No automatic launch of the editor and no save detection until the desktop shell exists (Tauri evaluation is in the native stage).
2. Storage choice is not built. When it is, the Admin Centre must let an organisation decide between CORTEXA storage and the user's chosen cloud, and which files stay local only. Today every working copy lives on the user's device and every stored version lives in CORTEXA storage.
3. Co-editing in the browser is not part of this design. One person holds the lock at a time.
4. The Circulated status is still unused.
5. Production stays in demo mode until meetings, matters, calendar and finance are server-backed.

## 10. Next stage
Stage 5B: meetings, matters and calendar on the server, the last big block before production can leave demo mode.
