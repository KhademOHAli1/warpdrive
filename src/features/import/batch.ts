import { and, eq } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches, importRows } from "@/db/schema";
import { err, ok, type Result } from "@/types/result";
import { loadOwnedBatch, narrowTarget } from "./batchHelpers";
import { commitRow, type ImportActor } from "./commit";
import { finalizeBatch } from "./finalize";
import { publishImportProgress, shouldEmit } from "./progress";
import { columnMappingSchema } from "./schemas";
import type { ImportTarget } from "./wizardState";

// validateBatch lives in its own module (batch.ts hit the file-size cap) but stays part of this
// module's public surface: validateJob and the wizard pipeline import it from here.
export { getBatch, listRows } from "./batchRead";
export { setMapping } from "./setMapping";
export { validateBatch } from "./validateBatch";

export type CreateBatchArgs = {
  targetEntity: ImportTarget;
  filename: string;
  rows: Record<string, string>[];
};

// Create one batch + one row per CSV row in a single transaction (status pending).
export async function createBatch(
  db: Db,
  actor: ImportActor,
  args: CreateBatchArgs,
  signal: AbortSignal,
): Promise<Result<{ batchId: string }, AppError>> {
  signal.throwIfAborted();
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(importBatches)
      .values({
        targetEntity: args.targetEntity,
        filename: args.filename,
        status: "pending",
        totalRows: args.rows.length,
        createdBy: actor.id,
      })
      .returning({ id: importBatches.id });
    if (batch === undefined) {
      // Programmer-unreachable: INSERT RETURNING with no row. Surface as a Result
      // so callers never see an opaque throw.
      return ok({ batchId: "" });
    }
    if (args.rows.length > 0) {
      await tx.insert(importRows).values(
        args.rows.map((raw, i) => ({
          batchId: batch.id,
          rowNumber: i + 1,
          raw,
          status: "pending" as const,
        })),
      );
    }
    return ok({ batchId: batch.id });
  });
}

// Commit every "valid" row via commitRow (each in its own tx for retry safety).
// No outer transaction wraps the loop: row commits must land independently.
export async function commitBatch(
  db: Db,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  generation?: number,
  // In-process callers have no pg-boss delivery; the batch UUID marks their commit.
  jobId: string = batchId,
): Promise<Result<{ imported: number; skipped: number; invalid: number }, AppError>> {
  // The generation and mapping used for these rows come from the same locked batch.
  // Importing can resume after a worker crash. Once claimed, remapping is forbidden.
  const claim = await db.transaction(async (tx) => {
    const owned = await loadOwnedBatch(tx, actor, batchId, signal, "update");
    if (!owned.ok) return owned;
    const batch = owned.value;
    if (generation !== undefined && generation !== batch.mappingGeneration) return ok(null);
    // A legacy random-ID delivery and a new deterministic delivery may coexist for
    // generation zero. Only the original job (including its pg-boss retries) can resume.
    if (batch.commitJobId !== null && batch.commitJobId !== jobId) return ok(null);
    const parsed = columnMappingSchema.safeParse(batch.columnMapping);
    if (!parsed.success) {
      return err(new AppError(ERROR_IDS.IMPORT_MAPPING_MISSING, "mapping not set", { batchId }));
    }
    if (batch.status !== "ready" && batch.status !== "importing") return ok(null);
    await tx
      .update(importBatches)
      .set({ status: "importing", commitJobId: jobId })
      .where(eq(importBatches.id, batchId));
    return ok({ target: narrowTarget(batch.targetEntity), dedupMode: parsed.data.dedupMode });
  });
  if (!claim.ok) return claim;
  if (claim.value === null) return ok({ imported: 0, skipped: 0, invalid: 0 });
  const { target, dedupMode } = claim.value;

  const rows = await db
    .select({ id: importRows.id })
    .from(importRows)
    .where(and(eq(importRows.batchId, batchId), eq(importRows.status, "valid")))
    .orderBy(importRows.rowNumber);

  let imported = 0;
  let skipped = 0;
  let invalid = 0;
  let processed = 0;
  let lastEmitted = 0;
  try {
    for (const row of rows) {
      signal.throwIfAborted();
      const r = await commitRow(db, actor, row.id, target, dedupMode, signal);
      if (r.ok === false) {
        invalid += 1;
      } else if (r.value.status === "imported") {
        imported += 1;
      } else if (r.value.status === "skipped_duplicate") {
        skipped += 1;
      } else {
        invalid += 1;
      }
      processed += 1;
      // Publish on db (not a tx): each commitRow already committed in its own tx, so a
      // progress notify here has nothing to roll back.
      if (shouldEmit(processed, rows.length, lastEmitted)) {
        await publishImportProgress(
          db,
          { batchId, phase: "commit", processed, total: rows.length, status: "importing" },
          signal,
        );
        lastEmitted = processed;
      }
    }
  } finally {
    // Finalize even on a mid-commit throw/abort (e.g. IMPORT_JOB_TIMEOUT_MS) so the batch
    // reaches a terminal status (partial when some rows imported, failed when none) instead
    // of stranding at "importing" and looping the wizard poll forever. undo then works on the
    // partial. The commit job does not blanket-mark "failed" for this reason.
    await finalizeBatch(db, batchId, jobId);
  }
  return ok({ imported, skipped, invalid });
}
