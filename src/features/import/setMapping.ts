import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches, importRows } from "@/db/schema";
import { err, ok, type Result } from "@/types/result";
import { loadOwnedBatch, narrowSource, narrowTarget } from "./batchHelpers";
import type { ImportActor } from "./commit";
import type { Tx } from "./commitHelpers";
import { failedValidation } from "./failedValidation";
import { type ColumnMappingInput, columnMappingSchema, mappingEntityErrors } from "./schemas";
import type { enqueueValidateJob } from "./validateJob";

type MappingOptions = {
  expectedGeneration?: number;
  // Production saves enqueue validation in the same transaction. In-process importers
  // create a pending batch and call validateBatch directly.
  enqueueValidation?: typeof enqueueValidateJob;
};

// Older prepare jobs could restore mapping_ready after a commit. Preserve any row
// with evidence of a write, including the references needed to undo its side effects.
async function hasCommitEvidence(tx: Tx, batchId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: importRows.id })
    .from(importRows)
    .where(
      and(
        eq(importRows.batchId, batchId),
        or(
          inArray(importRows.status, ["importing", "imported", "skipped_duplicate", "failed"]),
          isNotNull(importRows.claimedAt),
          isNotNull(importRows.createdEntityId),
          isNotNull(importRows.createdOrgId),
          isNotNull(importRows.createdPersonId),
          isNotNull(importRows.createdNoteId),
        ),
      ),
    )
    .limit(1);
  return rows.length !== 0;
}

export async function setMapping(
  db: Db,
  actor: ImportActor,
  batchId: string,
  mapping: ColumnMappingInput,
  signal: AbortSignal,
  options: MappingOptions = {},
): Promise<Result<{ batchId: string; mappingGeneration: number }, AppError>> {
  return db.transaction(async (tx) => {
    const owned = await loadOwnedBatch(tx, actor, batchId, signal, "update");
    if (!owned.ok) return owned;
    const batch = owned.value;
    const errors = mappingEntityErrors(
      mapping,
      narrowTarget(batch.targetEntity),
      narrowSource(batch.source),
    );
    if (errors.length > 0) {
      return err(
        new AppError(ERROR_IDS.IMPORT_MAPPING_ENTITY_INVALID, errors[0] ?? "invalid mapping", {
          batchId,
          errors,
        }),
      );
    }
    if (batch.commitJobId !== null || batch.undoneAt !== null || batch.importedRows > 0) {
      return err(
        new AppError(ERROR_IDS.IMPORT_BAD_STATE, "batch has already been committed", { batchId }),
      );
    }
    const proposed = columnMappingSchema.parse(mapping);
    const previous = columnMappingSchema.safeParse(batch.columnMapping);
    const expected = options.expectedGeneration;
    const current = batch.mappingGeneration;
    // A lost response after a successful transaction can be acknowledged without
    // rewriting rows, advancing the generation again, or issuing another queue job.
    if (
      (batch.status === "ready" || batch.status === "validating") &&
      current === (expected === undefined ? 0 : expected + 1) &&
      previous.success &&
      isDeepStrictEqual(previous.data, proposed)
    ) {
      return ok({ batchId, mappingGeneration: current });
    }
    const prepared =
      batch.status === "mapping_ready" ||
      (batch.status === "pending" && !options.enqueueValidation);
    // A pre-upgrade mapping_ready batch may already hold a generation-zero mapping.
    // Its unversioned validation cannot touch an explicitly superseding generation.
    const firstSave = prepared && current === 0 && (expected !== undefined || !previous.success);
    // Before versioned jobs existed a prepared batch could already have a saved mapping
    // with an unacknowledged enqueue. Resubmit the identical legacy mapping at generation 0.
    const recoverLegacy =
      prepared &&
      expected === undefined &&
      current === 0 &&
      previous.success &&
      isDeepStrictEqual(previous.data, proposed);
    const correction =
      (batch.status === "ready" || failedValidation(batch)) && expected !== undefined;
    if (
      (expected ?? 0) !== current ||
      current === 2_147_483_647 ||
      (!firstSave && !correction && !recoverLegacy)
    ) {
      return err(
        new AppError(ERROR_IDS.IMPORT_BAD_STATE, "mapping state or generation changed", {
          batchId,
        }),
      );
    }

    if (await hasCommitEvidence(tx, batchId)) {
      return err(new AppError(ERROR_IDS.IMPORT_BAD_STATE, "batch has committed rows", { batchId }));
    }

    // Unversioned initial callers keep generation zero, including any job queued by an
    // older worker. Every versioned change receives a fresh generation.
    const mappingGeneration = expected === undefined ? 0 : current + 1;
    await tx
      .update(importBatches)
      .set({
        columnMapping: proposed,
        mappingGeneration,
        status: "validating",
        validRows: 0,
        errorRows: 0,
        importedRows: 0,
        processedRows: 0,
      })
      .where(eq(importBatches.id, batchId));
    await tx
      .update(importRows)
      .set({
        mapped: null,
        status: "pending",
        errors: [],
        warnings: [],
        claimedAt: null,
        createdEntityId: null,
        createdOrgId: null,
        createdPersonId: null,
        createdNoteId: null,
      })
      .where(eq(importRows.batchId, batchId));
    await options.enqueueValidation?.(batchId, signal, mappingGeneration, tx);
    return ok({ batchId, mappingGeneration });
  });
}
