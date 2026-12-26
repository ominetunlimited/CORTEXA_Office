# CORTEXA Office: Build Handover (Stage 11C complete, continue from here)

Prepared Saturday 26 December 2026. **This supersedes `claude/CORTEXA_Handover_Stage8_Onwards.md`** for current state. The Stage 8 note is still useful for the long-range stage descriptions (Connect, Create, AI, Admin Centre, payments), which have not changed. Source of truth is `CORTEXA OFFICE.md` in the Project. Where this note and the master disagree, the master wins.
Read with: `claude/CORTEXA_Not_Built_Register.md` (what is not built) and the stage reports in `docs/` (`stage-11a`, `11b`, `11b2`, `11c`).

Status line: **Stages 1 to 10C, Scan phase 1 and Stages 11A, 11B, 11B-2 and 11C complete. 11A, 11B, 11B-2 are merged. 11C is on branch `stage-11c-documents-branding`; the pull request is for Omini to merge. Production is still in demo mode.**

---

## 1. How to start the new thread
1. Read `CORTEXA OFFICE.md` in parts, then this note, the Not-built register and `docs/stage-11c-report.md`.
2. Use add_repo for `ominetunlimited/CORTEXA_Office`, clone, `npm ci`. Confirm the baseline: `npm run test:db` (expect 1193 passing), `npm run test:platform` (expect 47), `npm run build`.
3. Ask Omini which direction to take (section 7), then build one stage at a time with the stage report format (section 3). Save each report to `docs/` and to the Project as `claude/CORTEXA_StageNN_Report.md`.

Opening prompt to paste:
> I am Omini Nfawa. We are continuing the CORTEXA Office build. Read `CORTEXA OFFICE.md` in the Project, then `claude/CORTEXA_Handover_Stage11C_Onwards.md` and `claude/CORTEXA_Not_Built_Register.md`. Clone the repository, run the database tests and the build to confirm the baseline. Then tell me what you recommend next. One stage at a time, stage report format, British English, no em dashes, no fake functionality, nothing claimed without a test. Tell me exactly what I must do in Supabase, Vercel, Mailgun or Firebase, step by step.

---

## 2. Working rules and environment
**Standing rules.** One stage at a time. No uncontrolled rewrite; preserve working code. No fake functionality or dead buttons. No completion claim without a test. Deviations from the master's order are documented and approved first. British English, no em dashes, plain honest prose. Challenge weak assumptions; never invent facts, statistics or capabilities. Hausa, Yoruba and Igbo are deferred by Omini: do not build them now, but keep them on every "later attention" list.

**Authority.** Migrations, Edge Function deploys and Vercel or Supabase configuration through tools: allowed. **Secrets, billing and deletions: not allowed.** Dashboard-only settings stay with Omini and need exact step-by-step directions. Never ask him to paste a private key, password or service-account file; secrets go only into Supabase secrets he sets himself. Do not set `VITE_DEMO_MODE=false` or the publishable key on Vercel. **Omini merges pull requests himself** (my merge calls were blocked twice; if he asks explicitly "merge PR #N", try once).

| Item | Value |
| --- | --- |
| Repo | `ominetunlimited/CORTEXA_Office` (default branch `main`); 41 migration files in `supabase/migrations/` |
| Stack | React 18, TypeScript, Vite 6, Tailwind v4, supabase-js, state-based routing, PWA; `pdf-lib` and `pdfjs-dist` for documents |
| Vercel | project `cortexa-office`, team `ominet-digital`, production https://cortexa-office-topaz.vercel.app (demo mode). Planned domain `app.cortexa.office` |
| Supabase | project `qbxvukizvfzjhdmfwzpf`, eu-west-1. Edge Functions: `send-invitation`, `dispatch-notifications`, `storage-connector`, `send-issued-document` |
| Mode | `BACKEND_MODE = BACKEND_CONFIGURED && !DEMO_MODE`; production is demo. Demo accounts open at `/?demo=admin`, `?demo=secretary`, `?demo=executive`, `?demo=records` |
| Scratch | clone at `/home/claude/cortexa_office`; PDFs and probes in the scratchpad |

**Tool notes.**
- The sandbox cannot reach Supabase or the live site. Use the Supabase and Vercel MCP tools (load schemas with ToolSearch `select:`). The `apply_migration` query must be pasted as text; edge functions are deployed with `deploy_edge_function` (files named `index.ts`, `_shared/...`, imports written `./_shared/...`, whereas the repository copy uses `../_shared/...`).
- `gh` GraphQL is blocked. Create PRs with `gh api repos/ominetunlimited/CORTEXA_Office/pulls -X POST --input file.json`; poll check-runs for the `verify` job. Push with `git -c push.negotiate=true push`. `gh api` on Actions paths is blocked.
- Playwright: `NODE_PATH=$(npm root -g) node tests/e2e-X.cjs` against `dist` (demo build, `npm run build`). `npm run build` runs `tsc` first, so a type error leaves `dist` stale (this caught me once). Mock-backend build: `VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock VITE_DEMO_MODE=false npx vite build --outDir /tmp/work/dist-backend --emptyOutDir`.
- Foreground commands time out near 110 seconds. Run long suites in the background writing to a log. `docs.test.mts` is slow (render matrices, 3 to 4 minutes) and is part of `npm run test:platform`.
- Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: <session URL>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)` and the session URL.
- Memory writes only under the Project's memory folder. Free Claude plan: no scheduled tasks, browser or computer control.
- Organisations cannot be deleted by me; `audit_log` is append-only; live checks must be in rolled-back transactions or use a clearly named test organisation.
- Re-run Supabase security advisors after every migration. Expected WARNs: authenticated RPC grants (each checks permission inside), one anon grant (`invitation_preview`), RLS-only tables with no client policy, and leaked-password protection (a dashboard switch for Omini).

**Architecture patterns to reuse.**
1. Clients get select-only RLS. Every write is a security-definer RPC with `set search_path = ''`, permission and tenancy checks, an audit row (`private.write_audit(org, action, entity, id, detail)`) and, where records are edited, optimistic concurrency.
2. One visibility rule for documents, `private.can_view_doc`; search, AI, offline cache and Connect must reuse it.
3. Append-only history by trigger. Migrations additive and replayable on PGlite; every stage extends `scripts/test-db.mjs` (helpers `as(uid)`, `q`, `fails`, `mk`, `ok`; `audit_log` is RLS-restricted so `reset role` before asserting on it).
4. Provider-independent adapters for anything external.
5. Do not trust the screen: permissions live in the database. Class-based issuing (`private.can_issue_class`) is the pattern for document kinds.

---

## 3. Stage report format
Implementation summary; architecture changes; database changes (migration names); files created and modified; features implemented; features preserved; integrations touched; security considerations; tests with results; **what is not verified**; outstanding issues; user-only actions; next stage. Never mark incomplete work complete.

---

## 4. What exists now (short)
Server side: tenancy, RBAC, audit, plans and entitlements, six sector templates, organisation switcher, documents with versions and storage, correspondence, tasks, notes, approvals and delegation, matters, meetings, contacts, announcements, assets and loans, finance, decisions, offices, executive reports, workflow pipelines, 12 cloud storage connectors, edit-in-your-own-application, notification delivery (email, web push, Android push, preferences, quiet hours), offline outbox and encrypted offline copies, Blueprint resolver steps 1 and 2, account deactivation, export and deletion, Scan phase 1 with the Scan Bridge, native shell proofs of concept (Windows, Android).

Documents engine (Stages 11A to 11C), all in `src/docs/`:
- 13 finance document kinds and 20 invoice and receipt designs; letter family (5 designs) and certificate family (5 designs, landscape).
- Sector and HR documents: offer letter, payslip, leave form, employment letter (people); certificate, honour certificate, transcript, admission letter (academic); medical certificate, referral letter (clinical, nothing about the patient is stored).
- Six printed-document languages (en, fr, es, pt, de, sw); number in words for en, fr, es, pt. Currency from the registration country.
- Issuing register on the server: atomic numbers `PREFIX/KINDCODE/YEAR/0001`, organisation letterhead, void with reason, SHA-256 of the PDF.
- **Paper rule:** receipts A5, everything else A4, certificates A4 landscape (logical page scaled; see `render.ts`).
- **Branding** in Admin Console, Documents tab: watermark styles, strength, footer line, preferred designs (`org_doc_branding`).
- **Electronic signature stamp** (not a certified signature) with a personal signature image (`user_signatures`); **emailing the PDF** (`send-issued-document`); **canvas preview** for devices without an inline PDF viewer; **print check sheets**.
- Permissions are enforced in the database by document class: finance (`finance.manage/view`), people (`hr.manage/view`), academic (`registry.manage` or `org.manage`), clinical (`documents.sign`).

Not started at all: Connect, Create engines (WordCraft and others), OCR, AI, Platform API, Integration Hub, platform Admin Centre, payments, internationalisation catalogue, iOS. See the Not-built register for the full list.

---

## 5. Tests at the last run
- `npm run test:db`: 1193 passed, 0 failed.
- `npm run test:platform`: 47 passed, 0 failed.
- Browser suites (demo build): `e2e-issue-documents` 18, `e2e-sector-documents` 14, `e2e-stage11c` 12, plus about 20 earlier suites listed in `tests/`.
- Other suites: `test:connectors`, `test:notify`, `test:contrast`, `test:scan`, `test:bridge`; `node scripts/gen-sector-seed.mjs --check`.

## 6. Not verified in the real world (be honest about this)
1. No real email has ever been sent (Mailgun or SMTP secrets not set). That includes invitations, notifications and emailed documents.
2. Firebase push to a real phone and tap-to-open; Android reminder alert on the Infinix test phone.
3. Cloud storage connectors against real provider accounts.
4. Windows shell on a real Windows device; Device Check report.
5. Documents printed on real paper; no accountant, registrar, HR practitioner or clinician has reviewed any wording.
6. The pdf.js preview on a real Android phone.
7. The backend path (production flipped to the real database) has not been rehearsed with a real organisation: the go-live gate (G0) is still open.
8. Every sector template is a researched draft without practitioner review.

## 7. Decisions and recommended next steps
Recommended order (from the Not-built register, section F):
1. Prove what exists on real devices (Android push, Windows device check) because later stages depend on the shells.
2. **Go-live gate G0:** Supabase Auth settings, Mailgun domain and secrets, then a rehearsal with a real test organisation; then Omini sets the two Vercel variables. Decide whether to keep a separate demo deployment (recommended).
3. Search wired to the server, formal registry (dispatch register, acknowledgement, file indexes), retention and disposal; Activity Coverage Matrix (master Part 27 requires it before more sector work).
4. More documents and signature workflows, then OCR (Scan phase 2).
5. Connect, then AI (AI only after search and permissions are enforced).
6. Admin Centre and payments last.

Open decisions for Omini: real plan limits and prices; automatic trial at registration; payment provider; Windows code-signing route; Google Play and Apple Developer accounts; practitioner reviewers; keep a separate demo deployment; dedicated clinical permission and role; whether Secretary keeps `registry.manage`.

## 8. Known defects and debts
- Client `canUser` differs from server permissions in finance and assets (server is authoritative; some buttons show and are refused). The e-signature option on the screen is gated by the client `approve` capability, and the server enforces `documents.sign`.
- Correspondence attachments are not on the server. Search box is not wired to server search.
- Offline snapshot covers only the last organisation used. Offline edits cover tasks and notes only.
- Certificate with three signatories puts the middle signature under the seal.
- Document wording presets are English only; Hausa, Yoruba, Igbo deferred; Arabic, Chinese and Hindi need fonts and shaping.
- The deployed `storage-connector` is a one-folder copy; redeploy from the repository with the Supabase CLI. The deployed `send-issued-document` imports `./_shared/...` and carries a trimmed `notify.ts`; the repository copy has the full file.
- Organisations cannot be deleted; no purge route. No malware scanning of uploads.
- Module on/off changes are not in revision history.
- The create-task dialog may stay open after a successful save in some conditions (to be checked).

## 9. User-only action checklist
Merge the 11C pull request · Mailgun or SMTP secrets (names in the 11C report) · Supabase Auth settings (email template, custom SMTP, minimum password length, leaked-password protection) · `STORAGE_ENCRYPTION_KEY` and OAuth secrets for cloud storage · Vercel variables after rehearsal · print the check sheets and have documents reviewed · Windows Device Check · plan prices and payment provider · Apple, Google Play and Windows signing accounts · practitioner reviewers · native speakers for Hausa, Yoruba and Igbo (later).
