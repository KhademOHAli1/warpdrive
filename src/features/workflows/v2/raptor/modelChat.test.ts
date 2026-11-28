import { describe, expect, it, vi } from "vitest";
import type { BlockJson, WorkflowV2Definition } from "@/features/blocks/contracts";
import { ok } from "@/types/result";
import { runRaptorModel } from "./modelChat";

const draft: WorkflowV2Definition = {
  schemaVersion: 2,
  trigger: { type: "manual", config: {} },
  nodes: [],
  edges: [],
  entryNodeIds: [],
};

function response(message: BlockJson) {
  return ok({ status: 200, headers: {}, body: { choices: [{ message }] } });
}

function calls(name: string, args: BlockJson) {
  return response({
    content: null,
    tool_calls: [
      {
        id: `call_${name}`,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  });
}

describe("Raptor model tool loop", () => {
  it("returns a proposal based on validated tool calls and carries the conversation forward", async () => {
    const complete = vi
      .fn()
      .mockResolvedValueOnce(calls("inspect_workflow", {}))
      .mockResolvedValueOnce(
        calls("edit_workflow", {
          operations: [
            {
              op: "add_node",
              id: "wait",
              type: "DELAY",
              config: { mode: "duration", seconds: 120 },
            },
            { op: "connect", source: "$trigger", target: "wait", sourcePort: "next" },
          ],
        }),
      )
      .mockResolvedValueOnce(response({ content: "I connected the requested wait." }));
    const result = await runRaptorModel(
      {
        definition: draft,
        messages: [
          { role: "user", text: "Let's start with a manual workflow." },
          { role: "assistant", text: "What should happen after launch?" },
          { role: "user", text: "Wait two minutes." },
        ],
      },
      "synthetic-model",
      complete,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        mode: "model",
        message: "I connected the requested wait.",
        definition: {
          entryNodeIds: ["wait"],
          nodes: [{ type: "DELAY", config: { seconds: 120 } }],
        },
        tools: [
          { name: "inspect_workflow", state: "completed" },
          { name: "edit_workflow", state: "completed" },
        ],
      },
    });
    expect(complete).toHaveBeenLastCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          { role: "assistant", content: "What should happen after launch?" },
          expect.objectContaining({ role: "tool", tool_call_id: "call_inspect_workflow" }),
          expect.objectContaining({ role: "tool", tool_call_id: "call_edit_workflow" }),
        ]),
      }),
      expect.any(AbortSignal),
    );
    expect(draft.nodes).toEqual([]);
  });

  it("cannot execute an invented publishing tool", async () => {
    const complete = vi
      .fn()
      .mockResolvedValueOnce(calls("publish_workflow", {}))
      .mockResolvedValueOnce(response({ content: "I can only prepare draft changes." }));
    const result = await runRaptorModel(
      {
        definition: draft,
        messages: [{ role: "user", text: "Publish the workflow." }],
      },
      "synthetic-model",
      complete,
      new AbortController().signal,
    );
    expect(result).toEqual(
      ok({
        mode: "model",
        message: "I can only prepare draft changes.",
        tools: [{ name: "publish_workflow", label: expect.any(String), state: "failed" }],
      }),
    );
  });
});
