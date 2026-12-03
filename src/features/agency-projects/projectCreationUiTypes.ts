import type { ProjectCreateInput } from "./projectCreationInput";

export type ProjectAnchorKind = "person" | "deal";
export type ProjectAnchorChoice = { id: string; label: string };
export type ProjectAnchorQuery = {
  kind: ProjectAnchorKind;
  query: string;
  ownerUserId: string;
  orgId: string;
  personId: string | null;
  dealId: string | null;
};
export type ProjectAnchorLookup = (
  input: ProjectAnchorQuery,
) => Promise<
  { ok: true; value: ProjectAnchorChoice[] } | { ok: false; error: "project_unavailable" }
>;

export type ProjectCreationAttempt = {
  payload: Readonly<ProjectCreateInput>;
  rawInput: Readonly<ProjectCreateInput>;
};

export type ProjectCreationDraft = {
  contextKey: string;
  input: ProjectCreateInput;
  anchors?: Partial<Record<ProjectAnchorKind, ProjectAnchorChoice | null>>;
  attempt: ProjectCreationAttempt | null;
};

export type ProjectCreationOutcome =
  | { ok: true; value: { projectId: string } }
  | { ok: false; error: "rejected" | "unavailable" | "unknown" };

// Client composition only. The callback must reauthenticate and authorize on the server.
export type ProjectCreationFormProps = {
  contextKey: string;
  draft: ProjectCreationDraft;
  owners: ReadonlyArray<{ id: string; label: string }>;
  contextLabel: string | null;
  canCreate: boolean;
  lookupAnchors?: ProjectAnchorLookup;
  onDraftChange: (draft: ProjectCreationDraft) => void;
  submit: (input: ProjectCreateInput, signal: AbortSignal) => Promise<ProjectCreationOutcome>;
  onCreated: (projectId: string) => void;
};
