import { isTerminalImportStatus } from "@/constants/importStatus";
import type { ImportBatch } from "@/db/schema";
import { columnMappingSchema, normalizeMapping } from "./schemas";
import type { WizardState } from "./wizardState";

export type RecoveryBatch = Pick<
  ImportBatch,
  | "id"
  | "targetEntity"
  | "status"
  | "mappingGeneration"
  | "columnMapping"
  | "validRows"
  | "errorRows"
>;

export function commitStarted(status: ImportBatch["status"]): boolean {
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
  if (commitStarted(batch.status)) return { ...current, step: "commit" };
  if (batch.status === "mapping_ready" || (keepDraft && batch.status === "ready"))
    return { ...current, step: "map" };
  if (batch.status !== "ready" && batch.status !== "validating") return state;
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
    step: batch.status === "ready" ? "preview" : "validating",
    validation:
      batch.status === "ready" ? { valid: batch.validRows, invalid: batch.errorRows } : null,
  };
}
