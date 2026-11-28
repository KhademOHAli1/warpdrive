import { z } from "zod";
import { resolveBlockConfig } from "@/features/blocks/bindings";
import { findSharedBlock, sharedBlockCatalog } from "@/features/blocks/catalog";
import {
  ACTION_BLOCK_KINDS,
  type BlockJson,
  type BlockOutput,
  TRIGGER_BLOCK_KINDS,
  type TriggerBlockKind,
  type WorkflowV2Definition,
  type WorkflowV2Node,
} from "@/features/blocks/contracts";
import {
  blockOutputSchema,
  boundedBlockJson,
  resolvedBlockConfigSchemas,
  validateResolvedBlockConfig,
} from "@/features/blocks/schemas";
import {
  outputPorts,
  parseWorkflowV2Draft,
  validateWorkflowV2,
} from "@/features/blocks/validation";
import { validSchedule } from "../cron";
import { validResponseSchema } from "../responseSchema";
import {
  arrangeStudio,
  connectStudioNodes,
  duplicateStudioNode,
  initialConfig,
  insertStudioNodeOnEdge,
  removeStudioNode,
} from "../ui/studioModel";

const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/u);
const sourceId = z.union([identifier, z.literal("$trigger")]);
const edgeId = z.union([identifier, z.string().regex(/^\$trigger:[a-zA-Z0-9_-]{1,100}$/u)]);
const configInput = z.record(z.string().max(200), z.unknown());
const nameInput = z.string().trim().min(1).max(100);
const coordinate = z.number().min(-100_000).max(100_000);
const configEdit = {
  config: configInput.optional(),
  removeConfigKeys: z.array(z.string().min(1).max(200)).max(40).optional(),
};
const newNode = {
  id: identifier,
  type: z.enum(ACTION_BLOCK_KINDS),
  name: nameInput.optional(),
  config: configInput.optional(),
};
const operationInput = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("set_trigger"),
    type: z.enum(TRIGGER_BLOCK_KINDS),
    ...configEdit,
  }),
  z.strictObject({ op: z.literal("add_node"), ...newNode }),
  z.strictObject({ op: z.literal("insert_node"), edgeId, ...newNode }),
  z.strictObject({
    op: z.literal("update_node"),
    id: identifier,
    name: nameInput.optional(),
    ...configEdit,
  }),
  z.strictObject({
    op: z.literal("connect"),
    source: sourceId,
    target: identifier,
    sourcePort: z.string().min(1).max(100).optional(),
  }),
  z.strictObject({ op: z.literal("disconnect"), edgeId }),
  z.strictObject({ op: z.literal("delete_node"), id: identifier, bypass: z.boolean().optional() }),
  z.strictObject({ op: z.literal("move_node"), id: sourceId, x: coordinate, y: coordinate }),
  z.strictObject({
    op: z.literal("duplicate_node"),
    id: identifier,
    newId: identifier,
    name: nameInput.optional(),
  }),
  z.strictObject({ op: z.literal("arrange") }),
]);

const describeInput = z.strictObject({ type: z.string().min(1).max(100).optional() });
const inspectInput = z.strictObject({});
const editInput = z.strictObject({ operations: z.array(operationInput).min(1).max(40) });
type Operation = z.infer<typeof operationInput>;

function jsonSchema(schema: z.ZodType): BlockOutput {
  return JSON.parse(
    JSON.stringify(
      z.toJSONSchema(schema, {
        target: "draft-7",
        unrepresentable: "any",
      }),
    ),
  ) as BlockOutput;
}

function tool(name: string, description: string, input: z.ZodType) {
  return {
    type: "function" as const,
    function: {
      name,
      description,
      parameters: jsonSchema(input),
    },
  };
}

export const raptorTools = [
  tool(
    "describe_blocks",
    "List every workflow block, or provide a block type to see configuration, defaults, and output ports.",
    describeInput,
  ),
  tool(
    "inspect_workflow",
    "Inspect the draft's steps, ports, connections, and safe settings. Sensitive payloads and credentials are omitted.",
    inspectInput,
  ),
  tool(
    "edit_workflow",
    "Propose one atomic batch of draft-only edits. Use stable IDs, connect every added or duplicated step, and use $trigger as a source. A target can have one incoming path. Disconnect first if moving an existing path, or use insert_node with an existing edge ID. Use update_node to merge configuration, removeConfigKeys to clear top-level keys, and delete_node with bypass:true to reconnect its incoming and outgoing paths. Use move_node for one canvas position and arrange for all positions. Block inputs may reference upstream values using {kind:'reference',nodeId:'$trigger',path:['field']}. Configure credentials in the editor.",
    editInput,
  ),
];

type RaptorToolResult = {
  ok: boolean;
  message: string;
  output: BlockJson;
  definition?: WorkflowV2Definition;
  focusId?: string;
};

const triggerDefaults: Record<TriggerBlockKind, BlockOutput> = {
  manual: { availability: "global" },
  schedule: { mode: "interval", intervalMinutes: 60 },
  webhook: { authentication: "api_key", responseSchema: { type: "object", properties: {} } },
  "record.created": { objectName: "deal" },
  "record.updated": { objectName: "deal", updatedFields: [] },
  "record.deleted": { objectName: "deal" },
  "record.created_or_updated": { objectName: "deal", updatedFields: [] },
  "newsletter.identity.verified": {},
  "newsletter.consent.confirmed": {},
  "newsletter.consent.revoked": {},
};
const entities = ["deal", "lead", "person", "organization", "activity"] as const;
const triggerDetails: Record<TriggerBlockKind, string> = {
  manual: "availability is global, single, or bulk. Single and bulk require a CRM objectName.",
  schedule:
    "Use {mode:'interval',intervalMinutes:60} or {mode:'cron',cron:'0 9 * * 1-5',timeZone:'Europe/Berlin'}.",
  webhook:
    "Use authentication: 'api_key' and optionally a responseSchema JSON schema for the example payload. Create the key separately in the editor. The draft cannot receive requests until published.",
  "record.created": "Set objectName to deal, lead, person, organization, or activity.",
  "record.updated": "Set objectName and optionally an updatedFields array of field keys.",
  "record.deleted": "Set objectName to deal, lead, person, organization, or activity.",
  "record.created_or_updated":
    "Set objectName and optionally an updatedFields array of field keys.",
  "newsletter.identity.verified": "This trigger has no configuration.",
  "newsletter.consent.confirmed":
    "An optional integer listId restricts this trigger to one newsletter list.",
  "newsletter.consent.revoked":
    "An optional integer listId restricts this trigger to one newsletter list.",
};

function blockLabel(type: string): string {
  if (type === "DELAY") return "Wait";
  return type
    .toLowerCase()
    .split(/[_.]/u)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ");
}

function failure(error: string, message: string): RaptorToolResult {
  return { ok: false, message, output: { error, message } };
}

function success(message: string, output: BlockJson): RaptorToolResult {
  return { ok: true, message, output };
}

function isAction(type: string): type is WorkflowV2Node["type"] {
  return ACTION_BLOCK_KINDS.some((kind) => kind === type);
}

function describe(type?: string): RaptorToolResult {
  if (type === undefined) {
    return success("Listed workflow blocks.", {
      blocks: sharedBlockCatalog
        .filter((block) => block.workflowAllowed)
        .map((block) => ({
          type: block.id,
          name: blockLabel(block.id),
          category: block.category,
          effect: block.effect,
        })),
    });
  }
  const block = findSharedBlock(type);
  if (block === undefined) return failure("unknown_block", "That block is unavailable.");
  const name = blockLabel(block.id);
  if (isAction(block.id)) {
    const defaults = initialConfig(block.id);
    return success(`Described ${name}.`, {
      type: block.id,
      name,
      category: block.category,
      effect: block.effect,
      defaults,
      resolvedConfiguration: jsonSchema(resolvedBlockConfigSchemas[block.id]),
      outputPorts: outputPorts({
        id: "example",
        type: block.id,
        name,
        version: 1,
        config: defaults,
      }),
    });
  }
  return success(`Described ${name}.`, {
    type: block.id,
    name,
    category: block.category,
    defaults: triggerDefaults[block.id],
    configuration: triggerDetails[block.id],
    outputPorts: ["next"],
  });
}

const safeChoice = z.enum([
  ...entities,
  "global",
  "single",
  "bulk",
  "interval",
  "cron",
  "duration",
  "date",
  "api_key",
  "none",
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "RANDOM",
  "ROUND_ROBIN",
  "LOAD_BALANCED",
]);
const safeFields = z.object({
  objectName: safeChoice.optional(),
  availability: safeChoice.optional(),
  authentication: safeChoice.optional(),
  mode: safeChoice.optional(),
  method: safeChoice.optional(),
  selectionMode: safeChoice.optional(),
  seconds: z.number().finite().optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  intervalMinutes: z.number().finite().optional(),
  limit: z.number().finite().optional(),
  offset: z.number().finite().optional(),
  timeoutSeconds: z.number().finite().optional(),
  listId: z.number().finite().optional(),
  shouldContinueOnIterationFailure: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  allDay: z.boolean().optional(),
  sendInvitations: z.boolean().optional(),
  createConference: z.boolean().optional(),
});

function safeConfig(config: BlockOutput): BlockOutput {
  const safe: BlockOutput = {};
  for (const [key, schema] of Object.entries(safeFields.shape)) {
    const result = schema.safeParse(config[key]);
    if (result.success && result.data !== undefined) safe[key] = result.data;
  }
  return safe;
}

const credentialKey =
  /authorization|cookie|secret|password|passwd|credential|access[-_]?key|api[-_]?key|signature$|token/u;
const credentialText =
  /(?:\bbearer\s+\S|\b(?:api[- ]?key|password|token|secret)\s*[:=]|\bsk-(?:proj-)?[\w-]{8,}|\bgh[pousr]_[\w-]{8,}|\bscrypt-v1\$|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|https?:\/\/[^\s/@]+:[^\s/@]+@)/iu;

function safeLabel(node: WorkflowV2Node): string {
  return credentialText.test(node.name) ? blockLabel(node.type) : node.name;
}

function inspect(draft: WorkflowV2Definition): RaptorToolResult {
  return success("Inspected the draft graph.", {
    schemaVersion: draft.schemaVersion,
    trigger: { type: draft.trigger.type, config: safeConfig(draft.trigger.config) },
    nodes: draft.nodes.map((node) => ({
      id: node.id,
      name: safeLabel(node),
      type: node.type,
      config: safeConfig(node.config),
      outputPorts: outputPorts(node),
    })),
    edges: [
      ...draft.edges.map(({ id, source, target, sourcePort }) => ({
        id,
        source,
        target,
        sourcePort,
      })),
      ...draft.entryNodeIds.map((target) => ({
        id: `$trigger:${target}`,
        source: "$trigger",
        target,
        sourcePort: "next",
      })),
    ],
    entryNodeIds: draft.entryNodeIds,
  });
}

function containsCredential(value: BlockJson): boolean {
  if (typeof value === "string") return credentialText.test(value);
  if (Array.isArray(value)) return value.some(containsCredential);
  return (
    value !== null &&
    typeof value === "object" &&
    Object.entries(value).some(
      ([key, item]) => credentialKey.test(key.toLowerCase()) || containsCredential(item),
    )
  );
}

function mergeable(value: BlockJson | undefined): value is BlockOutput {
  return (
    value !== undefined &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.kind !== "reference" &&
    value.kind !== "literal" &&
    value.kind !== "template"
  );
}

function mergeConfig(current: BlockOutput, patch: BlockOutput): BlockOutput | null {
  const merged = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    const existing = Object.hasOwn(current, key) ? current[key] : undefined;
    if (mergeable(existing) && mergeable(value)) {
      const child = mergeConfig(existing, value);
      if (child === null) return null;
      merged[key] = child;
    } else {
      if (existing !== undefined && containsCredential(existing)) return null;
      merged[key] = value;
    }
  }
  return merged;
}

function updatedConfig(
  current: BlockOutput,
  input: Record<string, unknown> | undefined,
  remove: readonly string[] = [],
): BlockOutput | null {
  const patch = blockOutputSchema.safeParse(input ?? {});
  if (!patch.success || containsCredential(patch.data)) return null;
  const config = mergeConfig(current, patch.data);
  if (config === null) return null;
  for (const key of remove) {
    const existing = Object.hasOwn(current, key) ? current[key] : undefined;
    if (
      credentialKey.test(key.toLowerCase()) ||
      (existing !== undefined && containsCredential(existing))
    )
      return null;
    delete config[key];
  }
  return config;
}

function validTrigger(type: TriggerBlockKind, config: BlockOutput): boolean {
  const recordConfig = z.object({
    objectName: z.enum(entities),
    updatedFields: z.array(z.string().max(200)).max(40).optional(),
  });
  switch (type) {
    case "manual":
      return (
        config.availability === undefined ||
        config.availability === "global" ||
        ((config.availability === "single" || config.availability === "bulk") &&
          z.enum(entities).safeParse(config.objectName).success)
      );
    case "schedule":
      return validSchedule(config);
    case "webhook":
      return (
        (config.authentication === "api_key" || config.authentication === "none") &&
        (config.responseSchema === undefined || validResponseSchema(config.responseSchema))
      );
    case "newsletter.identity.verified":
      return Object.keys(config).length === 0;
    case "newsletter.consent.confirmed":
    case "newsletter.consent.revoked":
      return z
        .strictObject({ listId: z.number().int().min(1).max(2_147_483_647).optional() })
        .safeParse(config).success;
    case "record.created":
    case "record.updated":
    case "record.deleted":
    case "record.created_or_updated":
      return recordConfig.safeParse(config).success;
  }
}

function invalidConfig(node: WorkflowV2Node, touched: ReadonlySet<string>): boolean {
  if (touched.size === 0) return false;
  const config = resolveBlockConfig(node.config, {}, [], {});
  if (!config.ok) return false;
  const validated = validateResolvedBlockConfig(node.type, config.value);
  return (
    !validated.success &&
    validated.error.issues.some(({ path }) => path.length === 0 || touched.has(String(path[0])))
  );
}

type EditStep = { draft: WorkflowV2Definition; label: string; focusId?: string };

function createNode(input: z.infer<z.ZodObject<typeof newNode>>): WorkflowV2Node | null {
  const config = updatedConfig(initialConfig(input.type), input.config);
  if (config === null || (input.name !== undefined && credentialText.test(input.name))) return null;
  const node = {
    id: input.id,
    type: input.type,
    name: input.name ?? blockLabel(input.type),
    version: 1 as const,
    config,
  };
  return invalidConfig(node, new Set(Object.keys(input.config ?? {}))) ? null : node;
}

function disconnect(draft: WorkflowV2Definition, id: string): WorkflowV2Definition | null {
  if (id.startsWith("$trigger:")) {
    const node = id.slice("$trigger:".length);
    if (!draft.entryNodeIds.includes(node)) return null;
    return { ...draft, entryNodeIds: draft.entryNodeIds.filter((entry) => entry !== node) };
  }
  if (!draft.edges.some((edge) => edge.id === id)) return null;
  return { ...draft, edges: draft.edges.filter((edge) => edge.id !== id) };
}

function deleteNode(draft: WorkflowV2Definition, node: WorkflowV2Node, bypass: boolean) {
  const removed = removeStudioNode(draft, node.id);
  if (removed.layout !== undefined) {
    removed.layout = { ...removed.layout };
    delete removed.layout[node.id];
  }
  if (!bypass) return removed;
  const incoming = draft.edges.find((edge) => edge.target === node.id);
  const outgoing = draft.edges.filter((edge) => edge.source === node.id);
  if (incoming !== undefined) {
    removed.edges.push(
      ...outgoing.map((edge) => ({
        ...edge,
        source: incoming.source,
        sourcePort: incoming.sourcePort,
      })),
    );
  } else if (draft.entryNodeIds.includes(node.id)) {
    removed.entryNodeIds = draft.entryNodeIds.flatMap((id) =>
      id === node.id ? outgoing.map((edge) => edge.target) : [id],
    );
  }
  return removed;
}

type Action<Kind extends Operation["op"]> = Extract<Operation, { op: Kind }>;

function setTrigger(
  draft: WorkflowV2Definition,
  operation: Action<"set_trigger">,
): EditStep | null {
  const base =
    operation.type === draft.trigger.type ? draft.trigger.config : triggerDefaults[operation.type];
  const config = updatedConfig(base, operation.config, operation.removeConfigKeys);
  if (config === null || !validTrigger(operation.type, config)) return null;
  return {
    draft: { ...draft, trigger: { type: operation.type, config } },
    label: `Set trigger to ${blockLabel(operation.type)}.`,
    focusId: "$trigger",
  };
}

function addNode(
  draft: WorkflowV2Definition,
  operation: Action<"add_node" | "insert_node">,
): EditStep | null {
  if (draft.nodes.some(({ id }) => id === operation.id) || draft.nodes.length >= 100) return null;
  const added = createNode(operation);
  if (added === null) return null;
  const next =
    operation.op === "insert_node"
      ? insertStudioNodeOnEdge(draft, added, operation.edgeId)
      : { ...draft, nodes: [...draft.nodes, added] };
  return next === null
    ? null
    : { draft: next, label: `Add ${safeLabel(added)}.`, focusId: added.id };
}

function updateNode(
  draft: WorkflowV2Definition,
  node: WorkflowV2Node,
  operation: Action<"update_node">,
): EditStep | null {
  if (operation.name !== undefined && credentialText.test(operation.name)) return null;
  const config = updatedConfig(node.config, operation.config, operation.removeConfigKeys);
  if (config === null) return null;
  const updated = { ...node, name: operation.name ?? node.name, config };
  const touched = new Set([
    ...Object.keys(operation.config ?? {}),
    ...(operation.removeConfigKeys ?? []),
  ]);
  if (invalidConfig(updated, touched)) return null;
  return {
    draft: {
      ...draft,
      nodes: draft.nodes.map((current) => (current.id === updated.id ? updated : current)),
    },
    label: `Update ${safeLabel(updated)}.`,
    focusId: updated.id,
  };
}

function connect(draft: WorkflowV2Definition, operation: Action<"connect">): EditStep | null {
  const target = draft.nodes.find(({ id }) => id === operation.target);
  if (
    target === undefined ||
    draft.entryNodeIds.includes(target.id) ||
    draft.edges.some((edge) => edge.target === target.id)
  )
    return null;
  const port = operation.sourcePort ?? "next";
  if (operation.source === "$trigger" && port !== "next") return null;
  const next = connectStudioNodes(draft, operation.source, target.id, port);
  return next === null
    ? null
    : { draft: next, label: `Connect ${safeLabel(target)}.`, focusId: target.id };
}

function duplicateNode(
  draft: WorkflowV2Definition,
  node: WorkflowV2Node,
  operation: Action<"duplicate_node">,
): EditStep | null {
  if (
    containsCredential(node.config) ||
    credentialText.test(node.name) ||
    (operation.name !== undefined && credentialText.test(operation.name))
  )
    return null;
  const next = duplicateStudioNode(draft, node.id, operation.newId);
  if (next === null) return null;
  if (operation.name !== undefined) {
    const name = operation.name;
    next.nodes = next.nodes.map((current) =>
      current.id === operation.newId ? { ...current, name } : current,
    );
  }
  return { draft: next, label: `Duplicate ${safeLabel(node)}.`, focusId: operation.newId };
}

function applyOperation(draft: WorkflowV2Definition, operation: Operation): EditStep | null {
  const node = "id" in operation ? draft.nodes.find(({ id }) => id === operation.id) : undefined;
  switch (operation.op) {
    case "set_trigger":
      return setTrigger(draft, operation);
    case "add_node":
    case "insert_node":
      return addNode(draft, operation);
    case "update_node":
      return node === undefined ? null : updateNode(draft, node, operation);
    case "connect":
      return connect(draft, operation);
    case "disconnect": {
      const next = disconnect(draft, operation.edgeId);
      return next === null ? null : { draft: next, label: "Disconnect a path." };
    }
    case "delete_node":
      return node === undefined
        ? null
        : {
            draft: deleteNode(draft, node, operation.bypass === true),
            label: `Remove ${safeLabel(node)}.`,
          };
    case "duplicate_node":
      return node === undefined ? null : duplicateNode(draft, node, operation);
    case "move_node": {
      if (node === undefined && operation.id !== "$trigger") return null;
      const layout = draft.layout ?? arrangeStudio(draft).layout;
      return {
        draft: {
          ...draft,
          layout: { ...layout, [operation.id]: { x: operation.x, y: operation.y } },
        },
        label: node === undefined ? "Move the trigger." : `Move ${safeLabel(node)}.`,
        focusId: operation.id,
      };
    }
    case "arrange":
      return { draft: arrangeStudio(draft), label: "Arrange the canvas." };
  }
}

function placeAddedNodes(
  previous: WorkflowV2Definition,
  next: WorkflowV2Definition,
): WorkflowV2Definition {
  if (next.layout === undefined) return next;
  const oldIds = new Set(previous.nodes.map(({ id }) => id));
  const layout = { ...next.layout };
  const arranged = arrangeStudio(next).layout ?? {};
  for (const node of next.nodes) {
    if (oldIds.has(node.id) || Object.hasOwn(layout, node.id)) continue;
    const { x, y } = arranged[node.id] ?? { x: 0, y: 0 };
    let slot = x;
    while (
      Object.values(layout).some(
        (position) => Math.abs(position.x - slot) < 260 && Math.abs(position.y - y) < 130,
      )
    )
      slot += 285;
    layout[node.id] = { x: slot, y };
  }
  return { ...next, layout };
}

function edit(draft: WorkflowV2Definition, operations: Operation[]): RaptorToolResult {
  let next = draft;
  let focusId: string | undefined;
  const changes: string[] = [];
  for (const [index, operation] of operations.entries()) {
    const step = applyOperation(next, operation);
    if (step === null) {
      return failure(
        "invalid_edit",
        `Edit ${index + 1} (${operation.op}) does not fit the current draft. Check its target, incoming path, and configuration.`,
      );
    }
    next = step.draft;
    focusId = step.focusId ?? focusId;
    changes.push(step.label);
  }
  const checked = validateWorkflowV2(next);
  if (!checked.ok) {
    return failure(
      checked.error,
      "The proposed edits leave an invalid draft. Check connections, entry steps, and upstream references.",
    );
  }
  next = placeAddedNodes(draft, checked.value);
  const placed = parseWorkflowV2Draft(next);
  if (!placed.ok)
    return failure(placed.error, "The proposed canvas layout exceeds the workflow's limits.");
  const changed = JSON.stringify(placed.value) !== JSON.stringify(draft);
  const message = changed
    ? "Proposed draft edits."
    : "The requested changes are already in the draft.";
  return {
    ...success(message, {
      changed,
      changes,
      steps: placed.value.nodes.length,
      connections: placed.value.edges.length + placed.value.entryNodeIds.length,
    }),
    ...(changed ? { definition: placed.value } : {}),
    ...(focusId !== undefined &&
    (focusId === "$trigger" || placed.value.nodes.some(({ id }) => id === focusId))
      ? { focusId }
      : {}),
  };
}

export function runRaptorTool(
  name: string,
  rawArgs: unknown,
  draft: WorkflowV2Definition,
): RaptorToolResult {
  if (!boundedBlockJson(rawArgs) || JSON.stringify(rawArgs).length > 250_000) {
    return failure("invalid_arguments", "Provide a bounded JSON object for this tool.");
  }
  if (name === "describe_blocks") {
    const parsed = describeInput.safeParse(rawArgs);
    return parsed.success ? describe(parsed.data.type) : invalidArguments();
  }
  if (name !== "inspect_workflow" && name !== "edit_workflow") {
    return failure("unknown_tool", "This tool is not available for draft editing.");
  }
  const current = parseWorkflowV2Draft(draft);
  if (!current.ok) return failure(current.error, "The current draft could not be read.");
  if (name === "inspect_workflow") {
    return inspectInput.safeParse(rawArgs).success ? inspect(current.value) : invalidArguments();
  }
  const parsed = editInput.safeParse(rawArgs);
  return parsed.success ? edit(current.value, parsed.data.operations) : invalidArguments();
}

function invalidArguments() {
  return failure("invalid_arguments", "The arguments do not match this workflow tool.");
}
