import { classifyInventory } from "./registryClassification";

const raptorAuthoringIds = [
  "derived:src/features/workflows/v2/raptor/tools.ts",
  "external:src/features/workflows/v2/raptor/clientChat.ts#fetch",
  "sourceReview:src/app/api/raptor/[workflowId]/route.ts#51e132d4a781426ea7e5389a7792bd27d8b0d09b2b2acaeb5c535efb36e18e2c",
  "sourceReview:src/features/workflows/v2/raptor/authoring.ts#7faff25c7b497660c445ebaf26274f6f7082a5e6a79c22ea15feb5e9916cfa91",
  "sourceReview:src/features/workflows/v2/raptor/availability.ts#f6190d0f1c457a973deae16cecc3eea145e1a598d3a267bc827c0594a4dfe1f8",
  "sourceReview:src/features/workflows/v2/raptor/chatContract.ts#b81d70862ed21b1498df8840db703fee36cf2d0e3c31058e11ee0dd8eaf3314a",
  "sourceReview:src/features/workflows/v2/raptor/clientChat.ts#56c1d2fb36585e318dda203e490417ccda98efbad04d279aa57d5e827bf87bf4",
  "sourceReview:src/features/workflows/v2/raptor/modelChat.ts#25b15dc8c4a12ea1e5009a983ba2b7f2571420a57d08a389c33815f4143a9b6a",
  "sourceReview:src/features/workflows/v2/raptor/raptorChat.backend.ts#03eacecb718d005ebc22bc53ec363612ad070d3f5b235a0d1a6550f7d2308c24",
  "sourceReview:src/features/workflows/v2/raptor/tools.ts#d062aeb7ec0ea386f95ab2caf2d450ccb836e99837a8c46cfd01e13a6004b183",
  "sourceReview:src/features/workflows/v2/ui/RaptorCopyReply.tsx#66b95d2fe72d067fc4fa0d571bfe0e8527603806917d2a94111f2d21d94cde43",
  "sourceReview:src/features/workflows/v2/ui/RaptorPanel.tsx#52e0e9c0c366599be1e723dd5202a6d8452c4a4007ef4c38ab522955047422a5",
  "sourceReview:src/features/workflows/v2/ui/WorkflowStudio.tsx#5c0f276e32a5e6a46fd891125de3860063ba200f0da194875d999bfb6c0ca753",
  "sourceReview:src/features/workflows/v2/ui/useWorkflowStudio.ts#24803474fcd84abc6da13228d3bf4e1076b021eb2378fa2ca97632c552a57364",
  "sourceReview:src/frontend/config.ts#c63841a139cf425b828c99f7ede9fa8e43d9e6103de2ead7b5109f6345eb2420",
  "sourceReview:src/server/actions/registry.ts#4fffa4fe2854b99e24397d15518412f6aed19cf2206f234c9a7c3ef78614267e",
];

export const raptorAuthoringInventoryEntry = classifyInventory(raptorAuthoringIds, {
  owner: "Raptor conversational workflow draft authoring",
  categories: [
    "workflow identifier, authenticated editor session and CSRF token",
    "free-text prompts, model replies, tool arguments and activity summaries",
    "authored draft graph including names, settings, connections, bindings and positions",
    "workflow provider endpoint, model selection and server-side API credential",
  ],
  subjectRelation:
    "Core checks the current actor's authority to edit the named, non-archived workflow. The editor and workflow owner may differ, and prompts or authored graph values may describe other people. Workflow edit authority does not identify those subjects or confer provider-side lifecycle authority.",
  purpose:
    "Interpret a bounded conversation and draft graph to propose validated workflow edits. Tools inspect a restricted graph projection and return proposed changes. Preview updates editor state, and deliberate save uses the existing workflow draft action. The Raptor command does not write a draft, publish, activate triggers or execute workflow blocks.",
  disclosure:
    "The browser sends its selected conversation history, full current or proposed draft, workflow ID and CSRF token to a same-origin route. Web relays that command to fixed private Core using existing session/proxy transport. Core independently checks CSRF, current identity and workflow edit authority. Production defaults to local processing. An explicitly enabled model mode sends conversation text and tool exchange data to the configured workflow provider only. Graph inspection omits other configuration fields and guards recognized credential patterns in node labels, but labels, IDs, ports, allowed values and free-text prompts may still contain personal data or secrets. The server decrypts the configured provider key only for the provider request; the browser receives the reply and validated proposal, not that credential.",
  retention:
    "Conversation, proposals and tool activity remain in mounted editor and request memory. The private Web response is no-store. Copy reply writes the chosen reply to the device clipboard on request; clipboard history follows the device's lifecycle. Canvas preview can enter existing editor undo state, and explicit save stores the draft under existing workflow retention. There is no Raptor transcript table or browser durable store. Closing the panel, aborting a request or using no-store does not establish memory, observability, clipboard or provider erasure. Provider retention is independently governed and unverified here.",
  externalEffects:
    "The scanner's fetch is the browser's same-origin draft-authoring POST, not a browser-to-provider call. Core permits no provider lookup or egress in local mode. Model mode can make bounded HTTPS calls through the existing workflow AI transport and uses a process-local in-flight limit. The provider may receive data before the user previews or saves a graph, and cancellation cannot recall data already received. Tools are transient transformations and validation, with no direct CRM write, live trigger, queue or execution side effect. Source review does not establish installed configuration or provider acceptance.",
  erasureTask: "DPL-16",
});
