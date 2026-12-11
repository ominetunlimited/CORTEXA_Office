# Stage 7A report: the workflow engine (routing pipelines)

## Implementation summary
Organisations can now design a routing pipeline once (for example "Outgoing letter": Registry check, Executive sign-off, Notify the sender) and run it on any document. Each step names who acts: anyone holding a role, anyone in an office (so offices now drive routing), or one named officer. Steps can carry a deadline in days. Every action is recorded and the database enforces the rules.

Step kinds: Review and Action (complete or return), Sign-off (complete, reject or return; the person who started the pipeline can never sign off), Notify (informs people, then passes on automatically).

## Architecture changes
- Definitions are separate from instances. Starting a pipeline copies the steps into tasks, so editing a design never changes work in flight.
- Visibility is decided server-side: the starter, administrators and auditors, and anyone assigned to (or who acted on) a step.
- Document access: `private.can_view_doc` gains one clause. People a pipeline names for a live step can open the document, but security clearance still applies. Proven in tests: before the step is theirs the reviewer cannot see a Confidential document, afterwards they can; unrelated staff still cannot.
- A pipeline sign-off is a routing decision. It does NOT set a document to Approved; formal approval remains with the approvals engine.

## Database changes
Migrations `20261213090000_workflow_engine.sql` (applied live as `workflow_engine` and `workflow_engine_revoke_anon`): tables `workflow_definitions`, `workflow_def_steps`, `workflow_instances`, `workflow_tasks`, `workflow_events`; RPCs `save_workflow_definition`, `set_workflow_status`, `start_workflow`, `act_workflow_task`, `cancel_workflow`, `my_workflow_tasks`; daily reminder job `remind-workflow-tasks` (07:35 UTC, each overdue step nudged once). Reference kind `workflow`.

## Files
Created: `src/lib/wf-service.ts`, `src/views/Workflows.tsx`, `tests/e2e-workflows.cjs`, the migration. Modified: `src/lib/types.ts`, `src/lib/views.ts`, `src/App.tsx`, `src/components/shell.tsx` (Pipelines in the sidebar), `scripts/test-db.mjs`.

## Features implemented
Waiting-for-me inbox, running and history view with step states, full event history, designer (ordered steps, who acts, deadline), activate, pause, retire, start on a document with optional deadline, cancel, return with reason, reject with reason, optimistic concurrency, notifications and overdue reminders.

## Preserved
Digital minuting, approvals and delegation, finance, decisions, offices, reports and every earlier test.

## Integrations touched
None external. Offices (6D) now drive routing; notifications (existing).

## Security considerations
No client writes; permission checks inside every RPC; anon execute revoked (advisors back to baseline: only the intended `invitation_preview` anon warning); designing needs `org.manage`; starting needs ownership or `documents.route`; starter cannot sign off; a pipeline cannot start if any step has nobody able to act; cross-tenant access refused.

## Tests
- Database: 781 passing (60 new for pipelines).
- Mock e2e: workflows 16/16; regressions approvals 12, documents 14, switcher 14, exec 15, decisions 13, finance 18.
- Demo mode shows an honest notice; no page errors.
- Live rolled-back run on the real project: organisation, three invitations, design, activate, start, registry completes, staff see nothing, executive signs off, pipeline Completed, 5 events, no residue. Security advisors checked after the migration.

## Outstanding
- Pipelines are backend-only; demo mode shows a notice rather than simulating server rules.
- No automatic delegation for role steps (approvals delegation is separate), no reassignment of a stuck step, no parallel branches, no conditions, no visual designer (list editor only), no templates generated from the sector workflows yet. Reports remain plain-text downloads.
- Pipelines are not yet linked to matters or minutes.

## Next stage
7B: cloud storage connectors.
