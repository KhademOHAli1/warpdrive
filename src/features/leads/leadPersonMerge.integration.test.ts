import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { organizations, persons } from "@/db/schema";
import { leads } from "@/db/schema/leads";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { deleteOrg } from "@/features/contacts/deleteOrg";
import { mergePersons } from "@/features/contacts/merge";
import { adminActor } from "@/features/contacts/mergeTestActors";
import type { LeadSession } from "./leadActions";
import { updateLead } from "./leadUpdate";

const signal = () => new AbortController().signal;
function session(userId: string): LeadSession {
  return {
    userId,
    isAdmin: true,
    isActive: true,
    sessionLive: true,
    visibilityGroupIds: [],
    managedUserIds: [],
    primaryVisibilityGroupId: null,
    flags: {},
  };
}
type Db = Parameters<Parameters<typeof withTestDb>[0]>[0];
async function fixture(db: Db, initiallyLinked: boolean) {
  const owner = await seedUser(db);
  const [org] = await db
    .insert(organizations)
    .values({ name: "Acme", ownerId: owner.id, visibilityLevel: "all" })
    .returning();
  if (!org) throw new Error("missing organization");
  const people = await db
    .insert(persons)
    .values([
      { name: "Survivor", ownerId: owner.id, orgId: org.id, visibilityLevel: "all" },
      { name: "Duplicate", ownerId: owner.id, orgId: org.id, visibilityLevel: "all" },
    ])
    .returning();
  if (!people[0] || !people[1]) throw new Error("missing people");
  const [lead] = await db
    .insert(leads)
    .values({
      title: "Existing",
      ownerId: owner.id,
      orgId: org.id,
      personId: initiallyLinked ? people[1].id : null,
      visibilityLevel: "all",
    })
    .returning();
  if (!lead) throw new Error("missing lead");
  return { owner, org, survivor: people[0], duplicate: people[1], lead };
}
async function waitForLockWaiters(db: Db, count: number) {
  let waiting = 0;
  for (let tries = 0; tries < 100 && waiting < count; tries++) {
    const result = await db.execute(
      sql`select count(*)::integer as count from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and wait_event_type = 'Lock'`,
    );
    waiting = Number(result.rows[0]?.count ?? 0);
    if (waiting < count) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(waiting).toBeGreaterThanOrEqual(count);
}

it("repairs an existing direct person merge only when the audit proves the survivor", async () => {
  await withTestDb(async (db) => {
    const { owner, survivor, duplicate, lead } = await fixture(db, true);
    const result = await mergePersons(
      db,
      adminActor(owner.id),
      { survivorId: survivor.id, mergedId: duplicate.id, fieldChoices: {} },
      signal(),
    );
    expect(result.ok).toBe(true);
    const [afterMerge] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(afterMerge?.personId).toBe(duplicate.id); // Existing merge behavior is unchanged.
    const repair = await updateLead(
      db,
      session(owner.id),
      { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: survivor.id },
      signal(),
    );
    expect(repair.ok).toBe(true);
    const [saved] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(saved?.personId).toBe(survivor.id);
  });
});

it("does not repair a deleted person without a matching direct merge audit", async () => {
  await withTestDb(async (db) => {
    const { owner, survivor, duplicate, lead } = await fixture(db, true);
    await db.update(persons).set({ deletedAt: new Date() }).where(eq(persons.id, duplicate.id));
    const result = await updateLead(
      db,
      session(owner.id),
      { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: survivor.id },
      signal(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.id).toBe("E_LEAD_007");
    expect((await db.select().from(leads).where(eq(leads.id, lead.id)))[0]?.personId).toBe(
      duplicate.id,
    );
  });
});

it("holds a proven merge repair when the survivor organization differs or is unknown", async () => {
  await withTestDb(async (db) => {
    const { owner, survivor, duplicate, lead } = await fixture(db, true);
    const merged = await mergePersons(
      db,
      adminActor(owner.id),
      { survivorId: survivor.id, mergedId: duplicate.id, fieldChoices: {} },
      signal(),
    );
    expect(merged.ok).toBe(true);
    const [other] = await db
      .insert(organizations)
      .values({ name: "Other", ownerId: owner.id, visibilityLevel: "all" })
      .returning();
    if (!other) throw new Error("missing organization");
    for (const orgId of [other.id, null]) {
      await db.update(persons).set({ orgId }).where(eq(persons.id, survivor.id));
      const result = await updateLead(
        db,
        session(owner.id),
        { leadId: lead.id, expectedUpdatedAt: lead.updatedAt.toISOString(), personId: survivor.id },
        signal(),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.id).toBe(orgId === null ? "E_CONTACT_001" : "E_LEAD_006");
      expect((await db.select().from(leads).where(eq(leads.id, lead.id)))[0]?.personId).toBe(
        duplicate.id,
      );
    }
  });
});

it.each(["attach", "merge"] as const)(
  "handles concurrent merge and attachment when %s queues first",
  async (first) => {
    await withTestDb(async (db) => {
      const { owner, survivor, duplicate, lead } = await fixture(db, false);
      let attach: ReturnType<typeof updateLead> | undefined;
      let merge: ReturnType<typeof mergePersons> | undefined;
      await db.transaction(async (blocker) => {
        await blocker.execute(sql`select id from persons where id = ${duplicate.id} for update`);
        const startAttach = () => {
          attach = updateLead(
            db,
            session(owner.id),
            {
              leadId: lead.id,
              expectedUpdatedAt: lead.updatedAt.toISOString(),
              personId: duplicate.id,
            },
            signal(),
          );
        };
        const startMerge = () => {
          merge = mergePersons(
            db,
            adminActor(owner.id),
            { survivorId: survivor.id, mergedId: duplicate.id, fieldChoices: {} },
            signal(),
          );
        };
        if (first === "attach") startAttach();
        else startMerge();
        await waitForLockWaiters(db, 1);
        if (first === "attach") startMerge();
        else startAttach();
        await waitForLockWaiters(db, 2);
      });
      if (!attach || !merge) throw new Error("operations did not start");
      const [attached, merged] = await Promise.all([attach, merge]);
      expect(merged.ok).toBe(true);
      const [beforeRepair] = await db.select().from(leads).where(eq(leads.id, lead.id));
      if (!beforeRepair) throw new Error("missing lead");
      if (first === "attach") {
        expect(attached.ok).toBe(true);
        expect(beforeRepair.personId).toBe(duplicate.id);
      } else {
        expect(attached.ok).toBe(false);
        if (!attached.ok) expect(attached.error.id).toBe("E_CONTACT_001");
        expect(beforeRepair.personId).toBeNull();
      }
      const repair = await updateLead(
        db,
        session(owner.id),
        {
          leadId: lead.id,
          expectedUpdatedAt: beforeRepair.updatedAt.toISOString(),
          personId: survivor.id,
        },
        signal(),
      );
      expect(repair.ok).toBe(true);
      expect((await db.select().from(leads).where(eq(leads.id, lead.id)))[0]?.personId).toBe(
        survivor.id,
      );
    });
  },
);

it.each(["attach", "delete"] as const)(
  "serializes organization deletion and attachment when %s queues first",
  async (first) => {
    await withTestDb(async (db) => {
      const { owner, org, survivor, lead } = await fixture(db, false);
      let attach: ReturnType<typeof updateLead> | undefined;
      let deletion: ReturnType<typeof deleteOrg> | undefined;
      await db.transaction(async (blocker) => {
        await blocker.execute(sql`select id from organizations where id = ${org.id} for update`);
        const startAttach = () => {
          attach = updateLead(
            db,
            session(owner.id),
            {
              leadId: lead.id,
              expectedUpdatedAt: lead.updatedAt.toISOString(),
              personId: survivor.id,
            },
            signal(),
          );
        };
        const startDelete = () => {
          deletion = deleteOrg(db, adminActor(owner.id), org.id, signal());
        };
        if (first === "attach") startAttach();
        else startDelete();
        await waitForLockWaiters(db, 1);
        if (first === "attach") startDelete();
        else startAttach();
        await waitForLockWaiters(db, 2);
      });
      if (!attach || !deletion) throw new Error("operations did not start");
      const [attached, deleted] = await Promise.all([attach, deletion]);
      expect(deleted.ok).toBe(true);
      const [saved] = await db.select().from(leads).where(eq(leads.id, lead.id));
      if (first === "attach") {
        // The attach committed while the organization was still active; deletion followed.
        expect(attached.ok).toBe(true);
        expect(saved?.personId).toBe(survivor.id);
      } else {
        expect(attached.ok).toBe(false);
        if (!attached.ok) expect(attached.error.id).toBe("E_CONTACT_001");
        expect(saved?.personId).toBeNull();
      }
    });
  },
);
