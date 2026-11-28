import { z } from "zod";
import { env } from "@/config/env";
import type { Db } from "@/db/client";
import { parseWorkflowV2Draft } from "@/features/blocks/validation";
import { guardCsrf } from "@/features/identity/actions/shared";
import { backendRequest } from "@/server/request";
import { createContext } from "@/server/trpc/context";
import { err, ok, type Result } from "@/types/result";
import { readWorkflowAiProvider } from "../aiActions";
import { authorizedWorkflow } from "../shared";
import { proposeRaptorEdit } from "./authoring";
import { resolveRaptorAuthoringMode } from "./availability";
import {
  RAPTOR_REQUEST_BYTES,
  type RaptorTurnRequest,
  type RaptorTurnResult,
  raptorRequestSchema,
} from "./chatContract";
import { runRaptorModel } from "./modelChat";

const MAX_ACTIVE_MODEL_TURNS = 2;
let activeModelTurns = 0;

async function tryModelTurn(db: Db, request: RaptorTurnRequest, signal: AbortSignal) {
  if (activeModelTurns >= MAX_ACTIVE_MODEL_TURNS) return err("busy");
  activeModelTurns += 1;
  try {
    const provider = await readWorkflowAiProvider(db);
    const model = provider?.defaultModel;
    if (provider && model != null && model !== "" && provider.models.includes(model)) {
      return await runRaptorModel(request, model, provider.request, signal);
    }
  } finally {
    activeModelTurns -= 1;
  }
}

export async function raptorTurnAction(
  workflowId: unknown,
  input: unknown,
  token: unknown,
): Promise<Result<RaptorTurnResult, string>> {
  const mode = resolveRaptorAuthoringMode(env.NODE_ENV, env.RAPTOR_AUTHORING_MODE);
  if (mode === "disabled" || typeof token !== "string" || !(await guardCsrf(token)).ok) {
    return err("denied");
  }
  const id = z.uuid().safeParse(workflowId);
  if (!id.success) return err("invalid");

  const ctx = await createContext();
  if (ctx.actor === null) return err("denied");
  const request = raptorRequestSchema.safeParse(input);
  if (!request.success) return err("invalid");
  // Core also accepts direct compatibility commands. Apply the Raptor budget
  // independently of the Web route, before interpreting the draft graph.
  try {
    const payload = JSON.stringify(request.data);
    if (Buffer.byteLength(payload) > RAPTOR_REQUEST_BYTES) return err("too_large");
  } catch {
    return err("invalid");
  }
  const last = request.data.messages.at(-1);
  const draft = parseWorkflowV2Draft(request.data.definition);
  if (last?.role !== "user" || !draft.ok) return err("invalid");

  const timeout = AbortSignal.timeout(45_000);
  const parent = backendRequest()?.request.signal;
  const signal = parent === undefined ? timeout : AbortSignal.any([parent, timeout]);
  const access = await authorizedWorkflow(ctx.db, ctx.actor, id.data, "edit", signal);
  if (!access.ok || access.value.workflow.archivedAt !== null) return err("denied");

  if (mode === "model") {
    const result = await tryModelTurn(
      ctx.db,
      { messages: request.data.messages, definition: draft.value },
      signal,
    );
    if (result !== undefined) return result;
  }

  const proposal = proposeRaptorEdit(draft.value, last.text);
  return ok({
    ...proposal,
    mode: "local",
    tools:
      proposal.definition === undefined
        ? []
        : [{ name: "validate_workflow", label: "Validated draft graph", state: "completed" }],
  });
}
