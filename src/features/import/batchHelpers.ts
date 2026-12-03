import { and, eq } from "drizzle-orm";
import { AppError, ERROR_IDS } from "@/constants/errorIds";
import { IMPORT_SOURCES, type ImportSource } from "@/constants/importSources";
import { type ImportBatch, importBatches } from "@/db/schema";
import type { DbOrTx } from "@/server/realtime/channelVersions";
import { err, ok, type Result } from "@/types/result";
import type { ImportActor } from "./commit";
import { IMPORT_TARGETS } from "./importFields";
import type { ImportTarget } from "./wizardState";

// Ownership-load a batch: a batch you do not own is indistinguishable from absent
// (404-on-invisible). Admins bypass the ownership check. The single authority for
// the IMPORT_BATCH_NOT_FOUND rule so every service entry point gates identically.
export async function loadOwnedBatch(
  db: DbOrTx,
  actor: ImportActor,
  batchId: string,
  signal: AbortSignal,
  lock?: "update",
): Promise<Result<ImportBatch, AppError>> {
  signal.throwIfAborted();
  const query = db
    .select()
    .from(importBatches)
    .where(
      and(
        eq(importBatches.id, batchId),
        actor.type === "admin" ? undefined : eq(importBatches.createdBy, actor.id),
      ),
    );
  const [batch] = await (lock ? query.for(lock) : query);
  if (batch === undefined) {
    return err(new AppError(ERROR_IDS.IMPORT_BATCH_NOT_FOUND, "batch not found", { batchId }));
  }
  return ok(batch);
}

// Narrow the table's text target_entity to a known ImportTarget. A stored value outside this
// set is a data invariant violation (nothing but the app itself writes this column).
export function narrowTarget(target: string): ImportTarget {
  if ((IMPORT_TARGETS as readonly string[]).includes(target)) return target as ImportTarget;
  throw new AppError(ERROR_IDS.DB_INVARIANT, "import batch has an unknown target", { target });
}

export function narrowSource(source: string): ImportSource {
  if ((IMPORT_SOURCES as readonly string[]).includes(source)) return source as ImportSource;
  throw new AppError(ERROR_IDS.DB_INVARIANT, "import batch has an unknown source", { source });
}
