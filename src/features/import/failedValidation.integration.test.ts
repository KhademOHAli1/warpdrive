import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { ERROR_IDS } from "@/constants/errorIds";
import { importBatches, importRows } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { commitBatch, createBatch, setMapping, validateBatch } from "./batch";
import { runBatchAsActor } from "./jobRunner";
import { adminActorFor } from "./pipedriveImport.testHelpers";
import { requestCommit } from "./requestCommit";

const mapping = (header: string) => ({
  columns: { [header]: { field: "name", key: "", isCustom: false } },
});
const badState = { ok: false, error: { id: ERROR_IDS.IMPORT_BAD_STATE } };

it("corrects a failed validation on the same batch, revalidates the new generation, and locks a failed commit", async () => {
  await withTestDb(async (db) => {
    const signal = AbortSignal.timeout(10_000);
    const actor = adminActorFor((await seedUser(db, { isAdmin: true })).id);
    const rows = [{ Name: "", Corrected: "Jo" }];
    const batch = await createBatch(
      db,
      actor,
      { filename: "people.csv", targetEntity: "person", rows },
      signal,
    );
    if (!batch.ok) throw batch.error;
    const { batchId } = batch.value;
    const state = async () =>
      (await db.select().from(importBatches).where(eq(importBatches.id, batchId)))[0];
    const save = (name: string, generation: number) =>
      setMapping(db, actor, batchId, mapping(name), signal, { expectedGeneration: generation });
    expect((await save("Name", 0)).ok).toBe(true);
    await expect(
      runBatchAsActor(
        db,
        { data: { batchId, mappingGeneration: 1 } },
        "validate",
        async () => {
          throw new Error("validation interrupted");
        },
        signal,
      ),
    ).rejects.toThrow("validation interrupted");
    expect(await state()).toMatchObject({
      status: "failed",
      commitJobId: null,
      mappingGeneration: 1,
    });
    const enqueue = vi.fn(async () => {});
    expect(await requestCommit(db, actor, batchId, 1, signal, enqueue)).toMatchObject(badState);
    expect(enqueue).not.toHaveBeenCalled();
    expect(await save("Corrected", 0)).toMatchObject(badState);
    expect(await save("Corrected", 1)).toMatchObject({
      ok: true,
      value: { batchId, mappingGeneration: 2 },
    });
    await validateBatch(db, actor, batchId, signal, 1);
    expect(await state()).toMatchObject({ status: "validating", validRows: 0, errorRows: 0 });
    expect(await validateBatch(db, actor, batchId, signal, 2)).toMatchObject({
      ok: true,
      value: { valid: 1, invalid: 0 },
    });
    expect(
      (await db.select().from(importRows).where(eq(importRows.batchId, batchId)))[0],
    ).toMatchObject({ raw: rows[0], status: "valid" });
    // The failed result of an actual commit (including an in-process caller) stays closed to remapping.
    expect((await save("Name", 2)).ok).toBe(true);
    expect(await validateBatch(db, actor, batchId, signal, 3)).toMatchObject({
      ok: true,
      value: { valid: 0, invalid: 1 },
    });
    await commitBatch(db, actor, batchId, signal, 3);
    expect(await state()).toMatchObject({
      status: "failed",
      commitJobId: batchId,
      mappingGeneration: 3,
    });
    expect(await save("Corrected", 3)).toMatchObject(badState);
    // A migrated failure without an owner marker might have been a legacy commit.
    await db
      .update(importBatches)
      .set({ mappingGeneration: 0, commitJobId: null })
      .where(eq(importBatches.id, batchId));
    expect(await save("Corrected", 0)).toMatchObject(badState);
  });
});
