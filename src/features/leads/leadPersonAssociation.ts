import { and, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type * as schema from "@/db/schema";
import { changeLogs, leads, organizations, persons } from "@/db/schema";
import { assertReferenceVisible } from "@/features/permissions/referenceCheck";
import { err, ok, type Result } from "@/types/result";
import type { LeadSession } from "./leadActions";

type Db = NodePgDatabase<typeof schema>;

// Restrict this repair to admins: regular editors cannot tell absent from hidden relationships.
export function personAttachmentPolicyError(
  session: LeadSession,
  personId: string | undefined,
  convertedDealId: string | null,
): AppError | null {
  if (personId === undefined) return null;
  if (!session.isAdmin)
    return new AppError(ERROR_IDS.PERM_DENIED, "Not permitted to attach a person");
  if (convertedDealId !== null) {
    return new AppError(ERROR_IDS.LEAD_UPDATE_INPUT_INVALID, "Cannot attach to a converted lead");
  }
  return null;
}

// Called inside the lead update transaction so the shared person lock remains held through
// the compare-and-swap write. The lead's person column has no database foreign key.
export async function validateLeadPersonAssociation(
  tx: Db,
  session: LeadSession,
  personId: string,
  leadOrgId: string | null,
  previousId: string | null,
  signal: AbortSignal,
): Promise<Result<string | undefined, AppError>> {
  const initialRef = await assertReferenceVisible(
    tx,
    session,
    { kind: "person", id: personId },
    signal,
  );
  if (!initialRef.ok) return initialRef;

  const [person] = await tx
    .select({ id: persons.id, orgId: persons.orgId })
    .from(persons)
    .where(and(eq(persons.id, personId), isNull(persons.deletedAt)))
    .for("share");
  const ref = await assertReferenceVisible(tx, session, { kind: "person", id: personId }, signal);
  if (!ref.ok) return ref;
  if (person === undefined) return err(new AppError(ERROR_IDS.CONTACT_NOT_FOUND, "not found"));

  // An absent organization and one redacted from the actor must have the same outcome.
  // Unknown membership is not proof that the records belong together.
  if (leadOrgId === null || person.orgId === null) {
    return err(new AppError(ERROR_IDS.CONTACT_NOT_FOUND, "not found"));
  }
  for (const orgId of new Set([leadOrgId, person.orgId])) {
    const org = await assertReferenceVisible(
      tx,
      session,
      { kind: "organization", id: orgId },
      signal,
    );
    if (!org.ok) return err(new AppError(ERROR_IDS.CONTACT_NOT_FOUND, "not found"));
  }
  if (leadOrgId !== person.orgId) {
    return err(
      new AppError(
        ERROR_IDS.LEAD_UPDATE_INPUT_INVALID,
        "person organization differs from lead organization",
      ),
    );
  }
  // Hold the matching organization through commit against concurrent soft deletion.
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(eq(organizations.id, leadOrgId), isNull(organizations.deletedAt)))
    .for("share");
  if (org === undefined) return err(new AppError(ERROR_IDS.CONTACT_NOT_FOUND, "not found"));
  const rechecked = await assertReferenceVisible(
    tx,
    session,
    { kind: "organization", id: leadOrgId },
    signal,
  );
  if (!rechecked.ok) return err(new AppError(ERROR_IDS.CONTACT_NOT_FOUND, "not found"));
  return verifyLeadPersonMergeRepair(tx, previousId, personId);
}

export function personAttachmentCasCondition(
  personId: string | undefined,
  mergedPersonId: string | undefined,
): SQL | undefined {
  if (personId === undefined) return undefined;
  return and(
    or(
      isNull(leads.personId),
      eq(leads.personId, personId),
      mergedPersonId === undefined ? undefined : eq(leads.personId, mergedPersonId),
    ),
    isNull(leads.convertedDealId),
  );
}

// Only a direct recorded merge into the selected survivor can repair a nonempty old link.
export async function verifyLeadPersonMergeRepair(
  tx: Db,
  previousId: string | null,
  targetId: string,
): Promise<Result<string | undefined, AppError>> {
  if (previousId === null || previousId === targetId) return ok(undefined);
  const [previous] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(and(eq(persons.id, previousId), isNotNull(persons.deletedAt)))
    .for("share");
  if (previous === undefined) {
    return err(new AppError(ERROR_IDS.LEAD_PRECONDITION, "Lead update precondition failed"));
  }
  const [merge] = await tx
    .select({ id: changeLogs.id })
    .from(changeLogs)
    .where(
      and(
        eq(changeLogs.entityType, "person"),
        eq(changeLogs.entityId, targetId),
        eq(changeLogs.field, "__merge__"),
        sql`${changeLogs.oldValue} = ${JSON.stringify(previousId)}::jsonb`,
        sql`${changeLogs.newValue} = ${JSON.stringify(targetId)}::jsonb`,
      ),
    )
    .limit(1);
  if (merge === undefined) {
    return err(new AppError(ERROR_IDS.LEAD_PRECONDITION, "Lead update precondition failed"));
  }
  return ok(previousId);
}
