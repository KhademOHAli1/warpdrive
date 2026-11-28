import { AppError, ERROR_IDS } from "@/constants/errorIds";
import { readCsrfToken } from "@/utils/csrfCookie";
import type { RaptorTurnRequest, RaptorTurnResult } from "./chatContract";

export async function sendRaptorTurn(
  workflowId: string,
  request: RaptorTurnRequest,
  signal: AbortSignal,
): Promise<RaptorTurnResult> {
  const token = readCsrfToken();
  const response = await fetch(`/api/raptor/${encodeURIComponent(workflowId)}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-raptor-csrf": token ?? "" },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) throw new AppError(ERROR_IDS.WORKFLOW_NOT_READY, "Raptor's turn failed.");
  return response.json() as Promise<RaptorTurnResult>;
}
