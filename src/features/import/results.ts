import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AppError } from "@/constants/errorIds";
import { UNDOABLE_IMPORT_STATUSES } from "@/constants/importStatus";
import type { Db } from "@/db/client";
import { type ImportBatch, importBatches, importRows } from "@/db/schema";
import { ok, type Result } from "@/types/result";
import { loadOwnedBatch } from "./batchHelpers";
import type { ImportActor } from "./commit";

export interface BatchResult {
  imported: number;
  skipped: number;
  invalid: number;
  total: number;
}

// Calculate the same persisted row outcomes for the individual result and history.
function outcomeCounts() {
  return {
    imported: sql<number>`(count(*) filter (where ${importRows.status} = 'imported'))::int`.as(
      "actually_imported",
    ),
    skipped:
      sql<number>`(count(*) filter (where ${importRows.status} = 'skipped_duplicate'))::int`.as(
        "skipped_duplicates",
      ),
    invalid:
      sql<number>`(count(*) filter (where ${importRows.status} in ('invalid','failed')))::int`.as(
        "invalid_count",
      ),
    total: sql<number>`count(*)::int`.as("row_count"),
  };
}

// Exact outcome split computed from row statuses (finalizeBatch conflates imported +
// skipped_duplicate into importedRows, so it cannot report the split on its own).
export async function getBatchResult(
  db: Db,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
): Promise<Result<BatchResult, AppError>> {
  const owned = await loadOwnedBatch(db, actor, batchId, signal);
  if (owned.ok === false) return owned;
  const [result] = await db
    .select(outcomeCounts())
    .from(importRows)
    .where(eq(importRows.batchId, batchId));
  return ok(result ?? { imported: 0, skipped: 0, invalid: 0, total: 0 });
}

export type BatchSummary = { warnedRows: number; result?: BatchResult } & Pick<
  ImportBatch,
  | "id"
  | "filename"
  | "targetEntity"
  | "status"
  | "totalRows"
  | "importedRows"
  | "errorRows"
  | "createdAt"
  | "undoneAt"
>;

// The actor's own import runs, newest first (history page). Scoped to createdBy so one
// user never sees another's imports.
export async function listBatches(
  db: Db,
  actor: ImportActor,
  signal: AbortSignal,
): Promise<Result<BatchSummary[], AppError>> {
  signal.throwIfAborted();
  const recent = db
    .select({
      id: importBatches.id,
      filename: importBatches.filename,
      targetEntity: importBatches.targetEntity,
      status: importBatches.status,
      totalRows: importBatches.totalRows,
      importedRows: importBatches.importedRows,
      errorRows: importBatches.errorRows,
      createdAt: importBatches.createdAt,
      undoneAt: importBatches.undoneAt,
    })
    .from(importBatches)
    .where(
      and(
        eq(importBatches.createdBy, actor.id),
        inArray(importBatches.status, [...UNDOABLE_IMPORT_STATUSES]),
      ),
    )
    .orderBy(desc(importBatches.createdAt), desc(importBatches.id))
    .limit(100)
    .as("recent");
  const outcomes = db
    .select({
      ...outcomeCounts(),
      warned:
        sql<number>`(count(*) filter (where ${importRows.status} = 'imported' and ${importRows.warnings} <> '[]'::jsonb))::int`.as(
          "warned_rows",
        ),
    })
    .from(importRows)
    .where(eq(importRows.batchId, recent.id))
    .as("outcomes");
  const rows = await db
    .select()
    .from(recent)
    .innerJoinLateral(outcomes, sql`true`)
    .orderBy(desc(recent.createdAt), desc(recent.id));
  return ok(
    rows.map(({ recent: batch, outcomes: { warned, ...result } }) => ({
      ...batch,
      warnedRows: warned,
      result,
    })),
  );
}
