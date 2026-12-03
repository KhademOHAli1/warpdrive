"use client";
import { useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ERROR_IDS } from "@/constants/errorIds";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";
import { commitBatchAction, setMappingAction } from "@/features/import/actions";
import { eligibleFields } from "@/features/import/eligibleFields";
import type { MappableEntity } from "@/features/import/importFields";
import type { SuggestContext } from "@/features/import/wizardSeed";
import {
  buildColumnMapping,
  type ImportTarget,
  initialWizardState,
  wizardReducer,
} from "@/features/import/wizardState";
import type { CustomFieldDef } from "@/types/customFields";
import { assertNever } from "@/types/result";
import { readCsrfToken } from "@/utils/csrfCookie";
import { CommitStep } from "./CommitStep";
import { ImportRecovery, type RecoveryReason } from "./ImportRecovery";
import { LeaveImportDialog } from "./LeaveImportDialog";
import { MappingReviewDialog } from "./MappingReviewDialog";
import { type HiddenBuiltinsMap, MapStep } from "./MapStep";
import { PhaseWait } from "./PhaseWait";
import { PreviewStep } from "./PreviewStep";
import { UploadStep } from "./UploadStep";
import { WizardStepper } from "./WizardStepper";

export interface ImportWizardProps {
  personDefs: CustomFieldDef[];
  orgDefs: CustomFieldDef[];
  dealDefs: CustomFieldDef[];
  activityDefs: CustomFieldDef[];
  leadDefs: CustomFieldDef[];
  // Hidden built-in fields per entity (settings > Data fields). Arrays over the wire; the map step
  // turns them into Sets. Optional so callers/tests without the data still render every field.
  hiddenBuiltins?: Partial<Record<MappableEntity, readonly string[]>>;
}

function defsForTarget(props: ImportWizardProps, target: ImportTarget): CustomFieldDef[] {
  switch (target) {
    case "person":
      return props.personDefs;
    case "organization":
      return props.orgDefs;
    case "deal":
      return props.dealDefs;
    case "activity":
      return props.activityDefs;
    case "lead":
      return props.leadDefs;
    case "note":
      return [];
    default:
      return assertNever(target);
  }
}

export function ImportWizard(props: ImportWizardProps): React.ReactNode {
  const L = useSettingsMessages();
  const IMP = L.importer;

  const [state, dispatch] = useReducer(wizardReducer, undefined, initialWizardState);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryReason | null>(null);
  const requestPending = useRef(false);
  const defs = defsForTarget(props, state.target);
  const hiddenBuiltins: HiddenBuiltinsMap = Object.fromEntries(
    Object.entries(props.hiddenBuiltins ?? {}).map(([entity, keys]) => [
      entity as MappableEntity,
      new Set(keys),
    ]),
  );

  const suggest: SuggestContext = {
    eligible: eligibleFields(state.target, state.source, hiddenBuiltins),
    defs,
  };

  // Persist the mapping then hand off to the background validate job; the wizard waits on
  // the "validating" step for the batch to reach "ready".
  async function saveAndValidate(): Promise<void> {
    if (state.batchId === null || state.step !== "map" || requestPending.current) return;
    requestPending.current = true;
    setBusy(true);
    setError(null);
    try {
      const m = await setMappingAction(
        {
          batchId: state.batchId,
          mapping: buildColumnMapping(state),
          expectedGeneration: state.mappingGeneration,
        },
        readCsrfToken(),
      );
      if (!m.ok) {
        if (m.error.id === ERROR_IDS.IMPORT_BAD_STATE) setRecovery("conflict");
        else setError(m.error.id);
      } else
        dispatch({
          type: "mappingSaved",
          batchId: m.value.batchId,
          mappingGeneration: m.value.mappingGeneration,
        });
    } catch {
      setRecovery("mapping");
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }

  // Enqueue the background commit job; the commit step follows progress and reads the split.
  async function commit(): Promise<void> {
    if (
      state.batchId === null ||
      state.step !== "preview" ||
      state.validation === null ||
      state.validation.valid === 0 ||
      recovery !== null ||
      requestPending.current
    )
      return;
    requestPending.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await commitBatchAction(
        { batchId: state.batchId, expectedGeneration: state.mappingGeneration },
        readCsrfToken(),
      );
      if (!r.ok) {
        if (r.error.id === ERROR_IDS.IMPORT_BAD_STATE) setRecovery("conflict");
        else setError(r.error.id);
      } else dispatch({ type: "goto", step: "commit" });
    } catch {
      setRecovery("commit");
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-display font-[450] leading-tight tracking-tight">{IMP.title}</h1>
          <p className="text-sm text-muted-foreground">{IMP.subtitle}</p>
        </div>
        {state.step !== "commit" && <LeaveImportDialog pending={busy} />}
      </div>

      <WizardStepper step={state.step} />

      {error !== null && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {IMP.errorGeneric}
        </p>
      )}

      <div className="rounded-lg border bg-card p-5 sm:p-6">
        {state.step === "upload" && (
          <UploadStep state={state} dispatch={dispatch} busy={busy} onError={setError} />
        )}
        {state.step === "preparing" && state.batchId !== null && (
          <PhaseWait
            batchId={state.batchId}
            until="mapping_ready"
            label={IMP.importing}
            onReady={(b) => {
              if (b.headers !== null) {
                dispatch({
                  type: "prepared",
                  headers: b.headers,
                  totalRows: b.totalRows,
                  previewRows: b.previewRows ?? [],
                  suggest,
                });
              }
            }}
            onError={setError}
          />
        )}
        {recovery === null && state.step === "map" && (
          <MapStep
            state={state}
            dispatch={dispatch}
            defs={defs}
            hiddenBuiltins={hiddenBuiltins}
            busy={busy}
            onContinue={() => void saveAndValidate()}
          />
        )}
        {recovery === null && state.step === "validating" && state.batchId !== null && (
          <PhaseWait
            batchId={state.batchId}
            expectedGeneration={state.mappingGeneration}
            until="ready"
            onStartOver={() => dispatch({ type: "reset" })}
            onEditFailedMapping={(batch) => dispatch({ type: "recover", batch, keepDraft: false })}
            onConflict={() => setRecovery("conflict")}
            label={IMP.importing}
            onReady={(b) =>
              dispatch({
                type: "validated",
                batchId: b.id,
                mappingGeneration: b.mappingGeneration,
                validation: { valid: b.validRows, invalid: b.errorRows },
              })
            }
            onError={setError}
          />
        )}
        {recovery !== null && state.batchId !== null && (
          <ImportRecovery
            batchId={state.batchId}
            expectedGeneration={state.mappingGeneration}
            reason={recovery}
            onStartOver={() => {
              dispatch({ type: "reset" });
              setRecovery(null);
              setError(null);
            }}
            hasDraft={state.step === "map"}
            onRecovered={(batch, keepDraft) => {
              dispatch({ type: "recover", batch, keepDraft });
              setRecovery(null);
              setError(null);
            }}
          />
        )}
        {recovery === null &&
          state.step === "preview" &&
          state.batchId !== null &&
          state.validation !== null && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (requestPending.current) return;
                    setError(null);
                    dispatch({ type: "goto", step: "map" });
                  }}
                >
                  {L._extra.importJourney.backToMapping}
                </Button>
                <MappingReviewDialog
                  state={state}
                  defs={defs}
                  hiddenBuiltins={hiddenBuiltins}
                  busy={busy}
                  onStartOver={() => {
                    if (!requestPending.current) dispatch({ type: "reset" });
                  }}
                />
              </div>
              <PreviewStep
                key={state.mappingGeneration}
                mapping={state}
                expectedGeneration={state.mappingGeneration}
                target={state.target}
                defs={defs}
                batchId={state.batchId}
                validation={state.validation}
                busy={busy}
                onCommit={() => void commit()}
                onConflict={() => setRecovery("conflict")}
              />
            </div>
          )}
        {state.step === "commit" && state.batchId !== null && (
          <CommitStep batchId={state.batchId} onReset={() => dispatch({ type: "reset" })} />
        )}
      </div>
    </div>
  );
}
