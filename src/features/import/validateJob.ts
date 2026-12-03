import type { PgBoss } from "pg-boss";
import { IMPORT_JOB_TIMEOUT_MS, PGBOSS_QUEUE_IMPORT_VALIDATE } from "@/constants/jobNames";
import type { Db } from "@/db/client";
import { db as prodDb } from "@/db/client";
import { validateBatch } from "./batch";
import type { Tx } from "./commitHelpers";
import {
  type BatchJobData,
  enqueueBatchJob,
  registerBatchWorker,
  runBatchAsActor,
} from "./jobRunner";

export async function handleValidateJob(
  db: Db,
  job: { id?: string; data: BatchJobData },
  signal: AbortSignal,
): Promise<void> {
  await runBatchAsActor(db, job, "validate", validateBatch, signal);
}

export async function enqueueValidateJob(
  batchId: string,
  signal: AbortSignal,
  mappingGeneration: number,
  tx?: Tx,
): Promise<void> {
  await enqueueBatchJob(PGBOSS_QUEUE_IMPORT_VALIDATE, batchId, signal, mappingGeneration, tx);
}

export async function registerImportValidateWorker(boss: PgBoss): Promise<void> {
  await registerBatchWorker(boss, PGBOSS_QUEUE_IMPORT_VALIDATE, (job) =>
    handleValidateJob(prodDb, job, AbortSignal.timeout(IMPORT_JOB_TIMEOUT_MS)),
  );
}
