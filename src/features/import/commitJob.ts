import type { PgBoss } from "pg-boss";
import { IMPORT_JOB_TIMEOUT_MS, PGBOSS_QUEUE_IMPORT_COMMIT } from "@/constants/jobNames";
import type { Db } from "@/db/client";
import { db as prodDb } from "@/db/client";
import { commitBatch } from "./batch";
import type { Tx } from "./commitHelpers";
import {
  type BatchJobData,
  enqueueBatchJob,
  registerBatchWorker,
  runBatchAsActor,
} from "./jobRunner";

export async function handleCommitJob(
  db: Db,
  job: { id?: string; data: BatchJobData },
  signal: AbortSignal,
): Promise<void> {
  await runBatchAsActor(db, job, "commit", commitBatch, signal);
}

export async function enqueueCommitJob(
  batchId: string,
  signal: AbortSignal,
  mappingGeneration: number,
  tx?: Tx,
): Promise<void> {
  await enqueueBatchJob(PGBOSS_QUEUE_IMPORT_COMMIT, batchId, signal, mappingGeneration, tx);
}

export async function registerImportCommitWorker(boss: PgBoss): Promise<void> {
  await registerBatchWorker(boss, PGBOSS_QUEUE_IMPORT_COMMIT, (job) =>
    handleCommitJob(prodDb, job, AbortSignal.timeout(IMPORT_JOB_TIMEOUT_MS)),
  );
}
