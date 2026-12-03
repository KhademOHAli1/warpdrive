import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { importBatches, importRows, persons } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { hydrateActor } from "@/server/hydrateActor";
import { commitBatch } from "./batch";
import { handleCommitJob } from "./commitJob";
import { toImportActor } from "./importActor";
import { getBatchResult } from "./results";

it("no-ops on a non-ready batch (pg-boss retry after terminal/undo)", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isAdmin: true });
    const actor = toImportActor((await hydrateActor(db, user.id, AbortSignal.timeout(5000)))!);
    // Batch already undone (undo deleted its records); a stray commit retry must not re-create.
    const [b] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        status: "undone",
        columnMapping: {
          dedupMode: "skip",
          columns: { Name: { field: "name", isCustom: false, key: "" } },
        },
        createdBy: user.id,
      })
      .returning();
    await db.insert(importRows).values({
      batchId: b!.id,
      rowNumber: 1,
      raw: { Name: "Ghost" },
      mapped: { primary: { name: "Ghost" } },
      status: "valid",
    });

    const r = await commitBatch(db, actor, b!.id, AbortSignal.timeout(5000));
    expect(r.ok && r.value).toMatchObject({ imported: 0 });
    expect(await db.select().from(persons).where(eq(persons.name, "Ghost"))).toHaveLength(0);
    const [after] = await db.select().from(importBatches).where(eq(importBatches.id, b!.id));
    expect(after?.status).toBe("undone"); // claim failed, status untouched
  });
});

it("commits valid rows and reports the exact split", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isAdmin: true });
    const [b] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        status: "ready",
        totalRows: 1,
        validRows: 1,
        columnMapping: {
          dedupMode: "skip",
          columns: { Name: { field: "name", isCustom: false, key: "" } },
        },
        createdBy: user.id,
      })
      .returning();
    await db.insert(importRows).values({
      batchId: b!.id,
      rowNumber: 1,
      raw: { Name: "A" },
      mapped: { primary: { name: "A" } },
      status: "valid",
    });

    await handleCommitJob(db, { data: { batchId: b!.id } }, AbortSignal.timeout(5000));

    const created = await db.select().from(persons).where(eq(persons.name, "A"));
    expect(created).toHaveLength(1);
    const actor = toImportActor((await hydrateActor(db, user.id, AbortSignal.timeout(5000)))!);
    const res = await getBatchResult(db, actor, b!.id, AbortSignal.timeout(5000));
    expect(res.ok && res.value).toMatchObject({ imported: 1, skipped: 0, invalid: 0 });
  });
});

it("a stale commit cannot fail a newer generation or a terminal batch after the owner deactivates", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isActive: false });
    const [batch] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        createdBy: user.id,
        status: "ready",
        mappingGeneration: 2,
      })
      .returning();
    const batchId = batch!.id;
    const read = async () =>
      (await db.select().from(importBatches).where(eq(importBatches.id, batchId)))[0];
    const signal = AbortSignal.timeout(5000);
    await handleCommitJob(db, { data: { batchId } }, signal);
    await handleCommitJob(db, { data: { batchId, mappingGeneration: 1 } }, signal);
    expect(await read()).toMatchObject({ status: "ready", mappingGeneration: 2 });
    const winner = crypto.randomUUID();
    await db
      .update(importBatches)
      .set({ status: "importing", commitJobId: winner })
      .where(eq(importBatches.id, batchId));
    await handleCommitJob(
      db,
      { id: crypto.randomUUID(), data: { batchId, mappingGeneration: 2 } },
      signal,
    );
    expect(await read()).toMatchObject({ status: "importing", commitJobId: winner });
    await db.update(importBatches).set({ status: "partial" }).where(eq(importBatches.id, batchId));
    await handleCommitJob(db, { id: winner, data: { batchId, mappingGeneration: 2 } }, signal);
    expect(await read()).toMatchObject({ status: "partial" });
  });
});

it("retains a partial import when its creator deactivates before a crashed job resumes", async () => {
  await withTestDb(async (db) => {
    const owner = await seedUser(db, { isActive: false });
    const jobId = crypto.randomUUID();
    const [batch] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "recovery.csv",
        createdBy: owner.id,
        status: "importing",
        commitJobId: jobId,
        mappingGeneration: 2,
      })
      .returning();
    const batchId = batch!.id;
    const entityId = crypto.randomUUID();
    await db.insert(importRows).values([
      {
        batchId,
        rowNumber: 1,
        raw: { Name: "Existing" },
        status: "imported",
        createdEntityId: entityId,
      },
      { batchId, rowNumber: 2, raw: { Name: "Unprocessed" }, status: "valid" },
    ]);
    await handleCommitJob(
      db,
      { id: jobId, data: { batchId, mappingGeneration: 2 } },
      AbortSignal.timeout(5000),
    );
    const [after] = await db.select().from(importBatches).where(eq(importBatches.id, batchId));
    expect(after).toMatchObject({ status: "partial", importedRows: 1, commitJobId: jobId });
    const rows = await db
      .select()
      .from(importRows)
      .where(eq(importRows.batchId, batchId))
      .orderBy(importRows.rowNumber);
    expect(rows.map((row) => [row.status, row.createdEntityId])).toEqual([
      ["imported", entityId],
      ["valid", null],
    ]);
  });
});
