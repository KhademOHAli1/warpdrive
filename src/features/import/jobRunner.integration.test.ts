import { PgBoss } from "pg-boss";
import { expect, it } from "vitest";
import { PGBOSS_QUEUE_IMPORT_COMMIT, PGBOSS_QUEUE_IMPORT_VALIDATE } from "@/constants/jobNames";
import { getBoss, setBoss } from "@/jobs/boss";
import { makeTestDb } from "@/test/db";
import { enqueueCommitJob } from "./commitJob";
import type { BatchJobData } from "./jobRunner";
import { enqueueValidateJob } from "./validateJob";

it("publishes only committed mappings and coalesces duplicate generations on standard queues", async () => {
  const h = await makeTestDb();
  const boss = new PgBoss({ connectionString: h.url, schedule: false, supervise: false, max: 2 });
  const previous = getBoss();
  try {
    await boss.start();
    setBoss(boss);
    const batchId = crypto.randomUUID();
    const signal = AbortSignal.timeout(10_000);
    for (const [enqueue, queue] of [
      [enqueueValidateJob, PGBOSS_QUEUE_IMPORT_VALIDATE],
      [enqueueCommitJob, PGBOSS_QUEUE_IMPORT_COMMIT],
    ] as const) {
      await expect(
        h.db.transaction(async (tx) => {
          await enqueue(batchId, signal, 1, tx);
          expect(await boss.findJobs(queue)).toHaveLength(0);
          throw new Error("rollback mapping decision");
        }),
      ).rejects.toThrow("rollback mapping decision");
      expect(await boss.findJobs(queue)).toHaveLength(0);
      await Promise.all([
        h.db.transaction((tx) => enqueue(batchId, signal, 1, tx)),
        h.db.transaction((tx) => enqueue(batchId, signal, 1, tx)),
      ]);
      const active = await boss.fetch<BatchJobData>(queue);
      expect(active).toHaveLength(1);
      expect(active[0]?.data).toEqual({ batchId, mappingGeneration: 1 });
      await enqueue(batchId, signal, 1);
      await enqueue(batchId, signal, 2);
      const jobs = await boss.findJobs<BatchJobData>(queue);
      expect(jobs.map((job) => [job.state, job.singletonKey, job.data.mappingGeneration])).toEqual([
        ["active", `${batchId}:1`, 1],
        ["created", `${batchId}:2`, 2],
      ]);
    }
  } finally {
    setBoss(previous);
    await boss.stop();
    await h.close();
  }
});
