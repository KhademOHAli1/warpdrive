import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { onTestFinished } from "vitest";
import {
  agencyProjectSettings,
  deals,
  organizations,
  permissionSets,
  persons,
  sessions,
} from "@/db/schema";
import { seedPipelineWithStages, seedUser } from "@/db/testing/factories";
import { makeTestDb } from "@/test/db";
import { projectAnchorOptions } from "./projectAnchorOptions";

export const signal = () => AbortSignal.timeout(10_000);
export type AnchorKind = "person" | "deal";

export async function anchorFixture() {
  const h = await makeTestDb();
  onTestFinished(() => h.close());
  await h.db
    .insert(agencyProjectSettings)
    .values({ enabled: true })
    .onConflictDoUpdate({
      target: agencyProjectSettings.id,
      set: { enabled: true },
    });
  const [grant] = await h.db
    .insert(permissionSets)
    .values({ name: "Agency creator", flags: { "project.create": true } })
    .returning();
  assert(grant);
  const creator = await seedUser(h.db, { permissionSetId: grant.id });
  const owner = await seedUser(h.db, { name: "Receiving owner" });
  const [session] = await h.db
    .insert(sessions)
    .values({
      userId: creator.id,
      tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 120_000),
      authMethod: "legacy",
      assurance: "legacy",
    })
    .returning();
  const [org, otherOrg] = await h.db
    .insert(organizations)
    .values([
      { name: "Selected client", ownerId: creator.id, visibilityLevel: "all" },
      { name: "Different client", ownerId: creator.id, visibilityLevel: "all" },
    ])
    .returning();
  const { pipeline, stages } = await seedPipelineWithStages(h.db, ["Production opportunity"]);
  const stage = stages[0];
  assert(session && org && otherOrg && stage);
  const who = { userId: creator.id, sessionId: session.id };
  const shared = { ownerId: creator.id, visibilityLevel: "all" as const, orgId: org.id };
  const dealDefaults = { ...shared, pipelineId: pipeline.id, stageId: stage.id };
  const lookup = (
    kind: AnchorKind,
    query = "",
    selected: { personId?: string; dealId?: string } = {},
  ) =>
    projectAnchorOptions(
      h.db,
      who,
      {
        kind,
        query,
        ownerUserId: owner.id,
        orgId: org.id,
        personId: null,
        dealId: null,
        ...selected,
      },
      signal(),
    );
  async function person(name: string, overrides: Partial<typeof persons.$inferInsert> = {}) {
    const [row] = await h.db
      .insert(persons)
      .values({ ...shared, name, ...overrides })
      .returning();
    assert(row);
    return row;
  }
  async function deal(title: string, overrides: Partial<typeof deals.$inferInsert> = {}) {
    const [row] = await h.db
      .insert(deals)
      .values({ ...dealDefaults, title, ...overrides })
      .returning();
    assert(row);
    return row;
  }
  return {
    h,
    who,
    creator,
    owner,
    org,
    otherOrg,
    pipeline,
    lookup,
    person,
    deal,
    shared,
    dealDefaults,
  };
}
