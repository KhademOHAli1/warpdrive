import { z } from "zod";
import type { WorkflowV2Definition } from "@/features/blocks/contracts";

export const RAPTOR_HISTORY_LIMIT = 24;
export const RAPTOR_MESSAGE_LIMIT = 4_000;
export const RAPTOR_REQUEST_BYTES = 700_000;
export const RAPTOR_CORE_COMMAND = "features/workflows/v2/raptor.raptorTurnAction";

const messages = z
  .array(
    z.strictObject({
      role: z.enum(["user", "assistant"]),
      text: z.string().trim().min(1).max(RAPTOR_MESSAGE_LIMIT),
    }),
  )
  .min(1)
  .max(RAPTOR_HISTORY_LIMIT);

export const raptorRequestSchema = z.strictObject({ messages, definition: z.unknown() });
export type RaptorChatMessage = z.infer<typeof messages>[number];
export type RaptorTurnRequest = { messages: RaptorChatMessage[]; definition: WorkflowV2Definition };
export type RaptorToolActivity = { name: string; label: string; state: "completed" | "failed" };
export type RaptorTurnResult = {
  mode: "model" | "local";
  message: string;
  definition?: WorkflowV2Definition;
  focusId?: string;
  tools?: RaptorToolActivity[];
};
