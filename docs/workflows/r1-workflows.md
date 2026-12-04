# R1 acceptance workflows: specification and vocabulary

Status: product specification for the three R1 acceptance workflows. Source
contracts verified against `main` at
`de56245c55b0c0c2b49572f1afa3b1675885a357` (1 December 2026). This document
specifies behaviour; it does not implement the templates and does not claim
acceptance, release, deployment or provider qualification. Template
implementation and its synthetic fixtures are WF-029; natural-language review
of new interface strings is WF-039.

Links below are pinned to the verified revision.

## 1. Purpose and scope

R1 ships exactly three acceptance workflows (the requirement is recorded in
[implementation-plan.md#L37](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L37)):

1. **Deal stage follow-up** — react to a committed deal stage change.
2. **Lead assignment** — give a newly created lead an explicit, authorized owner.
3. **Overdue activity escalation** — wait for a dated activity's due instant,
   then re-read it and notify a responsible person if it is still overdue.

Each workflow must eventually demonstrate four runs: a successful run, a
permission-denied run, a failed action, and an interruption/recovery example
(same line). Email testing uses a disposable mailbox or a simulated provider;
publishing does not authorize real customer mail.

Explicit non-goals for R1 (details per workflow in §6–§8):

- No recurring sweeps or business-calendar scheduling — R2
  ([implementation-plan.md#L39](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L39),
  [L43](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L43)).
- No approval chains or bounded iterators as part of these templates — R3
  ([L47](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L47)).
- No round-robin, load-balanced or territory-based **owner** assignment (§7).
- No workflow may move a deal's stage or change a lead's owner through the
  native record actions in this revision (§5.2, §7.3).

## 2. Shared execution contract

### 2.1 Trigger kinds

The trigger union is `record.created`, `record.updated`, `record.deleted`,
`record.created_or_updated`, `manual`, `schedule`, `webhook` and three
newsletter identity events
([contracts.ts#L43-L52](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/blocks/contracts.ts#L43-L52)).
The three R1 workflows use **record triggers only**; `schedule` and `webhook`
are separate product tasks and are out of scope here.

A record trigger is configured with `objectName` (deal, lead, person,
organization or activity) and an optional `updatedFields` array of at most 40
field keys
([readiness.ts#L26-L55](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/readiness.ts#L26-L55)).
The editor exposes exactly those two controls
([StudioTrigger.tsx#L171-L212](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/ui/StudioTrigger.tsx#L171-L212)).

`updatedFields` is a **watched-field set, not a value predicate**: a run is
admitted when at least one watched field is present in the event's
`changedFields`
([events.ts#L170-L180](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L170-L180)).
"Stage moved from A to B" or "due date was pushed later" must therefore be a
condition on `$trigger.previousRecord` versus `$trigger.record`, not a trigger
setting.

There is no dedicated stage-change, assignment-change or overdue trigger kind.
Lateness is computed; it is never signalled by the database.

### 2.2 Trigger payload and changed fields

The payload exposes `recordId`, `record`, `previousRecord`, `eventName` and
`changedFields`
([nativeEvents.ts#L93-L107](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeEvents.ts#L93-L107)).
`changedFields` is computed by the capture trigger from the full row diff, with
column names mapped to field keys
([eventTriggerSql.ts#L41-L48](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/eventTriggerSql.ts#L41-L48)).

Watched fields are enforced twice: at admission for a new run, and again when an
open `WAIT_FOR_EVENT` is resumed
([events.ts#L200-L218](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L200-L218)).
Source-level evidence exists in the integration fixture
([core.integration.test.ts#L661-L695](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/core.integration.test.ts#L661-L695)),
which shows a name-only edit admitting nothing and an owner edit admitting one
run. That fixture was **not executed during this specification pass** (no Bun
runtime on the review host).

### 2.3 Conditions

`FILTER` and `IF_ELSE` evaluate `eq, ne, gt, gte, lt, lte, contains,
starts_with, in, is_empty, is_not_empty` against typed values
([schemas.ts#L79-L103](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/blocks/schemas.ts#L79-L103),
[flow.ts#L116-L135](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/flow.ts#L116-L135)).
Reference fields (deal, lead, person, organization, user) only allow `eq`/`in`;
`stageId` and `pipelineId` belong to that gated set for operator purposes but are
read as strings, so the string operators apply
([nativeFields.ts#L43-L68](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeFields.ts#L43-L68)).

### 2.4 Run authority

Every automatic admission re-hydrates the **workflow owner**, requires
`workflow.run` and a published, active, unarchived version, and re-checks the
same authority at every resumed step. A run is not executed as the last editor
and not as an anonymous system user
([events.ts#L119-L131](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L119-L131),
[scheduling.ts#L58-L61](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/scheduling.ts#L58-L61),
[runner.ts#L290-L302](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/runner.ts#L290-L302)).

Consequences that the templates must assume: deactivating the owner, removing
`workflow.run`, archiving the workflow, or transferring ownership stops future
runs; a run whose source record becomes invisible fails its next effect instead
of writing or notifying with stale values (§2.6).

### 2.5 Waits and timing

- `DELAY` stores one `wake_at` instant and resumes without holding a worker
  ([flow.ts#L148-L159](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/flow.ts#L148-L159),
  [waits.ts#L324-L353](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/waits.ts#L324-L353)).
- `WAIT_FOR_EVENT` opens an `event` wait with an optional `timeoutSeconds`;
  expiry resumes the run with `hasTimedOut: true`
  ([flow.ts#L174-L184](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/flow.ts#L174-L184),
  [waits.ts#L354-L394](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/waits.ts#L354-L394)).
- An event wait may be scoped to a `recordId`; the resume matcher requires the
  same event name, the same record, an event newer than the wait, and an event
  before `expiresAt`
  ([waits.ts#L395-L415](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/waits.ts#L395-L415)).
- An event wait **without** a timeout never expires; form and chat waits have no
  expiry at all.

### 2.6 Stale values and invalidation

Runs keep the values they bound. Before every non-read effect the runtime
re-reads each bound snapshot under the current actor, compares it byte-for-byte
after redaction, and refuses the effect when the record changed, was deleted or
is no longer visible
([sourceAuthority.ts#L122-L174](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/sourceAuthority.ts#L122-L174)).
The refusal is `E_WORKFLOW_V2_SOURCE_REVOKED`
([runner.ts#L286-L288](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/runner.ts#L286-L288)).

This is the mechanism behind "a prior expectation is invalidated after a
relevant change". It is **not** implemented by cancelling an armed delay: a
record edit does not mutate the open delay wait, and the only bulk wait
cancellation is cancelling the run
([queries.ts#L131-L140](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/queries.ts#L131-L140)).
A template therefore has to re-read the record after the wait and filter on the
current values; that re-read is mandatory, not an optimisation. Using
`$trigger.record.*` after a delay is a safe *failure* when the record changed,
not a stale notification.

### 2.7 Atomicity and test mode

Database effects, step completion and cursor advance commit in one transaction,
so a failure rolls the CRM write back
([runner.ts#L216-L243](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/runner.ts#L216-L243)).
External effects are intents executed after commit with a claim/lease and an
`applied`/`failed`/`unknown` outcome. Test mode skips every non-read effect and
rejects external actions outright
([externalActions.ts#L26-L29](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/externalActions.ts#L26-L29)),
so a test run can never send customer mail or call an external endpoint.

## 3. Supported objects and fields

Only three objects are used by these templates. Tuple order in the source is
`key, label, valueType, createable, updateable, required, format, reference`.

### 3.1 Deal

[deal fields](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeBuiltinFields.ts#L13-L48)

| Key | Type | Create | Update | Notes |
| --- | --- | --- | --- | --- |
| `id`, `ownerId`, `createdAt`, `updatedAt` | uuid/datetime | no | no | `ownerId` is read-only for workflows |
| `title` | string | yes | yes | required on create |
| `value` | number | yes | yes | database numeric |
| `currency` | string | yes | yes | |
| `expectedCloseDate` | date | yes | yes | |
| `labels` | array | yes | yes | |
| `personId`, `orgId` | reference | yes | no | set at creation |
| `sourceChannel`, `sourceChannelId` | string | yes | no | |
| `pipelineId` | reference | yes | no | required on create |
| `stageId` | reference | yes | **no** | create-only; a workflow cannot move a stage |
| `status`, `lostReason` | string | no | yes | |

### 3.2 Lead

[lead fields](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeBuiltinFields.ts#L19-L49)

Lead has the same opportunity fields as deal plus `sourceOrigin` (string,
create-only). `ownerId` is again read-only, and `stageId`/`pipelineId` do not
exist on leads. The domain services do support authorized owner transfer
(§7), but the workflow field catalog does not expose it.

### 3.3 Activity

[activity fields](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeBuiltinFields.ts#L70-L89)

| Key | Type | Create | Update | Notes |
| --- | --- | --- | --- | --- |
| `subject` | string | yes | yes | required on create |
| `typeId` | activity type | yes | yes | required on create |
| `dueAt`, `endAt` | datetime | yes | yes | instants |
| `dueDate`, `endDate` | date | yes | yes | date-only |
| `allDay` | boolean | yes | yes | |
| `durationMinutes` | number | yes | yes | |
| `priority` | string | yes | yes | |
| `done` | boolean | yes | yes | completion |
| `assigneeId` | user reference | yes | yes | workflow-writable |
| `dealId`, `leadId`, `personId`, `orgId` | reference | yes | yes | |
| `location`, `note`, `videoCallUrl` | string | yes | yes | |

`ownerId` is read-only on every object; `assigneeId` is the writable
"responsible person" for activities.

## 4. Allowed actions

| Action | Effect | Gate | R1 use |
| --- | --- | --- | --- |
| `FIND_RECORDS`, `PICK_RECORD` | read / database | visibility | re-read after a wait, select a record |
| `CREATE_RECORD`, `UPDATE_RECORD` | database | per-object CRM flags | create follow-up activity; update activity fields |
| `DELETE_RECORD`, `UPSERT_RECORD` | database | per-object flags (lead delete also `bulk.edit`) | not used by these templates |
| `SEND_CHAT_MESSAGE` | database (in-app) | recipient active + `workflow_message` preference | the only in-app notification action |
| `DRAFT_EMAIL` | database | own mailbox | optional draft; never sends |
| `SEND_EMAIL` | external | live only; no test mode | optional, requires provider/outbox qualification |
| `DELAY`, `WAIT_FOR_EVENT` | wait | structural | due-instant wait, early resume on edit |
| `FILTER`, `IF_ELSE`, `ITERATOR` | pure | structural | branch on stage/due/owner; iteration out of scope |
| `HTTP_REQUEST` | external | operator endpoint policy | out of scope |
| `AI_AGENT`, `CLASSIFY`, `CODE`, `LOGIC_FUNCTION`, `FORM`, `CREATE_CALENDAR_EVENT`, newsletter actions | mixed | runtime/operator/mailbox | out of scope |

Executors: native
([nativeActions.ts#L22-L45](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeActions.ts#L22-L45)),
local
([localActions.ts#L15-L34](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/localActions.ts#L15-L34)),
external
([externalActions.ts#L23-L35](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/externalActions.ts#L23-L35)),
pure/wait
([flow.ts#L159-L192](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/flow.ts#L159-L192)).

## 5. Naming

The only shipped template is `websiteEnquiryLeadTemplate`
([source](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/websiteEnquiryLeadTemplate.ts#L1-L46)):
a module exporting a `satisfies WorkflowV2Definition` literal, kebab-case node
ids, sentence-case action-phrase node names, one entry in the library dialog and
one copy key. Registration is a hard-coded pair, not a registry
([UnifiedWorkflowLibrary.tsx#L427-L436](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/ui/UnifiedWorkflowLibrary.tsx#L427-L436)).

Canonical names for R1 (to be created by WF-029 in the same shape):

| # | Module | Template id | Copy key | English label |
| --- | --- | --- | --- | --- |
| 1 | `dealStageFollowUpTemplate` | `deal-stage-follow-up` | `dealStageFollowUp` | Deal stage follow-up |
| 2 | `leadAssignmentTemplate` | `lead-assignment` | `leadAssignment` | Lead assignment |
| 3 | `overdueActivityEscalationTemplate` | `overdue-activity-escalation` | `overdueActivityEscalation` | Overdue activity escalation |

Any new copy must ship in English, Farsi and German in the same change, or the
catalog audit fails (`i18n:check` is part of `lint`).

## 6. Workflow 1 — deal stage follow-up

### 6.1 Trigger

`record.updated`, `objectName: "deal"`, `updatedFields: ["stageId"]`.

- An unrelated edit (for example a title change) produces a `changedFields`
  list without `stageId`, so no run is admitted (§2.2).
- A same-column reorder does not change `stageId`, so it is not a stage change.
  The canonical `moveDeal` only writes the change-log entry when the stage
  actually changed
  ([dealMove.ts#L91-L104](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/deals/dealMove.ts#L91-L104)).
- A "won → onboarding" or "any → negotiation" rule is a condition comparing
  `$trigger.previousRecord.stageId` with `$trigger.record.stageId`. Without that
  condition the workflow fires on every stage change.

### 6.2 Graph

1. Trigger as above.
2. `FIND_RECORDS` deal, `id eq $trigger.recordId` — fresh read under the owner's
   authority (the trigger snapshot is usable immediately, but the read keeps the
   graph uniform and detects a record that became invisible).
3. `IF_ELSE` on the previous/current `stageId` pair (rules in 6.4).
4. `CREATE_RECORD` activity: `subject`, `typeId`, `dealId`, `assigneeId`,
   `dueAt`/`dueDate` as decided by the template.
5. Optional `SEND_CHAT_MESSAGE` to the deal owner or the activity assignee.
6. No email on publish; email remains an explicit, live-only action and is not
   part of the acceptance run.

### 6.3 Fields and actions

Deal read fields: `id`, `title`, `stageId`, `pipelineId`, `ownerId`, `value`,
`currency`, `expectedCloseDate`, `labels`, `status`. Activity create fields:
`subject`, `typeId`, `dealId`, `assigneeId`, `dueAt` (or `dueDate`).
`subject` and `typeId` are required; readiness rejects a create that omits a
required field
([nativeReadiness.ts#L82-L86](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeReadiness.ts#L82-L86)).

The workflow cannot set `stageId` or `ownerId`; it only observes the stage move
and creates a follow-up.

### 6.4 Business rules

1. One run per committed deal-update event per workflow; duplicates are deduped
   by `(workflowId, eventKey)`
   ([events.ts#L132-L141](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L132-L141)).
2. Runs are pinned to the published version; republishing does not alter an
   existing run.
3. The stage move itself is outside the workflow.
4. The follow-up is created only if the deal is still visible and unchanged at
   that step (§2.6); otherwise the step fails with
   `E_WORKFLOW_V2_SOURCE_REVOKED`.
5. Cascades are depth-limited to 8 and cannot repeat a workflow
   ([events.ts#L41-L66](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/events.ts#L41-L66)),
   so a follow-up that edits the same deal cannot loop.

### 6.5 Acceptance runs required

| Run | What it must show |
| --- | --- |
| Success | stage change creates exactly one follow-up activity linked to the deal, with an audit-visible actor |
| Permission denied | an owner without `deal.edit`-visible access cannot be used to publish/run; a hidden deal yields no run or a revoked-source failure, with no activity |
| Failed action | a create that violates a required field or permission fails without a partial activity |
| Interruption/recovery | worker restart between admission and step completion resumes the same run without a duplicate activity |

### 6.6 Later scope

Business-day follow-up and stage-rotting need R2 business calendars
([implementation-plan.md#L43](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L43),
WF-031); the shipped template and fixtures are WF-029
([L112](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L112)).

## 7. Workflow 2 — lead assignment

### 7.1 Trigger

`record.created`, `objectName: "lead"`. A created event has no watched-field
phase, so routing criteria must be conditions, not `updatedFields`.

Routing inputs are conditions on `$trigger.record.sourceChannel`,
`sourceOrigin`, `labels`, `value` or a re-read. There is no rule engine and no
queue: the template branches on data the lead actually carries.

### 7.2 Graph

1. Trigger as above.
2. `IF_ELSE` on the explicit routing rule (for example
   `sourceChannel eq "partner"`).
3. Assignment step — **currently blocked**, see §7.3.
4. `SEND_CHAT_MESSAGE` to the resolved owner (and optionally the actor).
5. Optional `CREATE_RECORD` activity as a first follow-up.

### 7.3 The explicit authorized assignment rule — and the current blocker

"Explicit authorized routing rule" means: the graph names a concrete target
owner (or selects one through a branch on lead data), and the write executes as
the workflow owner, whose owner-transfer authority is re-checked at run time.

The domain layer implements exactly that:

- `mayTransferOwner` allows admins, `deal.changeOwner_any`, or
  `deal.changeOwner_own` when the actor is the current owner
  ([mayTransferOwner.ts#L7-L14](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/permissions/mayTransferOwner.ts#L7-L14)).
- Creating with an owner honours the requested owner only with that authority;
  otherwise the record silently stays with the creator
  ([entityCreate.ts#L24-L41](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/permissions/entityCreate.ts#L24-L41)).
- Updating a lead's owner requires the same authority against the current owner
  plus an active target user
  ([leadUpdate.ts#L44-L77](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/leads/leadUpdate.ts#L44-L77)),
  and the SQL re-checks it so a race cannot widen an `_own` grant
  ([leadWriteAuth.ts#L41-L51](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/leads/leadWriteAuth.ts#L41-L51)).

**Blocker:** the workflow action layer cannot reach that logic. `ownerId` is
declared `createable:false, updateable:false`
([nativeBuiltinFields.ts#L15](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeBuiltinFields.ts#L15)),
`nativeWriteFields` throws `workflow_native_field_not_writable`
([nativeWrites.ts#L80-L83](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeWrites.ts#L80-L83)),
and readiness rejects the same step before publication
([nativeReadiness.ts#L73-L78](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativeReadiness.ts#L73-L78)).
Therefore R1 lead assignment needs one explicit product decision before its
template can ship:

- **Option A (preferred):** expose `ownerId` as writable through
  `CREATE_RECORD`/`UPDATE_RECORD` **only** when the executing owner satisfies
  `mayTransferOwner`, reusing the existing domain checks; or
- **Option B:** add a dedicated "Assign owner" action with the same gate.

Until one is implemented under WF-021 (CRM action pack) or an explicit follow-up,
the lead-assignment **template** is not executable, even though the routing rule
itself is fully specified. This document does not claim otherwise.

Explicitly **not** in R1: round-robin, least-loaded or territory assignment.
`PICK_RECORD` can round-robin over CRM records, but its object enum excludes
`user`
([nativePick.ts#L16-L27](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/nativePick.ts#L16-L27)),
so it cannot choose a person. Assignment queues, teams and business-day
availability do not exist.

### 7.4 Business rules

1. Routing is deterministic per admitted event; one receipt per
   `(workflowId, eventKey)`.
2. A target owner must be an existing active user at write time.
3. Unauthorized create-with-owner is ignored (the lead stays with the creator);
   unauthorized update-owner is rejected. The template must not rely on the
   silent create behaviour for assignment.
4. Automatic runs use the workflow owner's authority; if the owner loses
   `workflow.run`, the run is cancelled rather than reassigned.

### 7.5 Acceptance runs required

Success (lead created from a routed source receives exactly the configured
owner and a notification), denied (a workflow whose owner lacks transfer
authority fails without changing the owner), failed action (invalid target user
rejects the step), interruption/recovery (no duplicate assignment or duplicate
notification after a restart). These runs are blocked until §7.3 is decided.

### 7.6 Later scope

Round-robin and business-day variants
([implementation-plan.md#L39](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/implementation-plan.md#L39)),
recurring sweeps (R2), and the template/fixtures (WF-029).

## 8. Workflow 3 — overdue activity escalation

### 8.1 Trigger

`record.created_or_updated`, `objectName: "activity"`,
`updatedFields: ["dueAt", "dueDate"]`. A new dated activity is a `created`
event; a reschedule is an `updated` event. Including `done` would also admit
completion events; the post-wait condition filters them out.

### 8.2 Graph

1. Trigger as above.
2. `DELAY` until the activity's due instant (`until` mapped from
   `$trigger.record.dueAt`). An already-past instant resumes immediately.
3. `WAIT_FOR_EVENT activity.updated` scoped to `recordId` with a timeout — this
   is what makes an edit *before* the deadline resume the run early.
4. `FIND_RECORDS` activity by id (mandatory re-read, §2.6).
5. `IF_ELSE`: `done = false` **and** still due **and** the assignee/owner is
   still the expected person.
6. `SEND_CHAT_MESSAGE` to the assignee (falling back to the owner).

### 8.3 Fields and actions

Read: `id`, `subject`, `dueAt`, `dueDate`, `done`, `assigneeId`, `ownerId`,
`dealId`, `leadId`. Write (optional): `dueAt`/`dueDate`, `assigneeId`, `done`.
`subject` and `typeId` are required only when creating an activity.

### 8.4 Business rules

1. Escalation is per activity, never a periodic sweep; recurring sweeps are R2.
2. The due instant is a stored deadline, not a worker sleep.
3. A **relevant edit** — completion, reschedule, reassignment, deletion or
   visibility loss — must not produce an escalation from the old expectation.
   The wait itself is not cancelled by the edit; safety comes from the early
   resume (§8.2 step 3), the mandatory re-read and the `boundSourcesVisible`
   check. If the template binds `$trigger.record.*` directly, the effect fails
   with `E_WORKFLOW_V2_SOURCE_REVOKED`; it does not notify with stale values.
4. The notification target must be an active user with the in-app
   `workflow_message` preference enabled
   ([localActions.ts#L83-L84](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/src/features/workflows/v2/localActions.ts#L83-L84)).
5. If the workflow owner loses `workflow.run` while the delay is due, the wait
   stays open and is retried by reconciliation rather than expired; the template
   must not assume a one-shot attempt.
6. There is no `needs-review` run state in this engine; ambiguous external
   outcomes are recorded as effect `unknown`.

### 8.5 "Now" comparison

The runtime exposes the due instant and the activity's current values, but this
review did **not** find an expression that returns the current time; whether one
exists is unverified. Whether "still due" is decided by comparing `dueAt` with a
value produced after the delay, or by relying on the delay wake itself, is an
open decision recorded in §10. The template must not depend on an undocumented
`now` binding.

### 8.6 Acceptance runs required

Success (an activity past its due instant and still open produces one
notification), denied (a hidden activity produces none and no effect),
failed action (a recipient without the preference or an inactive user fails
visibly), interruption/recovery (a restart around the deadline produces exactly
one notification).

### 8.7 Later scope

Recurring overdue sweeps, business-calendar due dates (WF-031), approval-based
escalation chains and expiry (R3, WF-035), and the template/fixtures (WF-029).

## 9. Vocabulary

The shipped catalogs already contain natural Farsi and German for most terms.
They are the source of truth; the design draft table in
[ux-design-reference.md#L158-L181](https://github.com/KhademOHAli1/warpdrive/blob/de56245c55b0c0c2b49572f1afa3b1675885a357/docs/workflows/ux-design-reference.md#L158-L181)
predates them. Where the two disagree, the shipped string wins until WF-039
reviews a change.

### 9.1 Verified shipped terms

| English | Farsi (shipped) | German (shipped) | Where |
| --- | --- | --- | --- |
| Workflow | گردش‌کار | Workflow / Automatisierung | `workflows.*.json` (`workflows.en.json#L655` for the singular) |
| Trigger | محرک / آغازگر | Auslöser | `sharedBlocksMessages.ts` (trigger labels) |
| Step / Action | مرحله / اقدام | Schritt / Aktion | `sharedBlocksMessages.ts` |
| Condition | شرط | Bedingung | `workflows.*.json#L213` |
| Deal | معامله | Deal / Verkaufschance | `workflows.*.json#L153`; German CRM copy uses Verkaufschance |
| Lead | سرنخ | Lead | `workflows.*.json#L154` |
| Pipeline | مسیر فروش | Vertriebspipeline | `workflows.*.json#L162` |
| Stage | مرحله | Phase | `workflows.*.json#L163` |
| Activity (workflow object label) | وظیفه‌ها | Aufgaben | `workflows.*.json#L157` |
| Activity (CRM) | فعالیت | Aktivität | `activities.*.json#L13` |
| Due date | تاریخ سررسید / موعد انجام | Fälligkeitsdatum / Fällig am | `activities.*.json#L24`, `workflows.*.json#L416` |
| Overdue | عقب‌افتاده | Überfällig | `activities.*.json#L60` |
| Assignee | واگذارشده به | Zugewiesen an | `activities.*.json#L53` |
| Owner | مسئول | Verantwortliche Person | `workflows.*.json#L430` |
| Notification | اعلان | Benachrichtigung | `workflows.*.json#L587` |
| Delay / Wait | انتظار | Warten | `workflows.*.json#L335` |
| Publish | انتشار | Veröffentlichen | `workflows.*.json#L656` |
| Run | اجرا | Ausführung | `workflows.*.json#L715` |
| Cancel | انصراف / لغو اجرا | Abbrechen / Ausführung abbrechen | `workflows.*.json#L203` |
| Watched fields | فیلدهای تحت نظر | Beobachtete Felder | `sharedBlocksMessages.ts` |
| Changed fields | فیلدهای تغییرکرده | Geänderte Felder | `sharedBlocksMessages.ts` |

The shared glossary in
[i18n-glossary.md](../i18n-glossary.md) remains authoritative for the broader
product vocabulary (`deal`, `lead`, `stage`, `owner`, `activity`, `assignee`).

### 9.2 Draft terms for the new workflow names

Not yet in any catalog; WF-039 reviews these before they ship.

| English | Draft Farsi | Draft German |
| --- | --- | --- |
| Deal stage follow-up | پیگیری تغییر مرحلهٔ معامله | Follow-up nach Deal-Phasenwechsel |
| Lead assignment | واگذاری سرنخ | Lead-Zuweisung |
| Overdue activity escalation | اطلاع‌رسانی فعالیت عقب‌افتاده | Eskalation überfälliger Aktivitäten |
| Routing rule | قاعدهٔ مسیریابی | Zuweisungsregel |
| Explicit authorized rule | قاعدهٔ صریح مجاز | ausdrücklich autorisierte Regel |
| Stale/invalidated expectation | انتظار منقضی | ungültige Wartezeit |

### 9.3 Terminology conflicts to resolve in WF-039

1. The design reference proposes trigger = «شرط شروع» while shipped catalogs use
   «محرک»/«آغازگر».
2. Farsi uses «معامله» in workflow copy and «فرصت فروش» in sales copy; German
   uses "Deal" in workflow copy and "Verkaufschance" in sales copy.
3. `workflows.*.json#L157` translates the activity object as "Tasks"/«وظیفه‌ها»,
   colliding with the task activity type.
4. Legacy v1 palette copy still states that automatic record-change starts are
   not implemented (`workflows.en.json#L624`). v2 implements them; the sentence
   must not be reused.

## 10. Open decisions and blockers

| # | Item | Needed before |
| --- | --- | --- |
| 1 | Make lead `ownerId` writable under `mayTransferOwner`, or add an assign-owner action (§7.3) | Lead assignment template (WF-029) |
| 2 | Define how "still due" is evaluated after a delay (§8.5) | Overdue template |
| 3 | Decide whether completion edits should admit the overdue trigger (`done` watched or not) | Overdue template |
| 4 | Decide whether R1 templates use the early-resume event wait or only a delay + re-read | Overdue template |
| 5 | Confirm fixture strategy for the four required runs (success/denied/failure/recovery) | WF-029 |
| 6 | Resolve the terminology conflicts in §9.3 | WF-039 |

## 11. Traceability

| Need | Task |
| --- | --- |
| Three templates, synthetic fixtures, valid defaults | WF-029 |
| CRM action pack, concurrent-update semantics | WF-021 |
| Persistent waits and restart recovery | WF-023 |
| Business-day scheduling | WF-031 |
| Approval/escalation chains | WF-035 |
| Farsi/German/English review across new surfaces | WF-039 |
| Source inventory this specification relies on | WF-001 (`architecture.md`) |
