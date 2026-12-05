# Institutional Blueprint resolver: architecture note (Stage 2)

Status: design note. Only the additive parts listed under "Built now" exist in the repository.

## The problem

Today an organisation receives one copy of one sector template (`org_config`, with `sector_key` and `template_version`). Additive upgrades are supported. The master directive asks for more: layers, organisations that span sectors, previews and rollback. The risk is to replace `org_config` with something new. We should not.

## Principle

`org_config` stays as the organisation's **resolved, effective configuration**. Everything the client and the database read today keeps working. The new machinery only decides **how that row is produced and changed**.

## Layers (lowest priority first)

1. Global defaults (platform)
2. Country pack (currency, time zone, public holidays, regulatory vocabulary)
3. Sector template (the six published templates)
4. Subsector overlay (for example Manufacturing, Food and beverage)
5. Organisation overrides (what an administrator has changed)
6. Department overrides
7. User preferences (display only, never permissions)

A resolver merges layers in order. Merge rules per section: objects deep-merge, lists merge by `key` (an override can add, hide or reorder, never silently delete), scalars replace. **Privacy and permission sections are never overridable by layers above the sector**, which is what `update_org_config` already enforces.

## Multi-sector organisations

An organisation has one **primary** sector and zero or more **secondary** blueprints (a university with a teaching hospital). Secondary blueprints contribute departments, workflows, document categories and modules, namespaced by blueprint so keys cannot collide. Terminology comes from the primary only, to avoid a workspace that speaks two languages at once.

## Preview and rollback

Before applying a change (template upgrade, adding a secondary blueprint) the resolver computes a **diff against the current effective configuration**, returned as data and shown to the administrator. Applying writes a **config revision** (a new table, append-only: `org_config_revisions(org_id, revision, config, reason, actor, created_at)`), then updates `org_config`. Rollback re-applies a stored revision as a new revision. Nothing is deleted, and every step is audited.

## Where it lives

A private SQL function `private.resolve_config(org_id)` for the authoritative result, called by the existing RPCs. The JSON files in `src/config/sectors/` remain the single source of truth for templates. The client keeps reading `org_config`; it never merges layers itself.

## Built now (Stage 2)

- Sixth sector template, Manufacturing, added through a new additive migration.
- The existing additive `apply_template_upgrade` is unchanged.
- Nothing else in this note is implemented.

## Not built yet, in suggested order

1. `org_config_revisions` plus preview diff for template upgrades (small, valuable immediately).
2. Subsector overlays authored from the existing `subsectors` lists.
3. Country packs.
4. Secondary blueprints and department overrides.

## Open questions for Omini

- Should a secondary blueprint be allowed to switch on modules the plan does not include? Recommendation: no, entitlements always win.
- Who may add a secondary blueprint: organisation owner only, or any administrator? Recommendation: owner, audited.
