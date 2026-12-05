# CORTEXA Office: Stage 2 report (5 December 2026)

**Implementation summary.** Manufacturing is the sixth sector. People who belong to more than one organisation can switch between them. The dark theme follows the master palette. Six sector workspaces are proven independent by database tests. The Blueprint resolver is a design note only.

**Architecture changes.** Manufacturing ships as its own additive migration, because the Stage 1C seed migration was already applied. The seed generator still reproduces that file byte for byte. The switcher reuses `loadWorkspace(..., preferredOrg)`. The remembered organisation is a per-device convenience and is never trusted: the server returns only the caller's own active memberships.

**Database changes.** `20261205090000_sector_manufacturing.sql` (7 new planned modules, 1 template row). Applied to the live project. Live state afterwards: 6 published templates, 29 unbuilt modules, 0 organisations.

**Files.** Created: `src/config/sectors/manufacturing.json`, the migration, `docs/blueprint-resolver.md`, `tests/e2e-switcher.cjs`, this report. Modified: `scripts/gen-sector-seed.mjs`, `scripts/test-db.mjs`, `src/lib/sectors.ts`, `src/lib/identity.ts`, `src/lib/store.tsx`, `src/components/shell.tsx`, `src/index.css`.

**Features implemented.** Manufacturing template (18 departments, 7 workflows including QA hold and batch release, Document Control terminology, 12 document categories). Organisation switcher with menu, current marker, Escape to close, return to the last organisation after reload. Dark palette: workspace #252526, cards #303133, panels #383A3D, text #F1F2F5, secondary #B7B8C0, borders #484A4E.

**Preserved.** Digital minuting, approvals, delegation, onboarding design, Quick Access, sign-in, offline shell, the five existing templates (unchanged at version 1), all earlier tests.

**Security.** Switcher scoping is enforced by existing row-level security and `my_modules` permission checks, not by the client. Tests prove no sector workspace can read or change another, and a removed member loses access at once. Security advisors re-run after the migration: no new findings (the known intended WARNs and the `platform_settings` INFO remain).

**Tests.** `npm run test:db`: 225 passing (was 192). `tests/e2e-switcher.cjs` against a mocked backend: 14 passing. `tsc` clean, build clean, seed check clean, CI `verify` passed, production deployment `acc3d499` READY.

**Contrast audit (WCAG AA).** Master dark text, secondary and accent text pass on all three surfaces. Fixed: dark faint text (now #A8AAB4) and the dark primary button (white on #20B9EA was 2.3:1; navy is 7.8:1). Findings not fixed: the master border #484A4E is only 1.5:1 against cards, fine for hairlines but below the 3:1 expected for form-control edges; and light-mode white text on #0B8CD0 is 3.7:1, so buttons must keep the darker #0A72C2 (5.0:1). Light secondary and faint text are now nearly equal, so the hierarchy between them is weak.

**Outstanding.** The Blueprint resolver, revisions, rollback, subsector overlays and multi-sector organisations are not built. Manufacturing production widgets and modules are planned, not built, and the dashboard says so. The dark theme was visually checked on the dashboard only, not every screen. The switcher menu is mouse and Escape tested; arrow-key navigation is not implemented. Production is still in demo mode. Template content has had no practitioner review.

**Next stage.** Stage 3: server-backed documents, storage, versions, registry numbers and search, which unlocks backend mode in production.
