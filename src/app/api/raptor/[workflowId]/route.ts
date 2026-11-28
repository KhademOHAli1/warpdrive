import {
  RAPTOR_CORE_COMMAND,
  RAPTOR_REQUEST_BYTES,
  type RaptorTurnResult,
  raptorRequestSchema,
} from "@/features/workflows/v2/raptor/chatContract";
import { raptorAuthoringMode } from "@/frontend/config";
import { coreClient } from "@/frontend/trpc";
import { err, ok, type Result } from "@/types/result";

const headers = { "cache-control": "private, no-store" };

function empty(status: number) {
  return new Response(null, { status, headers });
}

async function readBody(request: Request): Promise<Result<unknown, number>> {
  if (Number(request.headers.get("content-length")) > RAPTOR_REQUEST_BYTES) return err(413);
  const reader = request.body?.getReader();
  if (reader === undefined) return err(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > RAPTOR_REQUEST_BYTES) {
        void reader.cancel().catch(() => undefined);
        return err(413);
      }
      chunks.push(part.value);
    }
    return ok(JSON.parse(Buffer.concat(chunks, size).toString("utf8")) as unknown);
  } catch {
    return err(request.signal.aborted ? 499 : 400);
  } finally {
    reader.releaseLock();
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workflowId: string }> },
) {
  if (raptorAuthoringMode() === "disabled") return empty(404);
  const token = request.headers.get("x-raptor-csrf");
  if (token === null || token === "") return empty(403);
  try {
    const source = await readBody(request);
    if (!source.ok) return empty(source.error);
    const body = raptorRequestSchema.safeParse(source.value);
    if (!body.success) return empty(400);
    const { workflowId } = await params;
    const { value } = await coreClient({ writableCookies: true }).commands.execute.mutate(
      { name: RAPTOR_CORE_COMMAND, args: [workflowId, body.data, token] },
      { signal: request.signal },
    );
    const turn = value as Result<RaptorTurnResult, string>;
    if (turn.ok) return Response.json(turn.value, { headers });
    if (turn.error === "denied") return empty(403);
    if (turn.error === "invalid") return empty(400);
    if (turn.error === "too_large") return empty(413);
    if (turn.error === "busy") return empty(429);
    return empty(502);
  } catch {
    return empty(request.signal.aborted ? 499 : 502);
  }
}
