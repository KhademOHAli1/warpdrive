import { isTerminalImportStatus } from "@/constants/importStatus";
import type { ImportBatch } from "@/db/schema";
import { failedValidation, unknownLegacyFailure } from "./failedValidation";
import { columnMappingSchema, normalizeMapping } from "./schemas";
import type { WizardState } from "./wizardState";

export type RecoveryBatch = Pick<
  ImportBatch,
  | "id"
  | "targetEntity"
  | "status"
  | "commitJobId"
  | "mappingGeneration"
  | "columnMapping"
  | "importedRows"
  | "validRows"
  | "errorRows"
>;

export function commitStarted(
  batch: Pick<RecoveryBatch, "status" | "mappingGeneration" | "commitJobId" | "importedRows">,
): boolean {
  const { status } = batch;
  if (failedValidation(batch) || unknownLegacyFailure(batch)) return false;
  return (
    status === "importing" ||
    isTerminalImportStatus(status) ||
    status === "undoing" ||
    status === "undone"
  );
}

export function recoverWizard(
  state: WizardState,
  batch: RecoveryBatch,
  keepDraft: boolean,
): WizardState {
  if (
    state.batchId !== batch.id ||
    state.target !== batch.targetEntity ||
    batch.mappingGeneration < state.mappingGeneration
  )
    return state;
  const current = { ...state, mappingGeneration: batch.mappingGeneration, validation: null };
  if (commitStarted(batch)) return { ...current, step: "commit" };
  if (unknownLegacyFailure(batch)) return state;
  if (
    batch.status === "mapping_ready" ||
    (keepDraft && (batch.status === "ready" || failedValidation(batch)))
  )
    return { ...current, step: "map" };
  if (batch.status !== "ready" && batch.status !== "validating" && !failedValidation(batch))
    return state;
  if (!columnMappingSchema.safeParse(batch.columnMapping).success) return state;
  const saved = normalizeMapping(batch.columnMapping, state.target);
  return {
    ...current,
    ...saved.options,
    columns: saved.columns,
    dedupMode: saved.dedupMode,
    // Optional parsing settings from the previous draft must not leak into a recovered mapping.
    phoneCountry: saved.options.phoneCountry,
    dateCalendar: saved.options.dateCalendar,
    dateTimeZone: saved.options.dateTimeZone,
    step: failedValidation(batch) ? "map" : batch.status === "ready" ? "preview" : "validating",
    validation:
      batch.status === "ready" ? { valid: batch.validRows, invalid: batch.errorRows } : null,
  };
}
