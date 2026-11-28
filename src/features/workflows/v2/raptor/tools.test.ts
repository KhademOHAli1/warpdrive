import { describe, expect, it } from "vitest";
import {
  ACTION_BLOCK_KINDS,
  TRIGGER_BLOCK_KINDS,
  type WorkflowV2Definition,
} from "@/features/blocks/contracts";
import { validateWorkflowV2 } from "@/features/blocks/validation";
import { arrangeStudio } from "../ui/studioModel";
import { websiteEnquiryLeadTemplate } from "../websiteEnquiryLeadTemplate";
import { raptorTools, runRaptorTool } from "./tools";

const blank: WorkflowV2Definition = {
  schemaVersion: 2,
  trigger: { type: "manual", config: {} },
  nodes: [],
  edges: [],
  entryNodeIds: [],
};

function edit(draft: WorkflowV2Definition, ...operations: unknown[]) {
  return runRaptorTool("edit_workflow", { operations }, draft);
}

describe("Raptor draft tools", () => {
  it("describes every registered action and trigger using the app catalog", () => {
    expect(raptorTools.map(({ function: tool }) => tool.name)).toEqual([
      "describe_blocks",
      "inspect_workflow",
      "edit_workflow",
    ]);
    const description = runRaptorTool("describe_blocks", {}, blank);
    expect(description.output).toEqual({
      blocks: [...ACTION_BLOCK_KINDS, ...TRIGGER_BLOCK_KINDS].map((type) =>
        expect.objectContaining({ type, name: expect.any(String) }),
      ),
    });
    for (const type of [...ACTION_BLOCK_KINDS, ...TRIGGER_BLOCK_KINDS]) {
      expect(runRaptorTool("describe_blocks", { type }, blank)).toMatchObject({
        ok: true,
        output: { type, defaults: expect.any(Object), outputPorts: expect.any(Array) },
      });
    }
  });

  it("builds a connected workflow with named branch ports and upstream bindings", () => {
    const proposed = edit(
      blank,
      { op: "set_trigger", type: "record.created", config: { objectName: "lead" } },
      {
        op: "add_node",
        type: "IF_ELSE",
        id: "triage",
        name: "Triage lead",
        config: {
          branches: [{ id: "web", condition: { left: "web", operator: "eq", right: "web" } }],
        },
      },
      {
        op: "add_node",
        type: "CREATE_RECORD",
        id: "activity",
        config: {
          objectName: "activity",
          fields: { title: { kind: "reference", nodeId: "$trigger", path: ["record", "title"] } },
        },
      },
      { op: "connect", source: "$trigger", target: "triage" },
      { op: "connect", source: "triage", target: "activity", sourcePort: "web" },
    );
    expect(proposed.definition).toMatchObject({
      trigger: { type: "record.created", config: { objectName: "lead" } },
      entryNodeIds: ["triage"],
      edges: [{ source: "triage", target: "activity", sourcePort: "web" }],
    });
    expect(validateWorkflowV2(proposed.definition).ok).toBe(true);
    expect(proposed.focusId).toBe("activity");
    expect(blank.nodes).toEqual([]);
  });

  it("inserts and bypasses a step without moving existing steps or losing sibling fields", () => {
    const original = arrangeStudio(websiteEnquiryLeadTemplate);
    const inserted = edit(original, {
      op: "insert_node",
      edgeId: "$trigger:create-lead",
      id: "delay",
      type: "DELAY",
      config: { mode: "duration", seconds: 600 },
    }).definition;
    if (inserted === undefined) throw new Error("Expected a valid insertion");
    expect(inserted.entryNodeIds).toEqual(["delay"]);
    expect(inserted.edges).toMatchObject([
      { source: "delay", target: "create-lead", sourcePort: "next" },
    ]);
    expect(inserted.layout).toMatchObject(original.layout ?? {});
    expect(inserted.layout?.delay).toBeDefined();

    const updated = edit(inserted, {
      op: "update_node",
      id: "create-lead",
      name: "Create qualified lead",
      config: { fields: { sourceOrigin: "qualification" } },
    }).definition;
    if (updated === undefined) throw new Error("Expected a valid config patch");
    expect(updated.nodes[0]).toMatchObject({
      name: "Create qualified lead",
      config: {
        fields: {
          ...websiteEnquiryLeadTemplate.nodes[0]?.config.fields,
          sourceOrigin: "qualification",
        },
      },
    });
    expect(updated.layout).toEqual(inserted.layout);
    expect(edit(inserted, { op: "delete_node", id: "delay", bypass: true }).definition).toEqual(
      original,
    );
  });

  it("duplicates a connected step and moves one canvas item while preserving neighbors", () => {
    const original = arrangeStudio(websiteEnquiryLeadTemplate);
    const proposed = edit(
      original,
      { op: "duplicate_node", id: "create-lead", newId: "second-lead", name: "Second lead" },
      { op: "connect", source: "$trigger", target: "second-lead" },
      { op: "move_node", id: "second-lead", x: 300, y: 240 },
    );
    expect(proposed.definition?.entryNodeIds).toEqual(["create-lead", "second-lead"]);
    expect(proposed.definition?.nodes[1]).toMatchObject({
      id: "second-lead",
      name: "Second lead",
      config: websiteEnquiryLeadTemplate.nodes[0]?.config,
    });
    expect(proposed.definition?.layout).toEqual({
      ...original.layout,
      "second-lead": { x: 300, y: 240 },
    });
    const movedTrigger = edit(websiteEnquiryLeadTemplate, {
      op: "move_node",
      id: "$trigger",
      x: 70,
      y: 30,
    });
    expect(movedTrigger.definition?.layout).toEqual({
      ...original.layout,
      $trigger: { x: 70, y: 30 },
    });
    expect(edit(original, { op: "move_node", id: "$trigger", x: 10 ** 6, y: 0 }).ok).toBe(false);
    expect(edit(original, { op: "duplicate_node", id: "create-lead", newId: "orphan" }).ok).toBe(
      false,
    );
  });

  it("rejects joins, incomplete batches and removal of an ancestor used by a binding", () => {
    const inserted = edit(websiteEnquiryLeadTemplate, {
      op: "insert_node",
      edgeId: "$trigger:create-lead",
      id: "delay",
      type: "DELAY",
    }).definition;
    if (inserted === undefined) throw new Error("Expected a valid insertion");
    const bound = edit(inserted, {
      op: "update_node",
      id: "create-lead",
      config: { fields: { title: { kind: "reference", nodeId: "delay", path: ["resumedAt"] } } },
    }).definition;
    if (bound === undefined) throw new Error("Expected a valid binding");
    expect(edit(bound, { op: "delete_node", id: "delay", bypass: true })).toMatchObject({
      ok: false,
      output: { error: "E_WORKFLOW_V2_REFERENCE" },
    });
    expect(edit(inserted, { op: "connect", source: "$trigger", target: "create-lead" }).ok).toBe(
      false,
    );
    expect(edit(inserted, { op: "disconnect", edgeId: "$trigger:delay" })).toMatchObject({
      ok: false,
      output: { error: "E_WORKFLOW_V2_UNREACHABLE" },
    });
    expect(
      edit(
        inserted,
        { op: "disconnect", edgeId: "$trigger:delay" },
        { op: "connect", source: "$trigger", target: "delay" },
        { op: "arrange" },
      ).definition,
    ).toMatchObject({ entryNodeIds: ["delay"], layout: expect.any(Object) });
  });

  it("keeps credentials and arbitrary payloads out of tool output and preserves opaque draft settings", () => {
    const draft: WorkflowV2Definition = {
      ...blank,
      trigger: {
        type: "webhook",
        config: { authentication: "api_key", apiKeyHash: "hidden-digest" },
      },
      nodes: [
        {
          id: "request",
          type: "HTTP_REQUEST",
          name: "Bearer hidden-name",
          version: 1,
          config: {
            method: "GET",
            url: "https://fixture.example/?key=private-url-value",
            headers: { Authorization: "Bearer private-header-value", Accept: "application/json" },
            body: { notes: "hidden-notes" },
          },
        },
      ],
      entryNodeIds: ["request"],
    };
    expect(runRaptorTool("inspect_workflow", {}, draft).output).toEqual({
      schemaVersion: 2,
      trigger: { type: "webhook", config: { authentication: "api_key" } },
      nodes: [
        {
          id: "request",
          name: "Http Request",
          type: "HTTP_REQUEST",
          config: { method: "GET" },
          outputPorts: ["next"],
        },
      ],
      edges: [
        { id: "$trigger:request", source: "$trigger", target: "request", sourcePort: "next" },
      ],
      entryNodeIds: ["request"],
    });
    const updated = edit(draft, {
      op: "update_node",
      id: "request",
      config: { headers: { Accept: "text/plain" } },
    });
    expect(updated.definition?.nodes[0]?.config.headers).toEqual({
      Accept: "text/plain",
      Authorization: "Bearer private-header-value",
    });
    expect(JSON.stringify(updated.output)).not.toContain("hidden-name");
    expect(
      edit(draft, { op: "set_trigger", type: "webhook", config: { apiKeyHash: "replace" } }).ok,
    ).toBe(false);
    expect(
      edit(draft, { op: "update_node", id: "request", removeConfigKeys: ["headers"] }).ok,
    ).toBe(false);
    expect(edit(draft, { op: "duplicate_node", id: "request", newId: "copy" }).ok).toBe(false);
  });

  it("rejects wrong types, polluted JSON and operations beyond draft editing", () => {
    expect(
      edit(blank, { op: "add_node", id: "invalid", type: "DELAY", config: { seconds: 0 } }).ok,
    ).toBe(false);
    const payload = JSON.parse(
      '{"operations":[{"op":"add_node","id":"pollution","type":"DELAY","config":{"__proto__":{"polluted":true}}}]}',
    );
    expect(runRaptorTool("edit_workflow", payload, blank)).toMatchObject({
      ok: false,
      output: { error: "invalid_arguments" },
    });
    expect(runRaptorTool("publish_workflow", {}, blank)).toMatchObject({
      ok: false,
      output: { error: "unknown_tool" },
    });
    expect(runRaptorTool("inspect_workflow", { run: true }, blank).ok).toBe(false);
  });
});
