import { eq } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches } from "@/db/schema";
import { err, ok } from "@/types/result";
import { loadOwnedBatch } from "./batchHelpers";
import type { ImportActor } from "./commit";
import { enqueueCommitJob } from "./commitJob";

export async function requestCommit(
  db: Db,
  actor: ImportActor,
  batchId: string,
  generation: number,
  signal: AbortSignal,
  enqueue: typeof enqueueCommitJob = enqueueCommitJob,
) {
  return db.transaction(async (tx) => {
    const owned = await loadOwnedBatch(tx, actor, batchId, signal, "update");
    if (!owned.ok) return owned;
    const batch = owned.value;
    if (batch.mappingGeneration === generation) {
      if (batch.status === "ready") {
        await tx
          .update(importBatches)
          .set({ status: "importing" })
          .where(eq(importBatches.id, batchId));
        await enqueue(batchId, signal, generation, tx);
        return ok({ imported: 0, skipped: 0, invalid: 0 });
      }
      // A retry after the HTTP response was lost acknowledges the existing commit.
      if (
        ["importing", "completed", "partial"].includes(batch.status) ||
        (batch.status === "failed" && batch.commitJobId !== null)
      ) {
        return ok({ imported: 0, skipped: 0, invalid: 0 });
      }
    }
    return err(
      new AppError(ERROR_IDS.IMPORT_BAD_STATE, "commit state or generation changed", { batchId }),
    );
  });
}
