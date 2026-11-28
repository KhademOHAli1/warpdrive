import type { WorkflowV2Definition, WorkflowV2Node } from "@/features/blocks/contracts";
import { validateResolvedBlockConfig } from "@/features/blocks/schemas";
import { validateWorkflowV2 } from "@/features/blocks/validation";
import {
  arrangeStudio,
  freshId,
  insertStudioNodeOnEdge,
  removeStudioNode,
} from "../ui/studioModel";
import { websiteEnquiryLeadTemplate } from "../websiteEnquiryLeadTemplate";

export const raptorExamplePrompt = "Turn a website enquiry into a possible CRM lead.";

type Proposal = { message: string; definition?: WorkflowV2Definition; focusId?: string };

const websiteToLead =
  /^(?:(?:build|create) a workflow (?:to |that )?)?(?:(?:turn|convert)s? (?:a |an )?(?:new )?website (?:enquir(?:y|ies)|inquir(?:y|ies)|contact form submissions?) into (?:a )?(?:possible |potential )?(?:CRM )?leads?|(?:when|on) (?:a )?(?:new )?website (?:enquiry|inquiry|contact form submission)(?: is submitted| arrives)?,? create (?:a )?(?:possible |potential )?(?:CRM )?lead(?: in (?:the )?CRM)?)$/i;
const renameStep = /^rename (?:the step )?["“](.+?)["”] to ["“](.+?)["”]$/i;
const durationWords = /\b(\d+(?:\.\d+)?)\s*-?\s*(seconds?|minutes?|hours?|days?)\b/i;
const durationUnits = { second: 1, minute: 60, hour: 3600, day: 86400 };
const manualWait = /^(?:start|run|trigger) manually (?:and|then) wait (?:for )?#$/i;
const insertWait =
  /^(?:add|insert) (?:a )?(?:# (?:wait|delay)|(?:wait|delay) (?:of |for )?#) before (?:creating )?(?:the |a )?(?:CRM )?lead$/i;
const changeWait =
  /^(?:(?:change|set|update) (?:the )?(?:wait|delay) to|make (?:the )?(?:wait|delay|it)) #$/i;
const deleteWait = /^(?:remove|delete|skip) (?:the )?(?:wait|delay)$/i;
const startWithBlank = { message: "Open a blank workflow to use this starting point." };
const oneWait = { message: "The draft needs exactly one Wait step for this edit." };
const cannotValidate = {
  message:
    "Warpdrive could not validate the proposed graph. Review the existing connections and variables in the editor.",
};

function proposal(definition: WorkflowV2Definition, message: string, focusId: string): Proposal {
  const result = validateWorkflowV2(definition);
  return result.ok ? { definition: result.value, message, focusId } : cannotValidate;
}

function isBlank(draft: WorkflowV2Definition) {
  return (
    draft.trigger.type === "manual" &&
    Object.keys(draft.trigger.config).every((key) => key === "availability") &&
    (draft.trigger.config.availability === undefined ||
      draft.trigger.config.availability === "global") &&
    draft.nodes.length === 0 &&
    draft.edges.length === 0 &&
    draft.entryNodeIds.length === 0
  );
}

function replaceNode(draft: WorkflowV2Definition, node: WorkflowV2Node, message: string): Proposal {
  const nodes = draft.nodes.map((current) => (current.id === node.id ? node : current));
  return proposal({ ...draft, nodes }, message, node.id);
}

function uniqueWait(draft: WorkflowV2Definition): WorkflowV2Node | undefined {
  const [wait, other] = draft.nodes.filter((node) => node.type === "DELAY");
  return other === undefined ? wait : undefined;
}

function waitBeforeLead(draft: WorkflowV2Definition, wait: WorkflowV2Node): Proposal {
  const [lead, other] = draft.nodes.filter(
    (node) => node.type === "CREATE_RECORD" && node.config.objectName === "lead",
  );
  if (lead === undefined || other !== undefined) {
    return { message: "The draft needs one Create Lead step for this edit." };
  }
  const incoming = draft.edges.find((edge) => edge.target === lead.id);
  const next = insertStudioNodeOnEdge(draft, wait, incoming?.id ?? `$trigger:${lead.id}`);
  if (next === null) return cannotValidate;

  if (draft.layout !== undefined) {
    const layout = { ...arrangeStudio(draft).layout, ...draft.layout };
    const leadPosition = layout[lead.id];
    const sourcePosition = layout[incoming?.source ?? "$trigger"];
    if (leadPosition !== undefined && sourcePosition !== undefined) {
      layout[wait.id] = {
        x: Math.max(...Object.values(layout).map(({ x }) => x)) + 280,
        y: (sourcePosition.y + leadPosition.y) / 2,
      };
    }
    next.layout = layout;
  }
  return proposal(next, "I added a wait before the lead step.", wait.id);
}

function removeWait(draft: WorkflowV2Definition, wait: WorkflowV2Node): Proposal {
  const outgoing = draft.edges.filter((edge) => edge.source === wait.id);
  if (outgoing.length > 1) {
    return {
      message:
        "This wait has several outgoing connections. Remove it in the editor to review how each path reconnects.",
    };
  }
  const next = removeStudioNode(draft, wait.id);
  if (next.layout !== undefined) {
    next.layout = { ...next.layout };
    delete next.layout[wait.id];
  }
  const target = outgoing[0]?.target;
  if (target !== undefined) {
    const incoming = draft.edges.find((edge) => edge.target === wait.id);
    if (incoming !== undefined) next.edges.push({ ...incoming, target });
    else next.entryNodeIds = draft.entryNodeIds.map((id) => (id === wait.id ? target : id));
  }
  return proposal(
    next,
    "I removed the wait and kept the remaining steps connected.",
    target ?? "$trigger",
  );
}

function rename(draft: WorkflowV2Definition, from: string, to: string): Proposal {
  const name = to.trim();
  const previous = from.trim().toLowerCase();
  const [node, other] = draft.nodes.filter((item) => item.name.toLowerCase() === previous);
  if (node === undefined || other !== undefined) {
    return { message: "Use the exact name of one step on the canvas." };
  }
  if (name === node.name) return { message: "That step already has this name." };
  if (name.length < 1 || name.length > 100) {
    return { message: "Choose a step name from 1 to 100 characters." };
  }
  return replaceNode(draft, { ...node, name }, `I renamed the step to “${name}”.`);
}

function timedWait(draft: WorkflowV2Definition, request: string): Proposal | undefined {
  const [duration, amount, units] = durationWords.exec(request) ?? [];
  if (duration === undefined || amount === undefined || units === undefined) return;
  const intent = request.replace(duration, "#");
  const manual = manualWait.test(intent);
  const insert = insertWait.test(intent);
  const update = changeWait.test(intent);
  if (!manual && !insert && !update) return;
  if (manual && !isBlank(draft)) return startWithBlank;

  const unit = units.toLowerCase().replace(/s$/, "") as keyof typeof durationUnits;
  const config = { mode: "duration", seconds: Number(amount) * durationUnits[unit] };
  if (!validateResolvedBlockConfig("DELAY", config).success) {
    return { message: "Choose a whole number of seconds between 1 second and 365 days." };
  }
  if (update) {
    const wait = uniqueWait(draft);
    if (wait === undefined) return oneWait;
    if (wait.config.mode === "duration" && wait.config.seconds === config.seconds) {
      return { message: "The wait already has that duration." };
    }
    return replaceNode(draft, { ...wait, config }, `I changed the wait to ${duration}.`);
  }
  const wait: WorkflowV2Node = {
    id: freshId("wait"),
    type: "DELAY",
    version: 1,
    name: "Wait",
    config,
  };
  if (insert) return waitBeforeLead(draft, wait);
  return proposal(
    { schemaVersion: 2, trigger: draft.trigger, nodes: [wait], edges: [], entryNodeIds: [wait.id] },
    "I connected the manual trigger to a wait step.",
    wait.id,
  );
}

export function proposeRaptorEdit(draft: WorkflowV2Definition, text: string): Proposal {
  const raw = text
    .trim()
    .replace(/[.!?]$/, "")
    .replace(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?/i, "");
  const [, from, to] = renameStep.exec(raw) ?? [];
  if (from !== undefined && to !== undefined) return rename(draft, from, to);

  const request = raw.replace(/\s+/g, " ");
  if (websiteToLead.test(request)) {
    if (!isBlank(draft)) return startWithBlank;
    return proposal(
      websiteEnquiryLeadTemplate,
      "I connected a website enquiry webhook to a step that creates a possible CRM lead. The company becomes the lead title, and the enquiry ID identifies its source.",
      "create-lead",
    );
  }
  if (deleteWait.test(request)) {
    const wait = uniqueWait(draft);
    return wait === undefined ? oneWait : removeWait(draft, wait);
  }
  return (
    timedWait(draft, request) ?? {
      message:
        "Try the website enquiry example, “Start manually and wait 5 minutes”, “Add a 10-minute wait before creating the lead”, or rename a step using its name in quotes.",
    }
  );
}
