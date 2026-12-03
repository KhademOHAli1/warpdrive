"use client";
import { useActionError } from "@/components/shell/ActionErrorProvider";
import { Button } from "@/components/ui/Button";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";
import { undoImportAction } from "@/features/import/actions";
import type { BatchSummary } from "@/features/import/results";
import { trpc } from "@/lib/trpc-client";
import { readCsrfToken } from "@/utils/csrfCookie";
import {
  SETTINGS_TABLE_CELL,
  SETTINGS_TABLE_HEAD,
  SETTINGS_TABLE_HEADER_CELL,
  SETTINGS_TABLE_ROW,
  SettingsCard,
  SettingsCardBody,
} from "../SettingsSurface";
import { ImportQueryFeedback } from "./ImportQueryFeedback";

function RowActions({
  batch,
  onUndo,
}: {
  batch: BatchSummary;
  onUndo: (id: string) => void;
}): React.ReactNode {
  const L = useSettingsMessages();
  const IMP = L.importer;

  const undoable = batch.status === "completed" || batch.status === "partial";
  return (
    <span className="space-x-3">
      {(batch.errorRows > 0 || batch.warnedRows > 0) && (
        <a
          href={`/settings/import/${batch.id}/errors.csv`}
          className="text-primary hover:underline"
        >
          {IMP.downloadErrors}
        </a>
      )}
      {batch.undoneAt !== null && <span className="text-muted-foreground">{IMP.undone}</span>}
      {batch.undoneAt === null && undoable && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onUndo(batch.id)}
          className="relative h-auto px-0 py-0 font-normal text-primary hover:bg-transparent hover:underline after:absolute after:left-0 after:top-1/2 after:h-10 after:w-full after:-translate-y-1/2 after:content-['']"
        >
          {IMP.undo}
        </Button>
      )}
    </span>
  );
}

export function ImportHistory(): React.ReactNode {
  const L = useSettingsMessages();
  const IMP = L.importer;

  const targetLabels: Record<string, string> = {
    person: IMP.person,
    organization: IMP.organization,
    deal: IMP.deal,
    lead: IMP.lead,
    activity: IMP.activity,
  };
  const utils = trpc.useUtils();
  const reportError = useActionError();
  const query = trpc.import.listBatches.useQuery();
  const batches = query.data;
  const emptyReadPending = batches?.length === 0 && query.isFetching;

  async function onUndo(batchId: string): Promise<void> {
    const r = await undoImportAction(batchId, readCsrfToken());
    if (r.ok) await utils.import.listBatches.invalidate();
    else reportError(r.error.id);
  }

  return (
    <div className="space-y-4">
      {(batches === undefined || query.isError || emptyReadPending) && (
        <ImportQueryFeedback
          loadingLabel={L._extra.importJourney.loadingHistory}
          failed={query.isError}
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      )}
      {batches !== undefined &&
        (batches.length === 0 ? (
          !query.isError &&
          !query.isFetching && (
            <SettingsCard>
              <SettingsCardBody>
                <p className="text-sm text-muted-foreground">{IMP.historyEmpty}</p>
              </SettingsCardBody>
            </SettingsCard>
          )
        ) : (
          <SettingsCard className="overflow-x-auto shadow-none">
            <table className="w-full min-w-[720px] text-sm">
              <thead className={SETTINGS_TABLE_HEAD}>
                <tr className="border-b">
                  <th className={SETTINGS_TABLE_HEADER_CELL}>{IMP.colFile}</th>
                  <th className={SETTINGS_TABLE_HEADER_CELL}>{IMP.colTarget}</th>
                  <th className={SETTINGS_TABLE_HEADER_CELL}>{IMP.colStatus}</th>
                  <th className={SETTINGS_TABLE_HEADER_CELL}>{IMP.colResult}</th>
                  <th className={SETTINGS_TABLE_HEADER_CELL}>{IMP.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className={SETTINGS_TABLE_ROW}>
                    <td className={SETTINGS_TABLE_CELL}>{b.filename}</td>
                    <td className={SETTINGS_TABLE_CELL}>
                      {targetLabels[b.targetEntity] ?? b.targetEntity}
                    </td>
                    <td className={SETTINGS_TABLE_CELL}>{L._labels.importStatus[b.status]}</td>
                    <td className={`${SETTINGS_TABLE_CELL} tabular-nums`}>
                      {b.result === undefined
                        ? L._extra.importJourney.splitUnavailable
                        : IMP.result(b.result.imported, b.result.skipped, b.result.invalid)}
                    </td>
                    <td className={`${SETTINGS_TABLE_CELL} text-right`}>
                      <RowActions batch={b} onUndo={(id) => void onUndo(id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SettingsCard>
        ))}
    </div>
  );
}
