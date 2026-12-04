# Visual workflow architecture

Status: inventory reconciled against main `de56245` on 1 December 2026. The
integration baseline recorded in earlier revisions, fork main `8539fe8`
(31 October 2026), is historical: `main` is 1,080 commits ahead of it and the
workflow feature did not exist at that baseline at all. `main` now ships two
engines — the legacy visual builder (v1) and Workflow Studio (v2), which is the
default library and editor. R1 source is largely present; R1 acceptance
evidence and the three R1 acceptance templates remain incomplete.

This document is the engineering contract, not the WF-001 inventory deliverable
or the WF-003 workflow specification. The verified inventory is recorded in
[Verified inventory at the reviewed revision](#verified-inventory-at-the-reviewed-revision-1-december-2026);
the per-workflow R1 specification is in [r1-workflows.md](r1-workflows.md).

## Verified inventory at the reviewed revision (1 December 2026)

Reviewed checkout: `de56245c55b0c0c2b49572f1afa3b1675885a357`
("Warpdrive 1.9.3 account and workspace improvements", committed
2026-11-28T23:17:59Z), equal to `origin/main` when reviewed. The checkout needs
`core.longpaths` on Windows; deeply nested workflow paths exceed the classic
260-character limit. Every link below is pinned to that revision.

### 1. Checkout and review basis

- Application version `1.9.3`, package manager `bun@1.4.5`:
  [package.json#L2-L6](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/package.json#L2-L6).
- The documented baseline `8539fe8` (31 October 2026) is 1,080 commits behind;
  `git ls-tree 8539fe8 src/features` contains no `workflows` directory, so the
  whole feature is net-new since that baseline. The tracker's `a0490c1`
  reference in [status.md](status.md) is an ancestor of `8539fe8` and is 1,073
  commits behind.
- The distance matters for review: 166 commits touch
  `src/features/workflows`, `docs/workflows`, `src/features/deals`,
  `src/features/leads` and `src/features/blocks`, and
  `git diff --stat 8539fe8..HEAD -- src/features/workflows` is 611 files /
  +114,325 / −0.

### 2. Services

| Process | Responsibility | Evidence |
| --- | --- | --- |
| Next web (`app`) | Rendering, server actions, tRPC through the Core client, and a pg-boss producer boot with no handlers (development additionally registers import workers) | [instrumentation.node.ts#L6-L33](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/instrumentation.node.ts#L6-L33), [docker-compose.yml#L101-L104](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L101-L104) |
| Core HTTP (`core-api`) | Bun service host for backend settings; Web receives its own subset | [docker-compose.yml#L126-L129](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L126-L129) |
| Worker | All pg-boss consumers and cron schedules | [worker.ts#L31-L45](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/server/worker.ts#L31-L45), [docker-compose.yml#L188-L193](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L188-L193) |
| WebSocket (`ws`) | `LISTEN` relay for realtime UI on port 8080 | [docker-compose.yml#L162-L167](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L162-L167) |
| PostgreSQL 16 | State **and** the workflow capture triggers | [docker-compose.yml#L39-L41](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L39-L41), [0108_workflow_blocks.sql#L179-L235](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/drizzle/0108_workflow_blocks.sql#L179-L235) |
| MinIO | Private object storage with presigned uploads | [docker-compose.yml#L55-L58](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L55-L58) |
| Migrate | One-shot `bun dist/migrate.mjs` | [docker-compose.yml#L93-L95](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docker-compose.yml#L93-L95) |

Worker registration order and the v2 queues (`workflow-v2-reconcile` minute cron,
`workflow-v2` run queue, newsletter operations monitor):
[worker.ts#L31-L45](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/server/worker.ts#L31-L45),
[v2/worker.ts#L15-L65](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/worker.ts#L15-L65).
Outbound HTTP, mail (SMTP/IMAP/Gmail), Slack/Google/Stripe integrations, the MCP
endpoint and the AI provider configured in `workflow_v2_runtime_settings` are
additional service boundaries; see
[.env.example#L72-L112](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/.env.example#L72-L112).

### 3. Action boundaries

Canonical CRM services own the mutations and their guarantees:

- `moveDeal` validates permission, runs a compare-and-swap `UPDATE`, writes the
  change log and publishes the board event in one transaction:
  [dealMove.ts#L17-L122](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/deals/dealMove.ts#L17-L122).
- Workflow actions do not write CRM tables directly; `nativeWrites` delegates to
  the canonical create/update/delete services and forwards `expectedUpdatedAt`
  for CAS: [nativeWrites.ts#L107-L207](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeWrites.ts#L107-L207).
- The v2 action union has 23 block kinds
  ([contracts.ts#L5-L29](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/blocks/contracts.ts#L5-L29))
  and all of them have a reachable executor: native
  ([nativeActions.ts#L22-L45](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeActions.ts#L22-L45)),
  local
  ([localActions.ts#L15-L34](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/localActions.ts#L15-L34)),
  external
  ([externalActions.ts#L23-L35](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/externalActions.ts#L23-L35)),
  and pure/wait
  ([flow.ts#L159-L192](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/flow.ts#L159-L192)).
- The distinction that remains is the **quality of the gate**, not executor
  availability: database actions are permission-checked per record, while
  `HTTP_REQUEST`, `AI_AGENT`, `CLASSIFY`, `CODE` and `LOGIC_FUNCTION` are gated
  by operator/runtime configuration and the run authority.

Writability is narrower than the block list: `ownerId` and `stageId` are not
workflow-writable fields, so a workflow can observe a stage move or a lead
creation but cannot perform the assignment/stage change itself
([nativeBuiltinFields.ts#L13-L48](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeBuiltinFields.ts#L13-L48),
[nativeWrites.ts#L80-L83](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeWrites.ts#L80-L83)).
This is a product gap recorded by the R1 specification, not an executor gap.

### 4. Permission model

- Flags are global, ownership-scoped (`_own`/`_any`) or team-scoped (`_team`);
  `workflow.view/create/edit/publish/run/cancel` are global workflow flags and
  `workflow.publish` is high risk for permission-set administration:
  [permissionFlags.ts#L2-L58](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/constants/permissionFlags.ts#L2-L58),
  [permissionFlags.ts#L88-L101](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/constants/permissionFlags.ts#L88-L101).
- `can()` denies inactive users, bypasses flags for admins, requires a visible
  record, applies the activity-assignee exception, then resolves
  `_any`/`_own`/`_team`:
  [can.ts#L35-L65](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/permissions/can.ts#L35-L65).
- The workflow capability layer has exactly six capabilities and requires
  ownership for every non-admin decision:
  [access.ts#L3-L14](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/access.ts#L3-L14).
- Automatic runs execute as the re-hydrated workflow owner and re-check
  `workflow.run` at admission and at every resumed step; deactivation, archive,
  ownership transfer or flag removal stops the run:
  [scheduling.ts#L58-L61](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/scheduling.ts#L58-L61),
  [webhook.ts#L132-L133](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/webhook.ts#L132-L133),
  [runner.ts#L290-L302](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/runner.ts#L290-L302).
- Native mutations map onto CRM flags (deal/lead share the `deal.*` family,
  person/organization onto `contact.*`, lead delete also requires `bulk.edit`):
  [nativePermissions.ts#L18-L41](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativePermissions.ts#L18-L41).
- Pinned source values are re-verified against current visibility and byte
  equality before every effect; loss produces
  `E_WORKFLOW_V2_SOURCE_REVOKED` instead of a write:
  [sourceAuthority.ts#L122-L174](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/sourceAuthority.ts#L122-L174),
  [runner.ts#L286-L288](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/runner.ts#L286-L288).

There is still **no connection-management capability**: integrations are
admin-only and mail/calendar credentials are per user.

### 5. Event gaps

The durable CRM → workflow path is implemented in `main` for five entities —
`deals`, `leads`, `persons`, `organizations`, `activities`:

- One PL/pgSQL function attached as an `AFTER INSERT OR UPDATE OR DELETE` trigger
  computes `changed_fields`, stamps `origin_run_id` and inserts into
  `workflow_v2_record_events`:
  [0108_workflow_blocks.sql#L179-L235](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/drizzle/0108_workflow_blocks.sql#L179-L235).
- The outbox uses claim/lease/attempts with `FOR UPDATE SKIP LOCKED`, fences the
  completing worker, and fails terminally after five attempts:
  [recordOutbox.ts#L13-L108](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/recordOutbox.ts#L13-L108).
- Admission locks the workflow, pins the published version, requires
  `occurredAt >= version.createdAt`, applies the trigger `updatedFields` filter
  and dedupes on `(workflowId, eventKey)`:
  [events.ts#L99-L169](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L99-L169).
- NOTIFY remains UI-only and is not the durable source:
  [notify.ts#L1-L16](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/server/notify.ts#L1-L16).

Remaining event gaps, stated exactly:

1. **Demand-driven capture.** The trigger inserts only when an active published
   workflow or an open event wait matches at write time
   ([0108_workflow_blocks.sql#L200-L215](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/drizzle/0108_workflow_blocks.sql#L200-L215)).
   There is no historical CRM change journal and no backfill.
2. **Payload is discarded after delivery.** `before`/`after` are nulled on
   success and terminal failure, leaving only `changed_fields`.
3. **No retention or purge policy** for events, runs, executions, effects or
   waits.
4. **No actor column on events.** The acting user is only recoverable from the
   separate `change_logs` table.
5. **Only five entities have triggers**; pipelines, notes, custom-field
   definitions, user/permission changes and connections cannot start a workflow.
6. **No exactly-once promise for external effects**; ambiguous outcomes become
   `unknown`. Email reuses the mail outbox idempotency boundary; other providers
   do not.
7. **Event waits without `timeoutSeconds` never expire**, and form/chat waits
   have no expiry at all.

### 6. Existing theme and UI

- Self-hosted Inter and Vazirmatn variable fonts wired in the root layout and
  exposed as `--font-inter` / `--font-vazirmatn`, with a per-locale interface
  font switch:
  [layout.tsx#L23-L35](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/app/layout.tsx#L23-L35),
  [globals.css#L129-L136](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/app/globals.css#L129-L136).
- Tailwind v4 with semantic tokens bridged through `@theme inline`, shadcn
  "new-york slate" base tokens and an indigo identity accent:
  [globals.css#L30-L93](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/app/globals.css#L30-L93).
- Radix primitives behind the sanctioned wrappers in `src/components/ui/`
  ([dialog.tsx#L15](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/components/ui/dialog.tsx#L15)).
- Locales `en` (LTR, Gregorian), `fa` (RTL, Persian calendar) and `de` (LTR,
  Gregorian), with `next-intl` and a catalog audit in `lint`:
  [registry.ts#L1-L16](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/i18n/registry.ts#L1-L16).
- The graph package is **`@xyflow/react` 13.0.2**, not React Flow 12:
  [package.json#L77](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/package.json#L77).
  The Twenty-style workflow token block and the `--xy-*` canvas overrides are
  shared by both editors:
  [workflowTheme.css#L1-L45](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/ui/workflowTheme.css#L1-L45),
  [workflowCanvas.css#L1-L17](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/ui/workflowCanvas.css#L1-L17).

### 7. Changes since the documented baseline

Themes, with representative commits: workflow foundation and v1 authoring
(`3d44f593`, `8503d91d`, `ecf254c0`), lifecycle/runs (`a5156d06`, `8d303d43`,
`79e13094`), durable timing (`bf386af1`, `2c1ccc9a`), grouped conditions and
typed mapping (`d896d909`, `f92859c4`), Workflow Studio v2 and Raptor
(`9131924a`, `1a1d30d1`, `4ef45184`, `c30f05d8`), record triggers/webhook/
schedule/iterator/forms (`6688b8c7`, `b466298d`, `86f63948`, `1ca5e1c5`,
`7da43256`, `2984efc2`), leads inbox (`a4c45340`, `cd77b528`), the Core/Web split
(`7f9b9a92`, `81cc291d`, `50be98d8`), the Fumadocs documentation move
(`1d77cba6`) and the dependency refresh that moved the graph package to 13.0.2
(`71646a4a`, `ccb85bef`). Section impact: services (§2), action layer (§3),
authority (§4), event path (§5) and the editor shell/theme (§6) were all
replaced or extended; no section of the pre-baseline document survived
unaffected.

### 8. What this inventory does not establish

No hosted environment, database execution, browser/RTL/keyboard rendering,
deployment topology or provider call was observed for this revision. Test and CI
claims are reported separately and are not implied by this source inventory.

## Definitions

`src/features/workflows/schemas.ts` defines a language-neutral graph format. A published definition has a single entry trigger, at most 100 nodes and 200 edges, stable node IDs, registered action types/versions, and explicit output ports. Custom display names preserve Persian and German content. Optional `nameMode` distinguishes
automatic localized titles from custom names. Known generated titles in older drafts display
in the current locale without rewriting custom content. Optional bounded `layout` coordinates
persist node positions; these remain independent of language and RTL panel placement.

`registry.ts` declares configuration schemas and typed inputs/outputs for the first action vocabulary. A registry entry describes a contract; it is not evidence that an executable handler or provider integration exists. Current entries cover manual/record triggers, record reads, activity creation, conditions, delays, and notifications.

`definition.ts`, `graph.ts`, and `references.ts` reject malformed structures, unknown action versions, invalid ports, cycles, unreachable nodes, duplicate IDs, incomplete branches, unavailable predecessor references, unknown output paths, unsafe property traversal, and incompatible bindings. Exact monetary values have a distinct decimal type and cannot be implicitly used as numeric delays. R1 uses a tree-shaped graph with exclusive conditions, without arbitrary cycles or implicit joins. Parallel composition and iterators require later explicit semantics.

## Drafts and publication

Drafts accept structurally valid incomplete configuration so users can save work while editing. Publication performs full graph/configuration/reference validation. Draft updates compare the expected revision in the database; a stale save returns a conflict rather than replacing a newer draft.

Publication locks the workflow row, validates the expected revision, and creates an immutable version with its name, definition, publisher, and timestamp. A repeated publication of the same active content returns that version. Editing the draft does not change the published snapshot.

Migration `0086_visual_workflows.sql` creates the v1 tables and adds two database guards beyond the generated table schema: a composite foreign key that keeps a published pointer on a version of the same workflow, and a trigger that rejects updates/deletes of published versions. `0108_workflow_blocks.sql` creates the v2 tables and the CRM capture triggers, with an equivalent immutability trigger on published v2 versions and logic functions. Later migration work must retain these guards. Archive definitions rather than rewriting their history.

## Authorization

`access.ts` centralizes the six workflow capabilities: view, create, edit, publish, run, and cancel. Inactive users are denied, administrators retain the application's explicit bypass, and regular users require both ownership and the appropriate flag. Publication is classified as high risk for permission-set administration. English, Farsi, and German permission labels are included.

The manual executor rehydrates its initiating user before each step and uses current CRM visibility and activity-creation permissions. Server actions require a live application context and CSRF validation; tRPC reads check workflow ownership and view permissions. Run-history responses exclude recorded CRM values, whose visibility may change after a run.

## Initial manual execution

Scope note: this section describes the **v1** engine's manual slice and its
contract. The default surface in `main` is Workflow Studio (v2), whose action
layer is broader — record create/update/delete/upsert/find/pick across deal,
lead, person, organization and activity, email draft/send, in-app notification,
calendar events, HTTP, forms, iterators, delays, event waits, schedules and
webhooks. Where the two engines differ, the v2 source and the
[R1 workflow specification](r1-workflows.md) are authoritative for v2.

The enabled v1 path is manual start, visible deal read, exclusive text/boolean conditions, and
undated task creation. `condition.ts` supports exists, strict equals/notEquals, and string
contains; numeric comparisons remain blocked in v1. The executor follows exactly one `true` or
`false` edge according to the persisted result. Missing references fail the run instead of
silently selecting a false branch. Binding resolution accepts only own completed-output keys. Tasks are assigned to the initiating user and linked to the chosen deal. Unsupported actions and activity fields are rejected at publication and execution. Registry contracts for later capabilities do not enable those actions.

Admissions use a caller-generated request key, pin an immutable published version, and persist the cursor before enqueueing. Reusing a key with different inputs is rejected. A pg-boss worker resumes the persisted cursor; startup and minutely reconciliation recover missed enqueues. Competing workers lock the run row. CRM database effects, step completion, and cursor advancement commit in the same transaction, so failure rolls back the effect as well as progress.

Published-version run simulation invokes the same canonical CRM service inside a rolled-back savepoint. It persists ordinary run/step evidence while retaining no task mutations and requires publication. This strategy is restricted to the current database-only task action; future external effects require separate simulation adapters.

The separate [transient draft simulation](draft-simulation.md) captures unsaved editor changes and a selected visible deal under current edit/run authority. It needs no publication or activation, rolls back its enclosing writable transaction and returns a finite transient step receipt without creating an ordinary run or history entry.

Cancellation records who cancelled and when, and prevents subsequent steps. It does not undo already committed tasks. Pausing prevents new admission; existing runs continue unless explicitly cancelled. Permission revocation and user deactivation are checked again at every resumed step.

The initial library and editor use the existing application shell, theme tokens, Radix adapters, locale formatting, and local fonts. The graph package is `@xyflow/react` 13.0.2 (React Flow 13) — still MIT licensed; re-check the license file in the installed package before any upgrade, because the version moved after this document was first written. Nodes can be inserted unconnected, dragged, connected, reconnected, and removed without
implicit rewiring. `graphEditor.ts` checks ports, occupied inputs/outputs, trigger targets,
and cycles before changing the graph. `nodeLayout.ts` arranges trees and disconnected roots.
React Flow measurements are retained separately from persisted layout so selection and
language changes do not repeatedly invalidate node initialization. Substantial canvas-width
changes refit the graph; ordinary rerenders and language changes retain the camera. A shared Radix dialog
provides focused editing, Escape dismissal, and focus restoration. Per-node/edge selects
provide an alternative to drawing connections. Configuration maps only compatible ancestor
outputs. English, Farsi, and German catalogs use the existing translation checker; editor
feedback stores translation keys so live language changes update existing messages.

## Further execution work

The v2 engine now persists admissions, executions, attempts, effects, waits and
cancellation in PostgreSQL and dispatches through pg-boss under Bun. CRM row
writes are captured by database triggers into a transactional outbox on five
entities (§5 above); the runtime drains that outbox, dedupes per workflow and
resumes due waits from a minute reconciliation job. PostgreSQL NOTIFY remains
the real-time UI channel and is not the durable event source.

Database effects commit with step progress in one transaction. External effects
are prepared as intents outside the run transaction and then claimed, executed
and recorded as applied, failed or unknown; email reuses the mail outbox's
idempotency boundary. General exactly-once external delivery is still not
promised, and an ambiguous provider outcome stays `unknown` rather than being
retried blindly.

What remains genuinely open is narrower than the pre-v2 document said: event
retention and purge, post-delivery payload inspection (the outbox nulls
`before`/`after`), a complete actor identity on events, exactly-once guarantees
for non-email providers, expiry for event waits without a timeout and for
form/chat waits, replay/backfill tooling, and operational limits. The UI is a
working Studio, not the complete R1 release: the three acceptance templates,
the remaining connection/authority work and the R1 acceptance evidence are
tracked as separate tasks.

Durable literal waits use the existing persisted cursor for whole elapsed minutes or
an explicitly tagged fixed ISO date/time with Z/UTC offset and exact millisecond
precision. The bounded fixed-instant increment preserves one stored deadline after
initial scheduling. Civil-calendar conversion, rescheduling, actual restart/natural-wait
journeys and broader acceptance remain open; see the
[fixed-instant contract and qualification limits](../development/workflow-fixed-instant-delay.md).

Primary library references: [React Flow custom nodes](https://reactflow.dev/learn/customization/custom-nodes), [React Flow accessibility](https://reactflow.dev/learn/advanced-use/accessibility), and [pg-boss workers](https://github.com/timgit/pg-boss/blob/master/docs/api/workers.md).

## Testing

The standard unit/integration test lanes discover feature tests automatically. PostgreSQL tests use real migrations and database connections. Docker remains the default integration harness.

An optional isolated local lane is provided when Docker is unavailable:

```sh
WORKFLOW_TEST_DATABASE_URL=postgres://workflow_test@127.0.0.1:55434/postgres \
  bun --bun vitest run --config vitest.workflows.config.ts
```

Supply an already running disposable local PostgreSQL instance with a `workflow_test` role that can create databases. The lane rejects other hosts/roles, creates a uniquely named migrated template, and uses isolated cloned databases. Do not point it at an application database or a shared production cluster. Stop/remove the disposable cluster after the test campaign; ordinary CI continues to use disposable Docker containers.

## Builder edit history and run inspection

`useGraphHistory` stores at most 50 prior graph snapshots and clears redo when a new edit
follows undo. Save adopts normalized server content without adding an undo operation.
The server revision and saved comparison remain independent of local history. Node drag
frames use local canvas positions; only the final position becomes a graph edit. This is
session-local undo, not persisted version restoration. Text inputs retain native undo.

`drawConnection` validates the graph after removing only the edge being replaced. A fresh
drag from an occupied output moves that output; an explicit endpoint reconnection removes
only its selected edge. Failed gestures leave the original graph intact. Connected node
creation validates insertion and the new edge together. Existing-input ownership, cycle,
port, and trigger constraints remain domain rules shared by pointer and form controls.

`workflows.run` reuses workflow ownership/capability checks, restricts the run and pinned
version to the same workflow, and returns historical configuration plus safe step metadata.
Stored trigger values, outputs, and per-step CRM payloads are excluded. The read-only graph
marks completed nodes and edges on that immutable version. It does not infer compensation,
expose raw record values, or provide retries.
