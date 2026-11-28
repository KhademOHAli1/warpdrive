import { describe, expect, it } from "vitest";
import { resolveBlockConfig } from "@/features/blocks/bindings";
import type { WorkflowV2Definition } from "@/features/blocks/contracts";
import { validateResolvedBlockConfig } from "@/features/blocks/schemas";
import { arrangeStudio } from "../ui/studioModel";
import { websiteEnquiryLeadTemplate } from "../websiteEnquiryLeadTemplate";
import { proposeRaptorEdit, raptorExamplePrompt } from "./authoring";

const blank: WorkflowV2Definition = {
  schemaVersion: 2,
  trigger: { type: "manual", config: {} },
  nodes: [],
  edges: [],
  entryNodeIds: [],
};

describe("Raptor proposals", () => {
  it("binds a synthetic enquiry to a valid CRM lead configuration", () => {
    const draft = proposeRaptorEdit(blank, raptorExamplePrompt).definition;
    expect(draft).toEqual(websiteEnquiryLeadTemplate);
    expect(
      proposeRaptorEdit(blank, "Could you turn a new website inquiry into a potential CRM lead?")
        .definition,
    ).toEqual(websiteEnquiryLeadTemplate);
    const lead = draft?.nodes[0];
    if (lead === undefined) throw new Error("Expected a website enquiry proposal");
    const inquiry = {
      inquiryId: "f84784bf-67c5-4e9d-a5f3-d6d160b06b15",
      company: "Example Engineering",
    };
    const result = resolveBlockConfig(lead.config, {}, [], inquiry);
    expect(result).toEqual({
      ok: true,
      value: {
        objectName: "lead",
        fields: {
          title: inquiry.company,
          sourceChannel: "web_form",
          sourceChannelId: inquiry.inquiryId,
          sourceOrigin: "website_contact",
        },
      },
    });
    expect(result.ok && validateResolvedBlockConfig("CREATE_RECORD", result.value).success).toBe(
      true,
    );
  });

  it("adds, changes and removes a wait without moving the existing nodes", () => {
    const original = arrangeStudio(websiteEnquiryLeadTemplate);
    const inserted = proposeRaptorEdit(original, "Add a 10-minute wait before creating the lead.");
    if (inserted.definition === undefined || inserted.focusId === undefined) {
      throw new Error("Expected a wait insertion proposal");
    }
    const wait = inserted.focusId;
    const adjusted = proposeRaptorEdit(
      inserted.definition,
      "Change the wait to 5 minutes.",
    ).definition;
    expect(adjusted?.nodes.find((node) => node.id === wait)?.config.seconds).toBe(300);
    expect(adjusted?.edges).toEqual(inserted.definition.edges);
    expect(adjusted?.layout).toMatchObject(original.layout ?? {});
    expect(adjusted?.layout?.[wait]).toBeDefined();

    const removed = proposeRaptorEdit(inserted.definition, "Remove the wait.").definition;
    expect(removed).toEqual(original);
  });

  it("rejects unsupported, destructive and invalid changes without replacing the draft", () => {
    expect(
      proposeRaptorEdit(websiteEnquiryLeadTemplate, raptorExamplePrompt).definition,
    ).toBeUndefined();
    expect(proposeRaptorEdit(blank, "Publish this workflow.").definition).toBeUndefined();
    expect(
      proposeRaptorEdit(blank, "Start manually and wait 2.5 seconds.").definition,
    ).toBeUndefined();
    expect(
      proposeRaptorEdit(blank, "Start manually and wait 5 minutes.").definition?.nodes,
    ).toEqual([
      expect.objectContaining({ type: "DELAY", config: { mode: "duration", seconds: 300 } }),
    ]);
    const draft = proposeRaptorEdit(
      websiteEnquiryLeadTemplate,
      "Add a 10-minute wait before the lead.",
    ).definition;
    if (draft === undefined) throw new Error("Expected a wait insertion proposal");
    const [wait] = draft.entryNodeIds;
    if (wait === undefined) throw new Error("Expected the wait to be connected to the trigger");
    const withReference: WorkflowV2Definition = {
      ...draft,
      nodes: draft.nodes.map((node) =>
        node.id === "create-lead"
          ? {
              ...node,
              config: {
                ...node.config,
                timestamp: { kind: "reference", nodeId: wait, path: ["resumedAt"] },
              },
            }
          : node,
      ),
    };
    expect(proposeRaptorEdit(withReference, "Remove the wait.").definition).toBeUndefined();
  });
});
