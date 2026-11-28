import { z } from "zod";
import { env } from "@/config/env";
import { parseWorkflowV2Draft } from "@/features/blocks/validation";
import { guardCsrf } from "@/features/identity/actions/shared";
import { backendRequest } from "@/server/request";
import { createContext } from "@/server/trpc/context";
import { err, ok, type Result } from "@/types/result";
import { readWorkflowAiProvider } from "../aiActions";
import { authorizedWorkflow } from "../shared";
import { proposeRaptorEdit } from "./authoring";
import { type RaptorTurnResult, raptorRequestSchema } from "./chatContract";
import { runRaptorModel } from "./modelChat";

export async function raptorTurnAction(
  workflowId: unknown,
  input: unknown,
  token: unknown,
): Promise<Result<RaptorTurnResult, string>> {
  if (env.NODE_ENV !== "development" || typeof token !== "string" || !(await guardCsrf(token)).ok) {
    return err("denied");
  }
  const id = z.uuid().safeParse(workflowId);
  const request = raptorRequestSchema.safeParse(input);
  if (!id.success || !request.success) return err("invalid");
  const last = request.data.messages.at(-1);
  const draft = parseWorkflowV2Draft(request.data.definition);
  if (last?.role !== "user" || !draft.ok) return err("invalid");

  const ctx = await createContext();
  if (ctx.actor === null) return err("denied");
  const timeout = AbortSignal.timeout(45_000);
  const parent = backendRequest()?.request.signal;
  const signal = parent === undefined ? timeout : AbortSignal.any([parent, timeout]);
  const access = await authorizedWorkflow(ctx.db, ctx.actor, id.data, "edit", signal);
  if (!access.ok || access.value.workflow.archivedAt !== null) return err("denied");

  const provider = await readWorkflowAiProvider(ctx.db);
  if (
    provider?.defaultModel !== null &&
    provider?.defaultModel !== undefined &&
    provider.models.includes(provider.defaultModel)
  ) {
    return runRaptorModel(
      { messages: request.data.messages, definition: draft.value },
      provider.defaultModel,
      provider.request,
      signal,
    );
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
