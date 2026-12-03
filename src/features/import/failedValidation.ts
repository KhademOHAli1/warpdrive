import type { ImportBatch } from "@/db/schema";

// Generation zero predates durable commit ownership. A failure from that generation
// cannot safely be reopened merely because the migrated job ID is empty.
export function failedValidation(
  batch: Pick<ImportBatch, "status" | "mappingGeneration" | "commitJobId">,
) {
  return batch.status === "failed" && batch.mappingGeneration > 0 && batch.commitJobId === null;
}

export function unknownLegacyFailure(
  batch: Pick<ImportBatch, "status" | "mappingGeneration" | "commitJobId" | "importedRows">,
) {
  return (
    batch.status === "failed" &&
    batch.mappingGeneration === 0 &&
    batch.commitJobId === null &&
    batch.importedRows === 0
  );
}
