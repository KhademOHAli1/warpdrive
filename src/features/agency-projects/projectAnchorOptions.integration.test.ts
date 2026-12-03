import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  agencyProjectSettings,
  deals,
  organizations,
  persons,
  pipelines,
  sessions,
  users,
  visibilityGroupMembers,
  visibilityGroups,
} from "@/db/schema";
import { createNativeProjectRepository } from "./nativeProject";
import { projectWorkspace } from "./nativeViews";
import { success } from "./persistence/projectRepository.test-support";
import { anchorFixture, signal } from "./projectAnchorOptions.test-helpers";

const unavailable = { ok: false, error: "project_unavailable" };

test.each(["person", "deal"] as const)(
  "%s options intersect the creator and owner's access before sorting and limiting",
  async (kind) => {
    const f = await anchorFixture();
    const candidates = Array.from({ length: 108 }, (_, i) => ({
      id: randomUUID(),
      // Two sets that only one party can see sort before all 54 shared choices.
      label: i < 54 ? "A private" : i % 2 === 0 ? "B shared" : "C shared",
      ownerId: i % 2 === 0 ? f.creator.id : f.owner.id,
      visibilityLevel: i < 54 ? ("owner" as const) : ("all" as const),
    }));
    if (kind === "person") {
      await f.h.db
        .insert(persons)
        .values(candidates.map(({ label, ...row }) => ({ ...f.shared, ...row, name: label })));
    } else {
      await f.h.db
        .insert(deals)
        .values(
          candidates.map(({ label, ...row }) => ({ ...f.dealDefaults, ...row, title: label })),
        );
    }
    const expected = candidates
      .slice(54)
      .map(({ id, label }) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
      .slice(0, 50);
    expect(success(await f.lookup(kind))).toEqual(expected);
    expect(success(await f.lookup(kind))).toEqual(expected);
  },
);

test.each(["person", "deal"] as const)(
  "%s queries match literal percent, underscore and backslash",
  async (kind) => {
    const f = await anchorFixture();
    const add = kind === "person" ? f.person : f.deal;
    for (const suffix of ["%", "_", "\\", "X"]) await add(`Mixed${suffix}case`);
    for (const token of ["%", "_", "\\"]) {
      const result = success(await f.lookup(kind, `MIXED${token}`));
      expect(result.map((r) => r.label)).toEqual([`Mixed${token}case`]);
    }
  },
);

test("non-null CRM links constrain both pickers while a blank CRM relation remains compatible", async () => {
  const f = await anchorFixture();
  const person = await f.person("Matching contact");
  const other = await f.person("Another contact");
  const noOrg = await f.person("No organization", { orgId: null });
  await f.person("Different organization", { orgId: f.otherOrg.id });
  const attached = await f.deal("Matched", { personId: person.id });
  const open = await f.deal("Unassigned", { orgId: null, personId: null });
  await f.deal("Other contact", { personId: other.id });
  await f.deal("Foreign organization", { orgId: f.otherOrg.id });
  expect(success(await f.lookup("person")).map((r) => r.id)).toEqual([
    other.id,
    person.id,
    noOrg.id,
  ]);
  expect(success(await f.lookup("person", "", { dealId: attached.id }))).toEqual([
    { id: person.id, label: person.name },
  ]);
  expect(success(await f.lookup("deal", "", { personId: person.id }))).toEqual([
    { id: attached.id, label: attached.title },
    { id: open.id, label: open.title },
  ]);
  expect(await f.lookup("person", "", { dealId: attached.id, personId: other.id })).toEqual(
    unavailable,
  );
  expect(await f.lookup("deal", "", { dealId: attached.id, personId: other.id })).toEqual(
    unavailable,
  );
});

test("soft-deleted records and archived pipelines disappear, and a retained unavailable selection stops disclosure", async () => {
  const f = await anchorFixture();
  const current = await f.person("Current");
  const trashed = await f.person("Removed", { deletedAt: new Date() });
  const deal = await f.deal("Current opportunity");
  const removedDeal = await f.deal("Removed opportunity", { deletedAt: new Date() });
  expect(success(await f.lookup("person"))).toEqual([{ id: current.id, label: current.name }]);
  expect(success(await f.lookup("deal"))).toEqual([{ id: deal.id, label: deal.title }]);
  expect(await f.lookup("deal", "", { personId: trashed.id })).toEqual(unavailable);
  expect(await f.lookup("person", "", { dealId: removedDeal.id })).toEqual(unavailable);
  await f.h.db.update(pipelines).set({ isArchived: true }).where(eq(pipelines.id, f.pipeline.id));
  expect(success(await f.lookup("deal"))).toEqual([]);
  expect(await f.lookup("person", "", { dealId: deal.id })).toEqual(unavailable);
});

test("both pickers withhold labels after grants, owner eligibility, client access or the session changes", async () => {
  const f = await anchorFixture();
  const contact = await f.person("Visible contact");
  const deal = await f.deal("Visible opportunity");
  const verify = async (available: boolean) => {
    expect(await f.lookup("person")).toEqual(
      available ? { ok: true, value: [{ id: contact.id, label: contact.name }] } : unavailable,
    );
    expect(await f.lookup("deal")).toEqual(
      available ? { ok: true, value: [{ id: deal.id, label: deal.title }] } : unavailable,
    );
  };
  await verify(true);
  await f.h.db.update(users).set({ isActive: false }).where(eq(users.id, f.owner.id));
  await verify(false);
  await f.h.db
    .update(users)
    .set({ isActive: true, invitedAt: new Date() })
    .where(eq(users.id, f.owner.id));
  await verify(false);
  await f.h.db.update(users).set({ invitedAt: null }).where(eq(users.id, f.owner.id));
  await f.h.db
    .update(organizations)
    .set({ visibilityLevel: "owner" })
    .where(eq(organizations.id, f.org.id));
  await verify(false);
  await f.h.db
    .update(organizations)
    .set({ visibilityLevel: "all" })
    .where(eq(organizations.id, f.org.id));
  await f.h.db.update(users).set({ permissionSetId: null }).where(eq(users.id, f.creator.id));
  await verify(false);
  await f.h.db
    .update(users)
    .set({ permissionSetId: f.creator.permissionSetId })
    .where(eq(users.id, f.creator.id));
  await f.h.db.update(agencyProjectSettings).set({ enabled: false });
  await verify(false);
  await f.h.db.update(agencyProjectSettings).set({ enabled: true });
  await verify(true);
  await f.h.db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.id, f.who.sessionId));
  await verify(false);
});

test("a pipeline must be visible to both people, including after an option was selected", async () => {
  const f = await anchorFixture();
  const person = await f.person("Selected person");
  const original = await f.deal("Selected opportunity", { personId: person.id });
  const [picked] = success(await f.lookup("deal", "", { personId: person.id }));
  assert(picked);
  const [restricted] = await f.h.db
    .insert(visibilityGroups)
    .values({ name: "Restricted pipeline" })
    .returning();
  assert(restricted);
  await f.h.db
    .insert(visibilityGroupMembers)
    .values({ groupId: restricted.id, userId: f.creator.id });
  await f.h.db
    .update(pipelines)
    .set({ visibilityGroupId: restricted.id })
    .where(eq(pipelines.id, f.pipeline.id));
  expect(success(await f.lookup("deal", "", { personId: person.id }))).toEqual([]);
  expect(await f.lookup("person", "", { dealId: picked.id })).toEqual(unavailable);

  const input = {
    title: "Stale selection",
    intentId: randomUUID(),
    personId: person.id,
    dealId: picked.id,
    orgId: f.org.id,
    ownerUserId: f.owner.id,
  };
  const repository = createNativeProjectRepository(f.h.db, f.who);
  expect(await repository.create(input, signal())).toEqual(unavailable);
  const counts = await f.h.pool.query(`
    SELECT (SELECT count(*)::int FROM agency_projects) AS projects,
      (SELECT count(*)::int FROM agency_project_members) AS members,
      (SELECT count(*)::int FROM agency_project_history) AS history,
      (SELECT count(*)::int FROM agency_project_requests) AS requests
  `);
  expect(counts.rows).toEqual([{ projects: 0, members: 0, history: 0, requests: 0 }]);
  expect(await f.h.db.select().from(deals).where(eq(deals.id, original.id))).toEqual([original]);
  await f.h.db
    .insert(visibilityGroupMembers)
    .values({ groupId: restricted.id, userId: f.owner.id });
  expect(success(await f.lookup("deal", "", { personId: person.id }))).toEqual([picked]);
});

test.each(["won", "lost"] as const)(
  "creates, reads and replays a project with exact authorized CRM UUIDs, preserving the whole %s deal",
  async (status) => {
    const f = await anchorFixture();
    const person = await f.person("Selected contact");
    const closedAt = new Date("2026-03-10T12:15:16.123Z");
    const terminal = await f.deal("Terminal opportunity", {
      personId: person.id,
      status,
      value: "38000.50",
      currency: "EUR",
      wonTime: status === "won" ? closedAt : null,
      lostTime: status === "lost" ? closedAt : null,
      lostReason: status === "lost" ? "Decision deferred" : null,
    });
    const [contactChoice] = success(await f.lookup("person", "Selected"));
    assert(contactChoice);
    const [dealChoice] = success(
      await f.lookup("deal", "Terminal", { personId: contactChoice.id }),
    );
    assert(dealChoice);
    const input = {
      intentId: randomUUID(),
      title: "Delivery",
      ownerUserId: f.owner.id,
      orgId: f.org.id,
      personId: contactChoice.id,
      dealId: dealChoice.id,
    };
    const repository = createNativeProjectRepository(f.h.db, f.who);
    const receipt = success(await repository.create(input, signal()));
    expect(success(await repository.create(input, signal()))).toEqual(receipt);
    const workspace = success(await projectWorkspace(f.h.db, f.who, receipt.projectId, signal()));
    expect(workspace.project).toMatchObject({
      ownerUserId: f.owner.id,
      orgId: f.org.id,
      personId: person.id,
      dealId: terminal.id,
      state: "planned",
      revision: 0,
    });
    expect(workspace.contextLabel).toBe(
      "Terminal opportunity / Selected contact / Selected client",
    );
    expect(await f.h.db.select().from(deals).where(eq(deals.id, terminal.id))).toEqual([terminal]);
  },
);
