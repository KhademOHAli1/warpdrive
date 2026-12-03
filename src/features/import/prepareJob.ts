import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { IMPORT_JOB_TIMEOUT_MS, PGBOSS_QUEUE_IMPORT_PREPARE } from "@/constants/jobNames";
import type { Db } from "@/db/client";
import { db as prodDb } from "@/db/client";
import { importBatches, importRows } from "@/db/schema";
import { makeStorageClient, type StorageClient } from "@/features/files/storage";
import { parseCsv } from "./csvParse";
import { registerBatchWorker } from "./jobRunner";
import { publishImportProgress } from "./progress";

const PREVIEW_ROW_COUNT = 20;

interface PrepareJob {
  data: { batchId: string };
}

// Download the uploaded CSV, parse it server-side, insert one import_rows row per source
// row, and store headers + a small preview for the map step. Lands the batch mapping_ready.
export async function handlePrepareJob(
  db: Db,
  deps: { storage: StorageClient },
  job: PrepareJob,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const batchId = job.data.batchId;
  // A retry may resume parsing, but cannot take the batch back from a later phase.
  const [batch] = await db
    .update(importBatches)
    .set({ status: "parsing" })
    .where(
      and(
        eq(importBatches.id, batchId),
        inArray(importBatches.status, ["uploaded", "parsing"]),
        isNotNull(importBatches.s3Key),
      ),
    )
    .returning({ s3Key: importBatches.s3Key });
  if (batch?.s3Key == null || batch.s3Key === "") return;
  const parsing = and(eq(importBatches.id, batchId), eq(importBatches.status, "parsing"));
  try {
    const bytes = await deps.storage.getObjectBytes(batch.s3Key, signal);
    if (!bytes.ok) {
      await db.update(importBatches).set({ status: "failed" }).where(parsing);
      return;
    }
    signal.throwIfAborted();

    const { headers, rows } = parseCsv(bytes.value.toString("utf8"));
    await db.transaction(async (tx) => {
      const completed = await tx
        .update(importBatches)
        .set({
          status: "mapping_ready",
          headers,
          previewRows: rows.slice(0, PREVIEW_ROW_COUNT),
          totalRows: rows.length,
          processedRows: rows.length,
        })
        .where(parsing)
        .returning({ id: importBatches.id });
      // A duplicate may have finished, validated and even committed during the S3 read.
      // Only the winner inserts rows and publishes its ready event, in the same transaction.
      if (completed.length === 0) return;
      if (rows.length > 0) {
        await tx
          .insert(importRows)
          .values(
            rows.map((raw, i) => ({
              batchId,
              rowNumber: i + 1,
              raw,
              status: "pending" as const,
            })),
          )
          .onConflictDoNothing();
      }
      signal.throwIfAborted();
      await publishImportProgress(
        tx,
        {
          batchId,
          phase: "prepare",
          processed: rows.length,
          total: rows.length,
          status: "mapping_ready",
        },
        signal,
      );
    });
  } catch (error) {
    await db.update(importBatches).set({ status: "failed" }).where(parsing);
    throw error;
  }
}

export async function registerImportPrepareWorker(boss: PgBoss): Promise<void> {
  await registerBatchWorker(boss, PGBOSS_QUEUE_IMPORT_PREPARE, (job) =>
    handlePrepareJob(
      prodDb,
      { storage: makeStorageClient() },
      job,
      AbortSignal.timeout(IMPORT_JOB_TIMEOUT_MS),
    ),
  );
}
