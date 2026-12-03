import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { fromDrizzle, type Job, type PgBoss } from "pg-boss";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import type { Db } from "@/db/client";
import { importBatches } from "@/db/schema";
import { requireBoss } from "@/jobs/requireBoss";
import type { ImportActor } from "./commit";
import type { Tx } from "./commitHelpers";
import { finalizeBatch } from "./finalize";
import { loadImportActor } from "./importActor";

// Jobs already in pg-boss before mapping correction have no generation and belong to generation 0.
export interface BatchJobData {
  batchId: string;
  mappingGeneration?: number;
}

export async function enqueueBatchJob(
  queue: string,
  batchId: string,
  signal: AbortSignal,
  mappingGeneration?: number,
  tx?: Tx,
): Promise<void> {
  signal.throwIfAborted();
  const boss = requireBoss();
  if (boss === null) {
    // When the action has already changed the batch in this transaction, a missing queue must
    // roll it back. Nontransactional test/script producers retain their existing no-op.
    if (tx) throw new AppError(ERROR_IDS.JOBS_BOSS_MISSING, "import job queue unavailable", {});
    return;
  }
  await boss.createQueue(queue);
  signal.throwIfAborted();
  if (mappingGeneration === undefined) {
    await boss.send(queue, { batchId }, { singletonKey: batchId });
    return;
  }
  const singletonKey = `${batchId.toLowerCase()}:${mappingGeneration}`;
  // A standard queue doesn't dedupe singletonKey by itself. PostgreSQL accepts a 32-digit
  // hex UUID, and pg-boss enforces a (name, id) primary key for pending and active deliveries.
  const id = createHash("sha256").update(singletonKey).digest("hex").slice(0, 32);
  await boss.send(
    queue,
    { batchId, mappingGeneration },
    { id, singletonKey, db: tx ? fromDrizzle(tx, sql) : undefined },
  );
}

export async function registerBatchWorker(
  boss: PgBoss,
  queue: string,
  run: (job: Job<BatchJobData>) => Promise<void>,
): Promise<void> {
  await boss.createQueue(queue);
  await boss.work(queue, async ([job]: Job<BatchJobData>[]) => {
    if (job !== undefined) await run(job);
  });
}

type BatchWorker = (
  db: Db,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  mappingGeneration: number,
  jobId: string,
) => Promise<unknown>;

export async function runBatchAsActor(
  db: Db,
  job: { id?: string; data: BatchJobData },
  phase: "validate" | "commit",
  fn: BatchWorker,
  signal: AbortSignal,
): Promise<void> {
  const { batchId, mappingGeneration = 0 } = job.data;
  // pg-boss always supplies id. Direct calls without a queue use the batch UUID.
  const jobId = job.id ?? batchId;
  const eligible = and(
    eq(importBatches.id, batchId),
    eq(importBatches.mappingGeneration, mappingGeneration),
    phase === "validate"
      ? inArray(importBatches.status, ["pending", "mapping_ready", "validating"])
      : and(
          inArray(importBatches.status, ["ready", "importing"]),
          or(isNull(importBatches.commitJobId), eq(importBatches.commitJobId, jobId)),
        ),
  );
  const [batch] = await db
    .select({ createdBy: importBatches.createdBy })
    .from(importBatches)
    .where(eligible);
  if (!batch) return;
  const actor = await loadImportActor(db, batch.createdBy, signal);
  if (!actor) {
    if (phase === "commit") {
      // The creator may have been deactivated between a crash and its retry. Preserve
      // any rows already imported so history and undo can still find the partial batch.
      await db.transaction(async (tx) => {
        const claim = await tx
          .update(importBatches)
          .set({ status: "importing", commitJobId: jobId })
          .where(eligible)
          .returning({ id: importBatches.id });
        if (claim.length > 0) await finalizeBatch(tx, batchId, jobId, "failed");
      });
    } else {
      await db.update(importBatches).set({ status: "failed" }).where(eligible);
    }
    return;
  }
  try {
    await fn(db, actor, batchId, signal, mappingGeneration, jobId);
  } catch (error) {
    // Recheck the version and phase on the write: a correction or a successful duplicate
    // may have taken effect since the read. Commit finalizes from its own actual row outcomes.
    if (phase === "validate")
      await db.update(importBatches).set({ status: "failed" }).where(eligible);
    throw error;
  }
}
