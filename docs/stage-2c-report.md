# Stage 2C: Blueprint resolver, step 2 (subsector overlays)

## Implementation summary
A sector workspace can now be specialised. An administrator chooses a subsector overlay (for example Food and beverage inside Manufacturing), previews exactly what it adds, applies it, and can undo it through the configuration history from Stage 2B.

## Architecture changes
- `subsector_overlays`: versioned, published overlays per sector. A trigger limits them to additive sections (departments, workflows, document and correspondence categories, reports, dashboard, onboarding, optional modules). Terminology, roles, structure and privacy cannot be carried by an overlay.
- Applying merges additively into `org_config` (existing items win), records `config.subsector` {key, version, label}, writes a named configuration revision, and is audited. Modules an overlay names arrive switched off, so plan entitlements always win.
- One specialisation per organisation at this step. Changing it means restoring an earlier revision first.
- Source of truth: `src/config/overlays/overlays.json`; `gen-sector-seed.mjs` generates the seed and `--check` guards drift.

## Database changes
`20261226090000_subsector_overlays.sql`, `20261226090100_subsector_overlay_seed.sql` (both applied live; 10 overlays across 6 sectors). RPCs `list_subsector_overlays`, `preview_subsector_overlay`, `apply_subsector_overlay`, all requiring `org.manage`.

## Files
New: both migrations, `src/config/overlays/overlays.json`, `tests/e2e-subsector.cjs`, this report. Modified: `scripts/gen-sector-seed.mjs`, `scripts/test-db.mjs`, `src/lib/identity.ts`, `src/views/WorkspaceSettings.tsx`, `tests/e2e-config-history.cjs` (stabilised a timing race).

## Overlays authored (version 1)
Manufacturing: Food and beverage, Pharmaceutical and chemical, Building materials and cement, Metals and engineering. Education: University, Secondary school. Healthcare: Teaching or specialist hospital. Government: Local government. NGO: International NGO. Corporate: Financial services. Remaining subsectors in each list have no overlay yet.

## Security
Permission check inside each RPC; anon cannot execute; table is select-only for published rows; overlay cannot touch privacy, roles or terminology; module entitlements untouched.

## Tests
`test:db` 1025 passed (23 new); `e2e-subsector` 9 passed; all other mock suites pass; tsc, seed check clean.

## Outstanding
Content is authored from general sector practice and has not been reviewed by practitioners or regulators; it should be reviewed before being relied on. Department overlays, country packs and secondary blueprints are not built. Not exercised by a signed-in administrator on production.

## Next
Stage 10: native shells, starting with the framework evaluation.
