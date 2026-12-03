"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";
import { failedValidation, unknownLegacyFailure } from "@/features/import/failedValidation";
import { commitStarted, type RecoveryBatch } from "@/features/import/recoverWizard";
import { trpc } from "@/lib/trpc-client";

import { ImportPhaseFailure } from "./ImportPhaseFailure";

export type RecoveryReason = "commit" | "mapping" | "conflict";

// A read without a generation pin discovers which revision actually won. Adopting
// the saved mapping and keeping an unsaved draft are separate user decisions.
export function ImportRecovery({
  batchId,
  expectedGeneration,
  reason,
  hasDraft,
  onRecovered,
  onStartOver,
}: {
  batchId: string;
  expectedGeneration: number;
  reason: RecoveryReason;
  hasDraft: boolean;
  onStartOver: () => void;
  onRecovered: (batch: RecoveryBatch, keepDraft: boolean) => void;
}) {
  const L = useSettingsMessages();
  const J = L._extra.importJourney;
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<RecoveryBatch | null>(null);
  const pending = useRef(false);

  async function check() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    setSaved(null);
    try {
      const batch = await utils.client.import.getBatch.query({ batchId });
      if (batch.id !== batchId || batch.mappingGeneration < expectedGeneration) {
        setFailed(true);
        return;
      }
      if (failedValidation(batch) || unknownLegacyFailure(batch)) {
        setSaved(batch);
      } else if (commitStarted(batch) || batch.status === "mapping_ready") {
        onRecovered(batch, batch.status === "mapping_ready");
      } else if (batch.status === "ready" || batch.status === "validating") {
        // With a matching generation an interrupted commit is known not to have changed
        // the preview. Mapping save recovery can likewise reopen an unsubmitted draft.
        if (reason !== "conflict" && batch.mappingGeneration === expectedGeneration) {
          onRecovered(batch, hasDraft);
        } else {
          setSaved(batch);
        }
      } else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (saved && unknownLegacyFailure(saved))
    return <ImportPhaseFailure kind="unknown" onStartOver={onStartOver} />;
  if (saved && failedValidation(saved)) {
    return (
      <ImportPhaseFailure
        kind="validation"
        onEdit={() => onRecovered(saved, false)}
        onKeepDraft={hasDraft ? () => onRecovered(saved, true) : undefined}
      />
    );
  }
  return (
    <section className="space-y-2" aria-live="polite">
      <p>
        {failed
          ? J.loadFailed
          : reason === "conflict" || saved
            ? J.batchChanged
            : J.unknownResponse}
      </p>
      {saved ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="button" onClick={() => onRecovered(saved, false)}>
            {J.openSavedMapping}
          </Button>
          {hasDraft && saved.status === "validating" && (
            <Button size="sm" type="button" disabled={busy} onClick={() => void check()}>
              {J.checkStatus}
            </Button>
          )}
          {hasDraft && saved.status === "ready" && (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => onRecovered(saved, true)}
            >
              {J.keepDraftMapping}
            </Button>
          )}
        </div>
      ) : (
        <Button size="sm" type="button" disabled={busy} onClick={() => void check()}>
          {J.checkStatus}
        </Button>
      )}
    </section>
  );
}
