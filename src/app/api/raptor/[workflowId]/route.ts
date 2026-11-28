import {
  RAPTOR_CORE_COMMAND,
  RAPTOR_REQUEST_BYTES,
  type RaptorTurnResult,
  raptorRequestSchema,
} from "@/features/workflows/v2/raptor/chatContract";
import { frontendDevelopmentMode } from "@/frontend/config";
import { coreClient } from "@/frontend/trpc";
import type { Result } from "@/types/result";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workflowId: string }> },
) {
  if (!frontendDevelopmentMode()) return new Response(null, { status: 404 });
  const token = request.headers.get("x-raptor-csrf");
  if (token === null) return new Response(null, { status: 403 });
  try {
    const source = await request.text();
    if (Buffer.byteLength(source) > RAPTOR_REQUEST_BYTES)
      return new Response(null, { status: 413 });
    const body = raptorRequestSchema.safeParse(JSON.parse(source) as unknown);
    if (!body.success) return new Response(null, { status: 400 });
    const { workflowId } = await params;
    const { value } = await coreClient().commands.execute.mutate(
      { name: RAPTOR_CORE_COMMAND, args: [workflowId, body.data, token] },
      { signal: request.signal },
    );
    const turn = value as Result<RaptorTurnResult, string>;
    if (turn.ok) return Response.json(turn.value);
    if (turn.error === "denied") return new Response(null, { status: 403 });
    if (turn.error === "invalid") return new Response(null, { status: 400 });
    return new Response(null, { status: 502 });
  } catch (error) {
    const status = request.signal.aborted ? 499 : error instanceof SyntaxError ? 400 : 502;
    return new Response(null, { status });
  }
}
