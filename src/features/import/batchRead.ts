import { eq } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { type ImportBatch, type ImportRow, importRows } from "@/db/schema";
import type { DbOrTx } from "@/server/realtime/channelVersions";
import { err, ok, type Result } from "@/types/result";
import { loadOwnedBatch, narrowTarget } from "./batchHelpers";
import type { ImportActor } from "./commit";
import { projectRowVisibility } from "./rowVisibility";

export async function getBatch(
  db: DbOrTx,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  expectedGeneration?: number,
): Promise<Result<ImportBatch, AppError>> {
  const batch = await loadOwnedBatch(db, actor, batchId, signal);
  if (
    batch.ok &&
    expectedGeneration !== undefined &&
    expectedGeneration !== batch.value.mappingGeneration
  ) {
    return err(new AppError(ERROR_IDS.IMPORT_BAD_STATE, "mapping generation changed", { batchId }));
  }
  return batch;
}

export async function listRows(
  db: Db,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  expectedGeneration?: number,
): Promise<Result<ImportRow[], AppError>> {
  // Read the mapping generation and derived rows from the same database snapshot.
  // A concurrent remap must never put the next mapping's diagnostics in this preview.
  return db.transaction(
    async (tx) => {
      const owned = await getBatch(tx, actor, batchId, signal, expectedGeneration);
      if (!owned.ok) return owned;
      if (expectedGeneration !== undefined && owned.value.status !== "ready") {
        return err(
          new AppError(ERROR_IDS.IMPORT_BAD_STATE, "mapping is not ready for preview", { batchId }),
        );
      }
      const rows = await tx
        .select()
        .from(importRows)
        .where(eq(importRows.batchId, batchId))
        .orderBy(importRows.rowNumber);
      return ok(
        await projectRowVisibility(tx, actor, narrowTarget(owned.value.targetEntity), rows, signal),
      );
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
