import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deals, organizations, persons } from "@/db/schema";
import { leads } from "@/db/schema/leads";
import { withTestDb } from "@/db/testing";
import { seedPipelineWithStages, seedUser } from "@/db/testing/factories";
import type { LeadSession } from "./leadActions";
import { getLeadById } from "./leadRepo";
import { updateLead } from "./leadUpdate";

type Db = Parameters<Parameters<typeof withTestDb>[0]>[0];
const signal = () => new AbortController().signal;
function session(
  userId: string,
  isAdmin = true,
  flags: Record<string, boolean> = { "deal.edit_own": true },
): LeadSession {
  return {
    userId,
    isAdmin,
    isActive: true,
    sessionLive: true,
    visibilityGroupIds: [],
    managedUserIds: [],
    primaryVisibilityGroupId: null,
    flags,
  };
}
async function fixture(db: Db) {
  const owner = await seedUser(db);
  const [org] = await db
    .insert(organizations)
    .values({ name: "Acme", ownerId: owner.id, visibilityLevel: "all" })
    .returning();
  if (!org) throw new Error("missing organization");
  const [person] = await db
    .insert(persons)
    .values({ name: "Test Buyer", ownerId: owner.id, orgId: org.id, visibilityLevel: "all" })
    .returning();
  const [lead] = await db
    .insert(leads)
    .values({ title: "Existing", ownerId: owner.id, orgId: org.id, visibilityLevel: "all" })
    .returning();
  if (!person || !lead) throw new Error("missing fixture");
  return { owner, org, person, lead };
}

describe("attaching an existing person to a lead", () => {
  it("links an existing person and resolves their name without creating records", async () => {
    await withTestDb(async (db) => {
      const { owner, org, person, lead } = await fixture(db);
      const result = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: person.id },
        signal(),
      );
      expect(result.ok).toBe(true);
      const [saved] = await db.select().from(leads).where(eq(leads.id, lead.id));
      expect(saved).toMatchObject({ personId: person.id, orgId: org.id });
      expect(await db.select().from(leads)).toHaveLength(1);
      expect(await db.select().from(persons)).toHaveLength(1);
      expect(await getLeadById(db, session(owner.id), lead.id, signal())).toMatchObject({
        personId: person.id,
        personName: "Test Buyer",
        orgId: org.id,
      });
    });
  });
  it("rejects missing and deleted people without distinguishing them", async () => {
    await withTestDb(async (db) => {
      const { owner, person, lead } = await fixture(db);
      await db.update(persons).set({ deletedAt: new Date() }).where(eq(persons.id, person.id));
      for (const personId of [person.id, randomUUID()]) {
        const result = await updateLead(
          db,
          session(owner.id),
          { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId },
          signal(),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.id).toBe("E_CONTACT_001");
      }
    });
  });
  it("rejects a different known organization", async () => {
    await withTestDb(async (db) => {
      const { owner, person, lead } = await fixture(db);
      const [other] = await db
        .insert(organizations)
        .values({ name: "Other", ownerId: owner.id, visibilityLevel: "all" })
        .returning();
      if (!other) throw new Error("missing org");
      await db.update(persons).set({ orgId: other.id }).where(eq(persons.id, person.id));
      const result = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: person.id },
        signal(),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.id).toBe("E_LEAD_006");
    });
  });
  it("never replaces an existing person or accepts an old version", async () => {
    await withTestDb(async (db) => {
      const { owner, org, person, lead } = await fixture(db);
      const [existing] = await db
        .insert(persons)
        .values({
          name: "Existing Buyer",
          ownerId: owner.id,
          orgId: org.id,
          visibilityLevel: "all",
        })
        .returning();
      if (!existing) throw new Error("missing person");
      await db
        .update(leads)
        .set({ personId: existing.id, updatedAt: lead.updatedAt })
        .where(eq(leads.id, lead.id));
      for (const expectedUpdatedAt of [lead.updatedAt.toISOString(), "2000-01-01T00:00:00.000Z"]) {
        const result = await updateLead(
          db,
          session(owner.id),
          { leadId: lead.id, expectedUpdatedAt, personId: person.id },
          signal(),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.id).toBe("E_LEAD_007");
      }
      const [saved] = await db.select().from(leads).where(eq(leads.id, lead.id));
      expect(saved?.personId).toBe(existing.id);
    });
  });
  it("denies regular editors equally for unlinked and hidden-linked leads", async () => {
    await withTestDb(async (db) => {
      const { owner, org, person, lead } = await fixture(db);
      const other = await seedUser(db);
      const [hidden] = await db
        .insert(persons)
        .values({ name: "Hidden", ownerId: other.id, orgId: org.id, visibilityLevel: "owner" })
        .returning();
      const [linked] = await db
        .insert(leads)
        .values({
          title: "Linked",
          ownerId: owner.id,
          orgId: org.id,
          personId: hidden?.id,
          visibilityLevel: "all",
        })
        .returning();
      if (!hidden || !linked) throw new Error("missing fixture");
      for (const row of [lead, linked]) {
        const read = await getLeadById(db, session(owner.id, false), row.id, signal());
        expect(read?.personId).toBeNull();
        const result = await updateLead(
          db,
          session(owner.id, false),
          { leadId: row.id, expectedUpdatedAt: row.updatedAt.toISOString(), personId: person.id },
          signal(),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.id).toBe("E_PERM_001");
      }
    });
  });
  it("treats a missing lead organization and a deleted/redacted one identically", async () => {
    await withTestDb(async (db) => {
      const { owner, person } = await fixture(db);
      const [deletedOrg] = await db
        .insert(organizations)
        .values({
          name: "Deleted",
          ownerId: owner.id,
          visibilityLevel: "all",
          deletedAt: new Date(),
        })
        .returning();
      if (!deletedOrg) throw new Error("missing organization");
      const rows = await db
        .insert(leads)
        .values([
          { title: "No org", ownerId: owner.id, visibilityLevel: "all" },
          { title: "Deleted org", ownerId: owner.id, orgId: deletedOrg.id, visibilityLevel: "all" },
        ])
        .returning();
      for (const row of rows) {
        expect((await getLeadById(db, session(owner.id), row.id, signal()))?.orgId).toBeNull();
        const result = await updateLead(
          db,
          session(owner.id),
          { leadId: row.id, expectedUpdatedAt: row.updatedAt.toISOString(), personId: person.id },
          signal(),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.id).toBe("E_CONTACT_001");
      }
    });
  });

  it("does not distinguish a hidden organization from an absent organization for regular editors", async () => {
    await withTestDb(async (db) => {
      const { owner, person } = await fixture(db);
      const other = await seedUser(db);
      const [hidden] = await db
        .insert(organizations)
        .values({ name: "Hidden", ownerId: other.id, visibilityLevel: "owner" })
        .returning();
      if (!hidden) throw new Error("missing organization");
      const rows = await db
        .insert(leads)
        .values([
          { title: "No org", ownerId: owner.id, visibilityLevel: "all" },
          { title: "Hidden org", ownerId: owner.id, orgId: hidden.id, visibilityLevel: "all" },
        ])
        .returning();
      for (const row of rows) {
        expect(
          (await getLeadById(db, session(owner.id, false), row.id, signal()))?.orgId,
        ).toBeNull();
        const result = await updateLead(
          db,
          session(owner.id, false),
          { leadId: row.id, expectedUpdatedAt: row.updatedAt.toISOString(), personId: person.id },
          signal(),
        );
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.id).toBe("E_PERM_001");
          expect(JSON.stringify(result.error)).not.toContain(hidden.id);
        }
      }
    });
  });
  it("rejects unknown person organization, stale unlinked versions, and converted leads", async () => {
    await withTestDb(async (db) => {
      const { owner, person, lead } = await fixture(db);
      await db.update(persons).set({ orgId: null }).where(eq(persons.id, person.id));
      const missingOrg = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: person.id },
        signal(),
      );
      expect(missingOrg.ok).toBe(false);
      if (!missingOrg.ok) expect(missingOrg.error.id).toBe("E_CONTACT_001");
      const [storedLead] = await db.select().from(leads).where(eq(leads.id, lead.id));
      if (storedLead === undefined || storedLead.orgId === null)
        throw new Error("missing organization");
      await db.update(persons).set({ orgId: storedLead.orgId }).where(eq(persons.id, person.id));
      const stale = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: "2000-01-01T00:00:00.000Z", personId: person.id },
        signal(),
      );
      expect(stale.ok).toBe(false);
      if (!stale.ok) expect(stale.error.id).toBe("E_LEAD_007");
      const pipeline = await seedPipelineWithStages(db, ["Open"]);
      const [deal] = await db
        .insert(deals)
        .values({
          title: "Converted",
          ownerId: owner.id,
          visibilityLevel: "all",
          pipelineId: pipeline.pipeline.id,
          stageId: pipeline.stages[0]!.id,
        })
        .returning();
      if (!deal) throw new Error("missing deal");
      await db
        .update(leads)
        .set({ convertedDealId: deal.id, updatedAt: lead.updatedAt })
        .where(eq(leads.id, lead.id));
      const converted = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: person.id },
        signal(),
      );
      expect(converted.ok).toBe(false);
      if (!converted.ok) expect(converted.error.id).toBe("E_LEAD_006");
      expect((await db.select().from(leads).where(eq(leads.id, lead.id)))[0]?.personId).toBeNull();
      expect((await db.select().from(deals).where(eq(deals.id, deal.id)))[0]?.personId).toBeNull();
    });
  });
  it("advances CAS even for rapid writes and rejects a reused version", async () => {
    await withTestDb(async (db) => {
      const { owner, lead } = await fixture(db);
      // Pin the stored version to the future to force the same-millisecond collision case.
      const future = new Date(Date.now() + 60000);
      await db.update(leads).set({ updatedAt: future }).where(eq(leads.id, lead.id));
      const input = { leadId: lead.id, expectedUpdatedAt: future.toISOString() };
      const first = await updateLead(db, session(owner.id), { ...input, title: "First" }, signal());
      expect(first.ok).toBe(true);
      const second = await updateLead(
        db,
        session(owner.id),
        { ...input, title: "Stale" },
        signal(),
      );
      expect(second.ok).toBe(false);
      if (!second.ok) expect(second.error.id).toBe("E_LEAD_007");
      expect((await db.select().from(leads).where(eq(leads.id, lead.id)))[0]?.title).toBe("First");
    });
  });
});
