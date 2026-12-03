import { expect, it } from "vitest";
import { importBatches, importRows } from "@/db/schema";
import { withTestDb } from "@/db/testing";
import { seedUser } from "@/db/testing/factories";
import { hydrateActor } from "@/server/hydrateActor";
import { toImportActor } from "./importActor";
import { getBatchResult, listBatches } from "./results";

it("lists only the actor's own batches, newest first", async () => {
  await withTestDb(async (db) => {
    const me = await seedUser(db, {});
    const other = await seedUser(db, {});
    // Explicit createdAt so the newest-first ordering is deterministic (a single multi-row
    // insert would stamp identical timestamps).
    await db.insert(importBatches).values([
      {
        targetEntity: "person",
        filename: "mine1.csv",
        status: "completed",
        createdBy: me.id,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        targetEntity: "deal",
        filename: "mine2.csv",
        status: "partial",
        createdBy: me.id,
        createdAt: new Date("2026-02-01T00:00:00Z"),
      },
      {
        targetEntity: "person",
        filename: "theirs.csv",
        status: "completed",
        createdBy: other.id,
        createdAt: new Date("2026-03-01T00:00:00Z"),
      },
    ]);
    const actor = toImportActor((await hydrateActor(db, me.id, AbortSignal.timeout(5000)))!);
    const r = await listBatches(db, actor, AbortSignal.timeout(5000));
    expect(r.ok && r.value.map((b) => b.filename)).toEqual(["mine2.csv", "mine1.csv"]);
  });
});

it("lists only undo-able imports (completed/partial), hiding abandoned and failed batches", async () => {
  await withTestDb(async (db) => {
    const me = await seedUser(db, {});
    await db.insert(importBatches).values([
      { targetEntity: "lead", filename: "done.csv", status: "completed", createdBy: me.id },
      { targetEntity: "lead", filename: "part.csv", status: "partial", createdBy: me.id },
      {
        targetEntity: "lead",
        filename: "abandoned.csv",
        status: "mapping_ready",
        createdBy: me.id,
      },
      { targetEntity: "lead", filename: "uploaded.csv", status: "uploaded", createdBy: me.id },
      { targetEntity: "lead", filename: "failed.csv", status: "failed", createdBy: me.id },
    ]);
    const actor = toImportActor((await hydrateActor(db, me.id, AbortSignal.timeout(5000)))!);
    const r = await listBatches(db, actor, AbortSignal.timeout(5000));
    expect(r.ok && [...r.value.map((b) => b.filename)].sort()).toEqual(["done.csv", "part.csv"]);
  });
});

it("counts imported rows that carry warnings without touching the error count", async () => {
  await withTestDb(async (db) => {
    const me = await seedUser(db, {});
    const [batch] = await db
      .insert(importBatches)
      .values({ targetEntity: "person", filename: "w.csv", status: "completed", createdBy: me.id })
      .returning();
    const warnings = [{ field: "x", message: "careful" }];
    await db.insert(importRows).values([
      { batchId: batch?.id as string, rowNumber: 1, raw: {}, status: "imported", warnings },
      { batchId: batch?.id as string, rowNumber: 2, raw: {}, status: "imported" },
    ]);
    const actor = toImportActor((await hydrateActor(db, me.id, AbortSignal.timeout(5000)))!);
    const r = await listBatches(db, actor, AbortSignal.timeout(5000));
    expect(r.ok && r.value[0]).toMatchObject({ warnedRows: 1, errorRows: 0 });
  });
});

it("returns the same imported, skipped and failed split in history and the terminal result", async () => {
  await withTestDb(async (db) => {
    const me = await seedUser(db);
    const [batch] = await db
      .insert(importBatches)
      .values({
        targetEntity: "person",
        filename: "mixed.csv",
        status: "partial",
        createdBy: me.id,
        totalRows: 4,
        importedRows: 2,
        errorRows: 2,
      })
      .returning();
    if (batch === undefined) throw new Error("Missing test batch");
    const statuses = ["imported", "skipped_duplicate", "invalid", "failed"] as const;
    await db.insert(importRows).values(
      statuses.map((status, index) => ({
        batchId: batch.id,
        rowNumber: index + 1,
        raw: {},
        status,
      })),
    );
    const signal = AbortSignal.timeout(5000);
    const actor = toImportActor((await hydrateActor(db, me.id, signal))!);
    const expected = { imported: 1, skipped: 1, invalid: 2, total: 4 };
    expect(await getBatchResult(db, actor, batch.id, signal)).toEqual({
      ok: true,
      value: expected,
    });
    const history = await listBatches(db, actor, signal);
    expect(history.ok && history.value[0]).toMatchObject({ importedRows: 2, result: expected });
  });
});
