import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { ERROR_IDS } from "@/constants/errorIds";
import { importBatches } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { getBatch, listRows } from "./batchRead";
import { personRow, regularActorFor, seedBatchWithRows } from "./pipedriveImport.testHelpers";

it("serves diagnostics only for the validated mapping the caller reviewed", async () => {
  await withTestDb(async (db) => {
    const signal = AbortSignal.timeout(10_000);
    const owner = await seedUser(db);
    const other = await seedUser(db);
    const actor = regularActorFor(owner.id);
    const { batchId } = await seedBatchWithRows(db, owner.id, {
      source: "csv",
      target: "person",
      rows: [personRow("1", "Alice")],
    });

    const rows = await listRows(db, actor, batchId, signal, 0);
    expect(rows.ok && rows.value[0]?.mapped?.primary.name).toBe("Alice");
    await db
      .update(importBatches)
      .set({ mappingGeneration: 1, status: "mapping_ready" })
      .where(eq(importBatches.id, batchId));

    const wrongGeneration = { ok: false, error: { id: ERROR_IDS.IMPORT_BAD_STATE } };
    expect(await getBatch(db, actor, batchId, signal, 0)).toMatchObject(wrongGeneration);
    expect(await listRows(db, actor, batchId, signal, 0)).toMatchObject(wrongGeneration);
    expect(await listRows(db, actor, batchId, signal, 1)).toMatchObject(wrongGeneration);
    expect(await getBatch(db, actor, batchId, signal, 1)).toMatchObject({
      ok: true,
      value: { status: "mapping_ready" },
    });
    expect(await listRows(db, regularActorFor(other.id), batchId, signal, 0)).toMatchObject({
      ok: false,
      error: { id: ERROR_IDS.IMPORT_BATCH_NOT_FOUND },
    });

    // History and older clients can still read their own batch without a preview generation.
    expect((await listRows(db, actor, batchId, signal)).ok).toBe(true);
  });
});
