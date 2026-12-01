// leadUpdate.ts: compare-and-swap field update, including safe attachment of an existing person,
// for the lead detail workspace. Mirrors updateDeal's single-UPDATE-WHERE CAS; owner reassignment
// is gated a second time by deal.changeOwner (mirrors bulkUpdateLeads), same as every other
// owner-touching write in this feature.
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type * as schema from "@/db/schema";
import { users } from "@/db/schema/identity";
import { leads } from "@/db/schema/leads";
import { validateCustomFieldsPartial } from "@/features/custom-fields/validateForTarget";
import { syncEntityLabelNames } from "@/features/labels/labelsRepo.entities";
import { mayTransferOwner, toTransferActor } from "@/features/permissions/mayTransferOwner";
import { err, ok, type Result } from "@/types/result";
import type { LeadSession } from "./leadActions";
import {
  personAttachmentCasCondition,
  personAttachmentPolicyError,
  validateLeadPersonAssociation,
} from "./leadPersonAssociation";
import { canLeadAction, leadActionClause } from "./leadWriteAuth";
import { type LeadUpdateInput, leadUpdateInput } from "./schemas";
import { leadVisibilityClause } from "./visibility";

type Db = NodePgDatabase<typeof schema>;
type LeadPatch = Omit<Partial<typeof leads.$inferInsert>, "updatedAt"> & { updatedAt: SQL };

function buildPatch(
  input: LeadUpdateInput,
  customFields: Record<string, unknown> | undefined,
): LeadPatch {
  // The public CAS token has millisecond precision. Every successful update must move to a
  // later millisecond even if two requests run within the same clock tick.
  const patch: LeadPatch = {
    updatedAt: sql`greatest(clock_timestamp(), ${leads.updatedAt} + interval '1 millisecond')`,
  };
  if (input.title !== undefined) patch.title = input.title;
  if (input.currency !== undefined) patch.currency = input.currency;
  if (input.value !== undefined) {
    patch.value = input.value === null ? null : String(input.value);
  }
  if (input.ownerId !== undefined) patch.ownerId = input.ownerId;
  if (input.personId !== undefined) patch.personId = input.personId;
  if (input.expectedCloseDate !== undefined) patch.expectedCloseDate = input.expectedCloseDate;
  if (input.labels !== undefined) patch.labels = input.labels;
  if (customFields !== undefined) {
    const jsonPatch = JSON.stringify(customFields);
    patch.customFields = sql`${leads.customFields} || ${jsonPatch}::jsonb`;
  }
  return patch;
}

async function checkOwnerChange(
  db: Db,
  session: LeadSession,
  leadId: string,
  ownerId: string,
  signal: AbortSignal,
): Promise<Result<void, AppError>> {
  const [current] = await db
    .select({ ownerId: leads.ownerId })
    .from(leads)
    .where(and(eq(leads.id, leadId), isNull(leads.deletedAt), leadVisibilityClause(session)));
  signal.throwIfAborted();
  if (current === undefined) {
    return err(new AppError(ERROR_IDS.LEAD_NOT_FOUND, "Lead not found or not visible", { leadId }));
  }
  if (!mayTransferOwner(toTransferActor(session), current.ownerId)) {
    return err(
      new AppError(ERROR_IDS.PERM_DENIED, "lead owner change requires deal.changeOwner", {
        userId: session.userId,
      }),
    );
  }
  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, ownerId), eq(users.isActive, true)));
  signal.throwIfAborted();
  if (target === undefined) {
    return err(
      new AppError(ERROR_IDS.USER_NOT_FOUND, "target owner not found or inactive", { ownerId }),
    );
  }
  return ok(undefined);
}

export async function updateLead(
  db: Db,
  session: LeadSession,
  raw: LeadUpdateInput,
  signal: AbortSignal,
): Promise<Result<{ id: string; updatedAt: string }, AppError>> {
  const parsed = leadUpdateInput.safeParse(raw);
  if (!parsed.success) {
    return err(
      new AppError(ERROR_IDS.LEAD_UPDATE_INPUT_INVALID, "updateLead: invalid input", {
        issues: parsed.error.issues,
      }),
    );
  }
  const input = parsed.data;
  signal.throwIfAborted();

  return db.transaction(async (tx) => {
    // Load under the visibility gate (404-on-invisible): an invisible lead must not leak existence
    // via a distinguishable CAS-mismatch response.
    const [visible] = await tx
      .select({
        id: leads.id,
        ownerId: leads.ownerId,
        visibilityLevel: leads.visibilityLevel,
        visibilityGroupId: leads.visibilityGroupId,
        visibleToUserIds: leads.visibleToUserIds,
        orgId: leads.orgId,
        personId: leads.personId,
        convertedDealId: leads.convertedDealId,
      })
      .from(leads)
      .where(
        and(eq(leads.id, input.leadId), isNull(leads.deletedAt), leadVisibilityClause(session)),
      );
    signal.throwIfAborted();
    if (visible === undefined) {
      return err(
        new AppError(ERROR_IDS.LEAD_NOT_FOUND, "Lead not found or not visible", {
          leadId: input.leadId,
        }),
      );
    }
    if (!canLeadAction(session, "deal.edit", visible)) {
      return err(new AppError(ERROR_IDS.PERM_DENIED, "Not permitted to edit this lead"));
    }

    const attachmentPolicy = personAttachmentPolicyError(
      session,
      input.personId,
      visible.convertedDealId,
    );
    if (attachmentPolicy !== null) return err(attachmentPolicy);

    if (input.ownerId !== undefined) {
      const ownerCheck = await checkOwnerChange(tx, session, input.leadId, input.ownerId, signal);
      if (!ownerCheck.ok) return ownerCheck;
    }

    let customFields: Record<string, unknown> | undefined;
    if (input.customFields !== undefined) {
      const validated = await validateCustomFieldsPartial(tx, "lead", input.customFields, signal);
      if (!validated.ok) return validated;
      customFields = validated.value;
    }

    let mergedPersonId: string | undefined;
    if (input.personId !== undefined) {
      const ref = await validateLeadPersonAssociation(
        tx,
        session,
        input.personId,
        visible.orgId,
        visible.personId,
        signal,
      );
      if (!ref.ok) return ref;
      mergedPersonId = ref.value;
    }

    const patch = buildPatch(input, customFields);

    // Atomic CAS: single UPDATE WHERE id=:id AND date_trunc('milliseconds', updated_at)=:expected.
    // A stale version or an occupied person link writes nothing.
    const updated = await tx
      .update(leads)
      .set(patch)
      .where(
        and(
          eq(leads.id, input.leadId),
          isNull(leads.deletedAt),
          leadVisibilityClause(session),
          leadActionClause(session, "deal.edit"),
          personAttachmentCasCondition(input.personId, mergedPersonId),
          sql`date_trunc('milliseconds', ${leads.updatedAt}) = ${new Date(input.expectedUpdatedAt)}`,
        ),
      )
      .returning({ id: leads.id, updatedAt: leads.updatedAt });
    signal.throwIfAborted();

    const row = updated[0];
    if (row === undefined) {
      return err(
        new AppError(ERROR_IDS.LEAD_PRECONDITION, "Lead update precondition failed", {
          leadId: input.leadId,
        }),
      );
    }

    // Keep the catalog links in step with the array we just wrote (only when labels were part of
    // this patch: an unrelated field edit must not touch the links).
    if (patch.labels !== undefined) {
      await syncEntityLabelNames(tx, "lead", row.id, patch.labels, signal);
    }

    return ok({ id: row.id, updatedAt: row.updatedAt.toISOString() });
  });
}
