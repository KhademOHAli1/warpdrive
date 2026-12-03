import { eq, sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches, importRows, persons } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { commitBatch, setMapping, validateBatch } from "./batch";
import { adminActorFor, regularActorFor } from "./pipedriveImport.testHelpers";
import { requestCommit } from "./requestCommit";

const signal = () => AbortSignal.timeout(10_000);
const mapping = (header: string) => ({
  columns: { [header]: { field: "name", key: "", isCustom: false } },
});
const badState = { ok: false, error: { id: ERROR_IDS.IMPORT_BAD_STATE } };

async function prepared(db: Db, legacy = false) {
  const owner = await seedUser(db);
  const actor = adminActorFor(owner.id);
  const headers = ["Old", "New"];
  const raw = [
    { Old: "Obsolete name", New: "" },
    { Old: "", New: "Corrected name" },
  ];
  const [batch] = await db
    .insert(importBatches)
    .values({
      targetEntity: "person",
      filename: "people.csv",
      status: "mapping_ready",
      createdBy: owner.id,
      headers,
      previewRows: raw,
      totalRows: raw.length,
    })
    .returning();
  if (!batch) throw new Error("Missing test batch");
  const id = batch.id;
  await db
    .insert(importRows)
    .values(raw.map((row, i) => ({ batchId: id, rowNumber: i + 1, raw: row })));
  const save = (header: string, generation: number) =>
    setMapping(db, actor, id, mapping(header), signal(), { expectedGeneration: generation });
  if (legacy) await setMapping(db, actor, id, mapping("Old"), signal());
  else await save("Old", 0);
  expect(await validateBatch(db, actor, id, signal(), legacy ? 0 : 1)).toEqual({
    ok: true,
    value: { valid: 1, invalid: 1 },
  });
  const state = async () =>
    (await db.select().from(importBatches).where(eq(importBatches.id, id)))[0];
  const rows = () =>
    db.select().from(importRows).where(eq(importRows.batchId, id)).orderBy(importRows.rowNumber);
  return { id, actor, save, state, rows, raw };
}

it("resets every row and diagnostic, preserves raw inputs and commits only the revalidated values", async () => {
  await withTestDb(async (db) => {
    const f = await prepared(db);
    const before = await f.rows();
    expect(before.map((row) => row.status)).toEqual(["valid", "invalid"]);
    await db
      .update(importRows)
      .set({ warnings: [{ field: "name", message: "old warning" }] })
      .where(eq(importRows.batchId, f.id));
    expect(await f.save("New", 1)).toEqual({
      ok: true,
      value: { batchId: f.id, mappingGeneration: 2 },
    });
    expect(await f.state()).toMatchObject({
      status: "validating",
      mappingGeneration: 2,
      totalRows: 2,
      errorRows: 0,
      validRows: 0,
      processedRows: 0,
      importedRows: 0,
      headers: ["Old", "New"],
      previewRows: f.raw,
    });
    const reset = await f.rows();
    expect(reset.map((row) => [row.id, row.raw])).toEqual(before.map((row) => [row.id, row.raw]));
    for (const row of reset)
      expect(row).toMatchObject({
        status: "pending",
        mapped: null,
        errors: [],
        warnings: [],
        claimedAt: null,
      });
    expect(await f.save("New", 1)).toEqual({
      ok: true,
      value: { batchId: f.id, mappingGeneration: 2 },
    });
    expect(await f.save("Old", 1)).toMatchObject(badState);
    const enqueue = vi.fn(async () => {});
    expect(await requestCommit(db, f.actor, f.id, 2, signal(), enqueue)).toMatchObject(badState);
    await validateBatch(db, f.actor, f.id, signal(), 1);
    await commitBatch(db, f.actor, f.id, signal(), 1);
    expect(await f.rows()).toEqual(reset);
    expect(await validateBatch(db, f.actor, f.id, signal(), 2)).toEqual({
      ok: true,
      value: { valid: 1, invalid: 1 },
    });
    expect((await f.rows()).map((row) => row.status)).toEqual(["invalid", "valid"]);
    await commitBatch(db, f.actor, f.id, signal(), 1);
    expect(await f.state()).toMatchObject({ status: "ready", mappingGeneration: 2 });
    expect(await db.select({ id: persons.id }).from(persons)).toEqual([]);
    expect(await requestCommit(db, f.actor, f.id, 1, signal(), enqueue)).toMatchObject(badState);
    expect((await requestCommit(db, f.actor, f.id, 2, signal(), enqueue)).ok).toBe(true);
    expect((await requestCommit(db, f.actor, f.id, 2, signal(), enqueue)).ok).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);
    await commitBatch(db, f.actor, f.id, signal(), 2);
    await commitBatch(db, f.actor, f.id, signal(), 2);
    await validateBatch(db, f.actor, f.id, signal(), 2);
    expect(await db.select({ name: persons.name }).from(persons)).toEqual([
      { name: "Corrected name" },
    ]);
    expect(await f.state()).toMatchObject({ status: "partial", mappingGeneration: 2 });
  });
});

it("rolls back both mapping and commit claims when enqueue fails; rejects non-owners and unversioned correction", async () => {
  await withTestDb(async (db) => {
    const f = await prepared(db);
    const before = await f.rows();
    const failing = vi.fn(() => Promise.reject(new Error("queue down")));
    const outsider = regularActorFor((await seedUser(db)).id);
    const updated = (actor: typeof f.actor) =>
      setMapping(db, actor, f.id, mapping("New"), signal(), {
        expectedGeneration: 1,
        enqueueValidation: failing,
      });
    expect(await updated(outsider)).toMatchObject({
      ok: false,
      error: { id: ERROR_IDS.IMPORT_BATCH_NOT_FOUND },
    });
    expect(await requestCommit(db, outsider, f.id, 1, signal(), failing)).toMatchObject({
      ok: false,
      error: { id: ERROR_IDS.IMPORT_BATCH_NOT_FOUND },
    });
    expect(failing).not.toHaveBeenCalled();
    expect(await setMapping(db, f.actor, f.id, mapping("New"), signal())).toMatchObject(badState);
    await expect(updated(f.actor)).rejects.toThrow("queue down");
    await expect(requestCommit(db, f.actor, f.id, 1, signal(), failing)).rejects.toThrow(
      "queue down",
    );
    expect(await f.state()).toMatchObject({
      status: "ready",
      mappingGeneration: 1,
      validRows: 1,
      errorRows: 1,
    });
    expect(await f.rows()).toEqual(before);
    expect((await f.save("New", 1)).ok).toBe(true);
  });
});

// Pause an actual transaction after it has claimed the batch. Observe the competing
// connection blocked by PostgreSQL before opening the gate, so both winner orders are tested.
function heldEnqueue() {
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    started,
    release,
    enqueue: async () => {
      entered();
      await wait;
    },
  };
}

async function untilBlocked(db: Db) {
  await vi.waitFor(
    async () => {
      const blocked =
        await db.execute(sql`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
       AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND state='active'`);
      expect(blocked.rows.length).toBeGreaterThan(0);
    },
    { timeout: 3000, interval: 10 },
  );
}

it.each(["mapping", "commit"] as const)(
  "serializes remap and commit when %s locks the batch first",
  async (winner) => {
    await withTestDb(async (db) => {
      const f = await prepared(db);
      const gate = heldEnqueue();
      const loserEnqueue = vi.fn(async () => {});
      const save = (enqueue: () => Promise<void>) =>
        setMapping(db, f.actor, f.id, mapping("New"), signal(), {
          expectedGeneration: 1,
          enqueueValidation: enqueue,
        });
      const commit = (enqueue: () => Promise<void>) =>
        requestCommit(db, f.actor, f.id, 1, signal(), enqueue);
      const first = winner === "mapping" ? save : commit;
      const second = winner === "mapping" ? commit : save;
      const won = first(gate.enqueue);
      await Promise.race([
        gate.started,
        won.then(() => {
          throw new Error("winner did not enqueue");
        }),
      ]);
      const lost = second(loserEnqueue);
      try {
        await untilBlocked(db);
      } finally {
        gate.release();
        await Promise.all([won, lost]);
      }
      expect((await won).ok).toBe(true);
      expect(await lost).toMatchObject(badState);
      expect(loserEnqueue).not.toHaveBeenCalled();
      expect(await f.state()).toMatchObject(
        winner === "mapping"
          ? { status: "validating", mappingGeneration: 2 }
          : { status: "importing", mappingGeneration: 1 },
      );
    });
  },
);

it("binds a migrated generation-zero commit to one actual job through overlap and retry", async () => {
  await withTestDb(async (db) => {
    const f = await prepared(db, true);
    const firstJob = crypto.randomUUID();
    const competingJob = crypto.randomUUID();
    const gate = heldEnqueue();
    const holding = db.transaction(async (tx) => {
      await tx
        .select({ id: importRows.id })
        .from(importRows)
        .where(eq(importRows.batchId, f.id))
        .for("update");
      await gate.enqueue();
    });
    await gate.started;
    const committing = commitBatch(db, f.actor, f.id, signal(), 0, firstJob);
    try {
      await vi.waitFor(
        async () =>
          expect(await f.state()).toMatchObject({ status: "importing", commitJobId: firstJob }),
        { timeout: 3000 },
      );
      expect(await commitBatch(db, f.actor, f.id, signal(), 0, competingJob)).toEqual({
        ok: true,
        value: { imported: 0, skipped: 0, invalid: 0 },
      });
      expect(await f.state()).toMatchObject({ status: "importing", commitJobId: firstJob });
    } finally {
      gate.release();
      await Promise.all([holding, committing]);
    }
    await commitBatch(db, f.actor, f.id, signal(), 0, firstJob);
    await commitBatch(db, f.actor, f.id, signal(), 0, competingJob);
    expect(await f.state()).toMatchObject({ status: "partial", commitJobId: firstJob });
    expect(await db.select({ name: persons.name }).from(persons)).toEqual([
      { name: "Obsolete name" },
    ]);
  });
});

it("protects the original row and undo references after a stale legacy prepare restored mapping_ready", async () => {
  await withTestDb(async (db) => {
    const f = await prepared(db, true);
    expect((await commitBatch(db, f.actor, f.id, signal())).ok).toBe(true);
    const before = await f.rows();
    expect(before.some((row) => row.status === "imported" && row.createdEntityId !== null)).toBe(
      true,
    );
    // Remove the cached counter too: the durable row remains the source of truth.
    await db
      .update(importBatches)
      .set({ status: "mapping_ready", importedRows: 0 })
      .where(eq(importBatches.id, f.id));
    expect(await f.save("New", 0)).toMatchObject(badState);
    expect(await f.rows()).toEqual(before);
  });
});
