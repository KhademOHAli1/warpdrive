import { and, asc, eq, ilike, isNull, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { deals, persons, pipelines } from "@/db/schema";
import { withCurrentAuthority } from "@/features/auth/currentAuthority";
import type { NativeSessionRef } from "@/features/auth/currentNativeActor";
import { can } from "@/features/permissions/can";
import type { PermSetUser } from "@/features/permissions/effective";
import { dealVisibilityPredicate } from "@/features/permissions/sql";
import { err, ok } from "@/types/result";
import { nativeProjectActor, nativeProjectOwner, visibleProjectAnchors } from "./nativeAccess";

const uuid = z.string().uuid();
const anchorSearch = z
  .object({
    kind: z.enum(["person", "deal"]),
    orgId: uuid,
    ownerUserId: uuid,
    personId: uuid.nullable(),
    dealId: uuid.nullable(),
    query: z.string().trim().max(120),
  })
  .strict();

type Search = z.infer<typeof anchorSearch>;

function candidateVisibility(
  actor: PermSetUser,
  table: typeof deals | typeof persons,
  pipelineGroup: SQL,
) {
  return dealVisibilityPredicate(
    {
      userId: actor.id,
      isAdmin: actor.type === "admin",
      isActive: actor.isActive,
      sessionLive: true,
      groupIds: [...actor.groupIds],
      managedUserIds: [...(actor.managedUserIds ?? [])],
    },
    {
      ownerId: sql`${table.ownerId}`,
      visibilityLevel: sql`${table.visibilityLevel}`,
      visibilityGroupId: sql`${table.visibilityGroupId}`,
      visibleToUserIds: sql`${table.visibleToUserIds}`,
      pipelineVisibilityGroupId: pipelineGroup,
    },
  );
}

async function searchCandidates(tx: Db, input: Search, actors: PermSetUser[]) {
  const pattern = `%${input.query.replace(/[\\%_]/g, "\\$&")}%`;
  if (input.kind === "deal") {
    return tx
      .select({ id: deals.id, label: deals.title })
      .from(deals)
      .innerJoin(pipelines, eq(pipelines.id, deals.pipelineId))
      .where(
        and(
          isNull(deals.deletedAt),
          eq(pipelines.isArchived, false),
          or(isNull(deals.orgId), eq(deals.orgId, input.orgId)),
          input.personId === null
            ? undefined
            : or(isNull(deals.personId), eq(deals.personId, input.personId)),
          ilike(deals.title, pattern),
          ...actors.map((actor) =>
            candidateVisibility(actor, deals, sql`${pipelines.visibilityGroupId}`),
          ),
        ),
      )
      .orderBy(asc(deals.title), asc(deals.id))
      .limit(50);
  }

  // A selected deal can constrain the contact even when the deal has no organization.
  const [deal] =
    input.dealId === null
      ? []
      : await tx.select({ personId: deals.personId }).from(deals).where(eq(deals.id, input.dealId));
  return tx
    .select({ id: persons.id, label: persons.name })
    .from(persons)
    .where(
      and(
        isNull(persons.deletedAt),
        or(isNull(persons.orgId), eq(persons.orgId, input.orgId)),
        deal !== undefined && deal.personId !== null ? eq(persons.id, deal.personId) : undefined,
        ilike(persons.name, pattern),
        ...actors.map((actor) => candidateVisibility(actor, persons, sql`NULL::uuid`)),
      ),
    )
    .orderBy(asc(persons.name), asc(persons.id))
    .limit(50);
}

export async function projectAnchorOptions(
  db: Db,
  who: NativeSessionRef,
  raw: unknown,
  signal: AbortSignal,
) {
  const parsed = anchorSearch.safeParse(raw);
  if (!parsed.success) return err("project_unavailable" as const);
  const input = parsed.data;
  return withCurrentAuthority(db, "read", signal, async (tx) => {
    const current = await nativeProjectActor(tx, who, signal);
    if (current === null || !can(current.actor, "project.create"))
      return err("project_unavailable" as const);
    // Keep parent links stable during both visibility checks and the bounded lookup, as in the
    // native project repository. Legacy CRM writers do not all take the advisory authority lock.
    await tx.execute(
      sql`LOCK TABLE public.deals, public.persons, public.organizations, public.pipelines IN SHARE MODE`,
    );
    const owner = await nativeProjectOwner(tx, input.ownerUserId, signal);
    if (owner === null) return err("project_unavailable" as const);
    const actors =
      current.actor.id === owner.actor.id ? [current.actor] : [current.actor, owner.actor];
    for (const actor of actors) {
      if (!(await visibleProjectAnchors(tx, actor, input, signal)))
        return err("project_unavailable" as const);
    }
    const choices = await searchCandidates(tx, input, actors);
    if ((await nativeProjectActor(tx, who, signal)) === null)
      return err("project_unavailable" as const);
    return ok(choices);
  });
}
