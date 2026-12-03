import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { importBatches, importRows } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { runBatchAsActor } from "./jobRunner";
import { handleValidateJob } from "./validateJob";

it("no-ops on a terminal batch (a stale validate retry must not regress it to ready)", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isAdmin: true });
    const [b] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        status: "completed",
        columnMapping: {
          dedupMode: "skip",
          columns: { Name: { field: "name", isCustom: false, key: "" } },
        },
        createdBy: user.id,
      })
      .returning();

    await handleValidateJob(db, { data: { batchId: b!.id } }, AbortSignal.timeout(5000));

    const [after] = await db.select().from(importBatches).where(eq(importBatches.id, b!.id));
    expect(after?.status).toBe("completed"); // not regressed to "ready"
  });
});

it("validates rows as the batch owner and lands ready", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isAdmin: true });
    const [b] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        status: "mapping_ready",
        totalRows: 2,
        columnMapping: {
          dedupMode: "skip",
          columns: { Name: { field: "name", isCustom: false, key: "" } },
        },
        createdBy: user.id,
      })
      .returning();
    await db.insert(importRows).values([
      { batchId: b!.id, rowNumber: 1, raw: { Name: "A" }, status: "pending" },
      { batchId: b!.id, rowNumber: 2, raw: { Name: "" }, status: "pending" },
    ]);

    await handleValidateJob(db, { data: { batchId: b!.id } }, AbortSignal.timeout(5000));

    const [after] = await db.select().from(importBatches).where(eq(importBatches.id, b!.id));
    expect(after?.status).toBe("ready");
    expect(after?.validRows).toBe(1);
    expect(after?.errorRows).toBe(1);
  });
});

it("a failed validator cannot mark a corrected or already-ready mapping failed", async () => {
  await withTestDb(async (db) => {
    const user = await seedUser(db, { isAdmin: true });
    const [batch] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "c.csv",
        createdBy: user.id,
        status: "mapping_ready",
        mappingGeneration: 2,
      })
      .returning();
    const batchId = batch!.id;
    const signal = AbortSignal.timeout(5000);
    for (const newer of [
      { mappingGeneration: 3, status: "mapping_ready" as const },
      { mappingGeneration: 3, status: "ready" as const },
    ]) {
      const [before] = await db.select().from(importBatches).where(eq(importBatches.id, batchId));
      await expect(
        runBatchAsActor(
          db,
          { data: { batchId, mappingGeneration: before!.mappingGeneration } },
          "validate",
          async () => {
            await db.update(importBatches).set(newer).where(eq(importBatches.id, batchId));
            throw new Error("old validation failed");
          },
          signal,
        ),
      ).rejects.toThrow("old validation failed");
      const [after] = await db.select().from(importBatches).where(eq(importBatches.id, batchId));
      expect(after).toMatchObject(newer);
    }
  });
});
