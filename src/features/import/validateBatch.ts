import { and, eq, inArray } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches, importRows } from "@/db/schema";
import { listDefs } from "@/features/custom-fields/defsRepo";
import { err, ok, type Result } from "@/types/result";
import { loadOwnedBatch, narrowSource, narrowTarget } from "./batchHelpers";
import type { ImportActor } from "./commit";
import { tallyRows } from "./finalize";
import { applyMapping, validateMappedRow } from "./mapRow";
import { publishImportProgress, shouldEmit } from "./progress";
import { columnMappingSchema, normalizeMapping } from "./schemas";

// Validate every still-pending/invalid row against the mapping + custom-field defs.
// Row updates + batch update + counts all in one transaction; batch lands "ready".
export async function validateBatch(
  db: Db,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  generation?: number,
): Promise<Result<{ valid: number; invalid: number }, AppError>> {
  return db.transaction(async (tx) => {
    const owned = await loadOwnedBatch(tx, actor, batchId, signal, "update");
    if (!owned.ok) return owned;
    const batch = owned.value;
    if (
      (generation !== undefined && generation !== batch.mappingGeneration) ||
      !["pending", "mapping_ready", "validating"].includes(batch.status)
    ) {
      return ok({ valid: batch.validRows, invalid: batch.errorRows });
    }
    if (!columnMappingSchema.safeParse(batch.columnMapping).success) {
      return err(new AppError(ERROR_IDS.IMPORT_MAPPING_MISSING, "mapping not set", { batchId }));
    }
    const target = narrowTarget(batch.targetEntity);
    const mapping = normalizeMapping(batch.columnMapping, target);
    const source = narrowSource(batch.source);
    const defs = target === "note" ? [] : await listDefs(tx, target, {}, signal);
    await tx
      .update(importBatches)
      .set({ status: "validating" })
      .where(eq(importBatches.id, batchId));
    const rows = await tx
      .select()
      .from(importRows)
      .where(
        and(eq(importRows.batchId, batchId), inArray(importRows.status, ["pending", "invalid"])),
      );

    let processed = 0;
    let lastEmitted = 0;
    for (const row of rows) {
      signal.throwIfAborted();
      // batch.headers (the CSV column order the prepare step stored) keeps a row-note's unmapped
      // lines in column order; row.raw's own key order is unreliable once round-tripped through
      // JSONB. Falls back to raw order for legacy batches with no stored headers.
      const mapped = applyMapping(row.raw, mapping, target, batch.headers ?? undefined);
      const r = validateMappedRow(target, mapped, defs, source, mapping.options);
      if (r.ok) {
        await tx
          .update(importRows)
          .set({ mapped: r.value, status: "valid", errors: [] })
          .where(eq(importRows.id, row.id));
      } else {
        await tx
          .update(importRows)
          .set({ mapped, status: "invalid", errors: r.errors })
          .where(eq(importRows.id, row.id));
      }
      processed += 1;
      if (shouldEmit(processed, rows.length, lastEmitted)) {
        // Publish on `db` (the pool), NOT `tx`: a pg_notify issued inside this long
        // transaction would be buffered until commit, so the progress bar would sit at 0
        // for the whole validate phase and then jump. The pool connection fires it live.
        await publishImportProgress(
          db,
          { batchId, phase: "validate", processed, total: rows.length, status: "validating" },
          signal,
        );
        lastEmitted = processed;
      }
    }

    const counts = await tallyRows(tx, batchId);
    await tx
      .update(importBatches)
      .set({ status: "ready", validRows: counts.valid, errorRows: counts.invalid })
      .where(eq(importBatches.id, batchId));
    return ok({ valid: counts.valid, invalid: counts.invalid });
  });
}
