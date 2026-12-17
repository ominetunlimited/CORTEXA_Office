# Stage 2B: Blueprint resolver, step 1 (configuration history, preview, rollback)

## Implementation summary
Every change to an organisation's configuration is now kept as an append-only revision. An administrator can preview what restoring an earlier revision would change, then restore it as a new revision. `org_config` is unchanged and remains the effective configuration.

## Architecture changes
- `org_config_revisions` (append-only, update blocked by trigger, no direct table access).
- Trigger on `org_config` records a revision for any insert or change of config or template version, whoever caused it (edits, template upgrades, sector choice, rollback).
- Rollback restores the earlier config and template version, but keeps today's privacy section, so a rollback cannot weaken safeguards.

## Database changes
`20261225090000_org_config_revisions.sql` (applied live; 4 baseline revisions created for existing organisations). RPCs: `config_revisions`, `config_revision_diff`, `rollback_org_config`, all requiring `org.manage`; anon cannot execute.

## Files
New: migration, `tests/e2e-config-history.cjs`, this report. Modified: `scripts/test-db.mjs`, `src/lib/identity.ts`, `src/views/WorkspaceSettings.tsx`.

## Features preserved
Additive template upgrade, terminology editing, privacy and module rules, all earlier stages.

## Tests
`test:db` 1002 passed (21 new); `e2e-config-history` 12 passed; all other mock suites pass; tsc and build clean; seed check clean.

## Outstanding
Subsector overlays, country packs, secondary blueprints and department overrides (see `docs/blueprint-resolver.md`). Open questions there still need Omini's answers. Module on/off changes are not part of the revision history (they live in `org_modules`). Not exercised live through the UI by a signed-in administrator.

## Next
Subsector overlays authored from the existing `subsectors` lists, or Stage 10 native shells.
