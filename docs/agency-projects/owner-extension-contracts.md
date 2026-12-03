# Agency project ownership and extension contracts

The Agency implementation owner coordinates [#738](https://github.com/KhademOHAli1/warpdrive/issues/738) (AP-00.3) with the six module owners below. The issue names @KhademOHAli1 as coordinating owner. The October and November 2026 replies identify their responsibilities. The source links show the corresponding exports on 3 December 2026 at main `fa2aadfc`. Each open decision identifies what remains before the feature can use the proposed interface. [Approved task and T00][spec] · [Original owner and channel map][channels] · [Native project scope][native]

## Sales handover

**Owner response.** Sales Platform (`01a19263-b767-7611-9ee3-f395e66557ac`) owns acquisition, onboarding and renewal. Agency owns production projects and deliverables. Sales supports explicit deal/customer UUIDs, several intentional projects per opportunity, and preserving the original won/lost outcome. [Sales handover review][sales]

**Main exports.** `visibleProjectAnchors` checks current CRM visibility for the references supplied at project creation. `createProject` records an actor-bound creation intent and detects conflicting retries. [Anchor checks][anchor] · [Project creation][create]

**Open decision.** Sales and Agency still need to agree what constitutes an accepted SP-09 handover. The reviewed shape proposes the opportunity, customer, source revision, receiving owner and permitted evidence snapshot. A quotation-backed financial summary also needs an authoritative quotation version, currency, provenance and read permission. [Proposed handover][sales] · [Original finance dependency][channels]

## Calendar and activities

**Owner response.** Calendar (`01a19290-d076-74e2-ac3f-46c9853bc5b5`) owns activities, calendar visibility and reminders. Its date decision accepts Gregorian civil dates from `0001-01-01` to `9999-12-31` and rejects overflow for project template previews. [Calendar handoff][cal] · [Owner's civil-date decision][dates]

**Main exports.** `previewTemplateDates` applies day offsets through `addCivilDays`. Calendar exports `reconcileReminderIntent` and `handoffReminderEmail` for its reminder lifecycle. [Template date preview][preview] · [Reminder intent][intents] · [Reminder email handoff][handoff]

**Open decision.** Before a template creates an activity, Calendar and Agency need to agree on a durable creation intent, the revision and transaction boundary, and how project membership and activity visibility intersect on reads, writes, search, exports and notifications. [Activity integration audit][calAudit] · [Sales review of the visibility boundary][sales]

## MAIL

**Owner response.** MAIL (`01a18868-3300-7dc2-b49d-c3bdb067fae7`) supplied its reply in the reconciliation guide. Project communications should reuse the existing sender and queue, respect mailbox ownership, provider and connection generation checks, and observe notification preferences. [MAIL owner's extension handoff][mail]

**Main exports.** `resolveSendConnection` selects an eligible connection and `deliverQueuedSend` handles a queued send inside MAIL. Agency exports `applyManualCommunicationCommand` for its manual communication policy. [Connection selection][send] · [Queued delivery][delivery] · [Agency manual communication policy][manual]

**Open decision.** An automated project message needs an agreed admission rule covering the authorized sender, current project and recipient visibility, and opt-out at dispatch. The extension also needs to specify which delivery observation it can report. [Owner handoff][mail] · [Recorded notification dependency][channels]

## Workflows, connections and events

**Owner response.** Integration Platform (`01a19217-d257-7813-88e0-cf41cb36d93a`) recorded its reply and allocator correction. It owns the provider contract and shared integration boundaries. It identified the established workflow execution path and later reviewed where project transactions acquire authority. [Platform coordination reply][platform] · [Transaction review][platformTx]

**Main exports.** `ProviderAdapter` types provider operations. `advanceWorkflowV2Run` and `executeWorkflowV2Effect` drive the workflow runner. `createNativeProjectRepository` uses `withCurrentAuthority` for the native project transaction. Canonical migration `0112_agency_projects` landed the project stores. [Provider contract][provider] · [Workflow runner][runner] · [Native repository][repo] · [Migration and supported operations][native]

**Open decision.** A new Agency workflow effect or CRM event publisher needs a reviewed binding to its originating actor, published version, connection and durable event. The historical generic broker and outbox proposals establish no callable Agency API. [Platform reply][platform]

## Settings and permissions

**Owner response.** Settings UX (`01a19251-a472-7cd1-86cd-8dc245dd5b84`) accepted the high-risk global `project.create` registration and the local owner/member model. Existing-project access requires ownership or explicit membership, including for administrators. [Registration decision][setCreate] · [Local authority decision][setLocal]

**Main exports.** `GLOBAL_FLAGS` and `HIGH_RISK_FLAGS` contain `project.create`. Regular accounts default to denied. `listNativeProjects` applies membership and CRM visibility before pagination. `PageHeading` is a shared presentation component. [Permission flags][flags] · [Native listing][list] · [Shared heading][page]

**Open decision.** The two recorded Settings decisions cover these permissions. Additional project-edit, assignment and member-management journeys still need implementation and qualification under the accepted action table. [Accepted action table][setLocal] · [Implemented journeys][native]

## Privacy and data lifecycle

**Owner response.** Privacy (`01a19263-11f1-7e30-adfb-e418eb02876e`) reviewed the core contract and eight lifecycle actions. It accepted separation of immutable event facts from sensitive reasons, the distinction between absent, present and disposed reasons, atomic initial writes for required reasons, and prevention of accidental re-execution. [Privacy core decision][privacyCore] · [Lifecycle decision matrix][privacyLifecycle]

**Main exports.** `agencyProjectInventoryEntry` registers the project data boundaries. `createProjectReplayCodec` binds native create/start receipt comparisons to the installation key. The native scope records five project stores and an empty additional record-processing restriction ceiling at this revision. [Inventory entry][registry] · [Replay codec][replay] · [Native scope][native]

**Open decision.** Privacy and Agency still need to select the protected-reason envelope, key rotation and disposition rules, and how restrictions, export and erasure apply to project stores. Membership and CRM visibility alone establish no privacy-case disclosure authority. [Lifecycle decisions][privacyLifecycle] · [Inventory classification][registry]

[spec]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/delivery/sources/agency/approved/TASKS.csv#L4
[channels]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/baseline-plan/COORDINATION.md.source
[native]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/agency-projects/current-native-scope.md
[sales]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/sales-platform/agency-interface-review.md
[anchor]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/nativeAccess.ts
[create]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/persistence/projectRepositoryCreate.ts
[cal]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/calendar-handoff-2026-10-31.md
[dates]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/calendar-owner-civil-date-contract.md.source
[preview]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/templates/templateDatePreview.ts
[intents]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/activities/calendarReminderIntent.ts
[handoff]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/activities/reminderEmailHandoff.ts
[calAudit]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/calendar-activity-integration-audit-20261101.json.source
[mail]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/mail-platform-reconciliation.md#current-extension-handoff
[send]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/email/sendConnection.ts
[delivery]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/email/sendDelivery.ts
[manual]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/communication/manualCommunication.ts
[platform]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/integration-execution/agency-coordination.md
[platformTx]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/platform-owner-authority-transaction-review.md.source
[provider]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/integrations/providers/contract.ts
[runner]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/workflows/v2/runner.ts
[repo]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/nativeProject.ts
[setCreate]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/settings-owner-project-create-registration-acceptance.md.source
[setLocal]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/settings-owner-project-local-authority-decision.md.source
[flags]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/constants/permissionFlags.ts
[list]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/nativeProjectList.ts
[page]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/components/shell/PageHeading.tsx
[privacyCore]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/privacy-owner-core-contract-decision-6091c22.md.source
[privacyLifecycle]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/docs/development/preserved/2026-11-02/agency/source/docs/agency-projects/evidence/privacy-owner-lifecycle-representation-decision.md.source
[registry]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/privacy/registryAgencyProjects.ts
[replay]: https://github.com/KhademOHAli1/warpdrive/blob/fa2aadfcaa2d2b9e2fda341c80f8bee0d37bfea9/src/features/agency-projects/nativeReplay.ts
