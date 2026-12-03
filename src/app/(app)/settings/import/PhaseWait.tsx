"use client";
import { useEffect, useRef } from "react";
import { ERROR_IDS } from "@/constants/errorIds";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";
import { failedValidation, unknownLegacyFailure } from "@/features/import/failedValidation";
import { commitStarted, type RecoveryBatch } from "@/features/import/recoverWizard";
import { useImportProgress } from "@/features/import/useImportProgress";
import { trpc } from "@/lib/trpc-client";
import { ImportPhaseFailure } from "./ImportPhaseFailure";
import { ImportQueryFeedback } from "./ImportQueryFeedback";
import { ProgressBar } from "./ProgressBar";

// The batch fields a wait step reads once its phase finishes.
interface ReadyBatch {
  id: string;
  mappingGeneration: number;
  headers: string[] | null;
  previewRows: Record<string, string>[] | null;
  totalRows: number;
  validRows: number;
  errorRows: number;
}

export interface PhaseWaitProps {
  batchId: string;
  expectedGeneration?: number;
  // The status that signals this phase is done (prepare -> mapping_ready, validate -> ready).
  until: "mapping_ready" | "ready";
  onReady: (batch: ReadyBatch) => void;
  onError: (id: string) => void;
  onConflict?: () => void;
  onStartOver?: () => void;
  onEditFailedMapping?: (batch: RecoveryBatch) => void;
  label: string;
}

// Watches a batch through a background phase, showing live progress, then hands the
// finished batch to onReady (or reports failure). Polling backs up the realtime stream.
export function PhaseWait({
  batchId,
  expectedGeneration,
  until,
  onReady,
  onError,
  onConflict,
  onEditFailedMapping,
  onStartOver,
  label,
}: PhaseWaitProps): React.ReactNode {
  const L = useSettingsMessages();
  const IMP = L.importer;

  const progress = useImportProgress(batchId);
  const query = trpc.import.getBatch.useQuery(
    { batchId, expectedGeneration },
    {
      refetchOnMount: "always",
      refetchInterval: (q) => {
        const data = q.state.data;
        if (expectedGeneration !== undefined && data?.mappingGeneration !== expectedGeneration)
          return 1000;
        const s = data?.status;
        return s === until || s === "failed" ? false : 1000;
      },
    },
  );
  const errorCode = query.error?.data?.code;
  // Only a settled read may finish a phase or offer recovery. Returning to a wait
  // can briefly expose the previous cached status while its new request is in flight.
  const batch = query.isFetching || query.isPlaceholderData ? undefined : query.data;

  // Mirror the polled batch into a ref (written after commit, not during render, per concurrent-
  // safe ref rules) so the transition effect can read the full batch without depending on its
  // identity. getBatch's data reference changes on every 1s poll tick (progress fields), but the
  // transition should fire only when the phase status actually changes.
  const batchRef = useRef(batch);
  useEffect(() => {
    batchRef.current = batch;
  });
  useEffect(() => {
    // Read status (the trigger) reactively; read the full batch payload from the ref so this only
    // fires on a phase transition, not on every progress-updating poll tick.
    if (query.isError) {
      if (errorCode === "CONFLICT") onConflict?.();
      return;
    }
    const status = batch?.status;
    if (status === undefined) return;
    const b = batchRef.current;
    if (
      b === undefined ||
      b.id !== batchId ||
      (expectedGeneration !== undefined && batch?.mappingGeneration !== expectedGeneration)
    )
      return;
    if (status === until) onReady(b);
    else if (until === "ready" && (failedValidation(b) || unknownLegacyFailure(b))) return;
    else if (until === "ready" && commitStarted(b) && onConflict) onConflict();
    else if (status === "failed") onError(ERROR_IDS.IMPORT_PARSE_FAILED);
  }, [
    batch?.status,
    batch?.mappingGeneration,
    batchId,
    expectedGeneration,
    query.isError,
    errorCode,
    onConflict,
    until,
    onReady,
    onError,
  ]);

  if (query.isError)
    return (
      <ImportQueryFeedback
        loadingLabel={label}
        failed
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );

  if (
    until === "ready" &&
    batch?.id === batchId &&
    batch.mappingGeneration === expectedGeneration
  ) {
    if (failedValidation(batch))
      return (
        <ImportPhaseFailure
          kind="validation"
          onEdit={onEditFailedMapping && (() => onEditFailedMapping(batch))}
        />
      );
    if (unknownLegacyFailure(batch))
      return <ImportPhaseFailure kind="unknown" onStartOver={onStartOver} />;
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">{label}</h2>
      <ProgressBar processed={progress.processed} total={progress.total} />
      <p className="text-xs text-muted-foreground">{IMP.importing}</p>
    </section>
  );
}
