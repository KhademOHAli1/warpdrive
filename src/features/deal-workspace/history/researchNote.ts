// The export title is stable even when the qualification caveat after it changes.
const RESEARCH_HEADER = /^PITANT R24 sales research(?: *[—–:-].*)?$/;

const GROUP_ORDER = [
  "account",
  "nextSteps",
  "verification",
  "contactRoutes",
  "sources",
  "other",
] as const;
type GroupKey = (typeof GROUP_ORDER)[number];
type NoteEntry = { label?: string; value: string };
type Summary = { application?: string; score?: string; location?: string; outreach?: string };

export type ResearchNote = Omit<Summary, "application"> & {
  application: string;
  buyingSignal?: string;
  groups: { key: GroupKey; entries: NoteEntry[] }[];
};

const FIELDS = new Map<string, { group: GroupKey; summary?: keyof Summary }>([
  ["PITANT account ID", { group: "verification" }],
  ["Segment", { group: "account" }],
  ["Score / tier", { group: "verification", summary: "score" }],
  ["Outreach", { group: "verification", summary: "outreach" }],
  ["CRM and customer match", { group: "verification" }],
  ["Commercial/legal review", { group: "verification" }],
  ["Organization activity", { group: "account" }],
  ["Relevant equipment", { group: "account" }],
  ["Proposed R24 application", { group: "account", summary: "application" }],
  ["Commercial opportunity", { group: "account" }],
  ["Recurring-sales potential", { group: "account" }],
  ["Operating location", { group: "account", summary: "location" }],
  ["Research caveats", { group: "verification" }],
  ["Last verified", { group: "verification" }],
  ["Entry point", { group: "nextSteps" }],
  ["Opening question", { group: "nextSteps" }],
  ["Potential objection", { group: "nextSteps" }],
  ["Next step", { group: "nextSteps" }],
  ["Technical constraints", { group: "nextSteps" }],
]);

type ListGroup = "contactRoutes" | "sources";
const LIST_HEADINGS = new Map<string, ListGroup>([
  ["Published professional routes (outreach review required):", "contactRoutes"],
  ["Evidence sources:", "sources"],
]);

function readField(line: string) {
  const separator = line.indexOf(": ");
  if (separator === -1) return undefined;

  const label = line.slice(0, separator);
  const field = FIELDS.get(label);
  const value = line.slice(separator + 2);
  return field === undefined || value.trim() === "" ? undefined : { ...field, label, value };
}

function omitRepeatedEquipment(account: NoteEntry[]) {
  const description = account.find((entry) => entry.label === "Organization activity");
  const duplicate = account.findIndex(
    (entry) => entry.label === "Relevant equipment" && entry.value === description?.value,
  );
  if (duplicate !== -1) account.splice(duplicate, 1);
}

function splitBuyingSignal(
  score: string | undefined,
): Pick<ResearchNote, "score" | "buyingSignal"> {
  const match = score?.match(/^(.+); buying signal: (S\d+)$/);
  return match === undefined || match === null ? {} : { score: match[1], buyingSignal: match[2] };
}

export function parseResearchNote(body: string): ResearchNote | null {
  const [opening = "", ...lines] = body.split(/\r?\n/);
  if (!RESEARCH_HEADER.test(opening.trim())) return null;

  const summary: Summary = {};
  const entries: Record<GroupKey, NoteEntry[]> = {
    account: [],
    nextSteps: [],
    verification: [{ value: opening }],
    contactRoutes: [],
    sources: [],
    other: [],
  };
  let listGroup: ListGroup | undefined;

  for (const line of lines) {
    if (line.trim() === "") {
      listGroup = undefined;
      continue;
    }
    const heading = LIST_HEADINGS.get(line);
    if (heading !== undefined) {
      listGroup = heading;
      continue;
    }

    const field = readField(line);
    if (field === undefined) {
      const text = listGroup === undefined ? line : line.replace(/^ - (?=\S)/, "");
      entries[listGroup ?? "other"].push({ value: text });
      continue;
    }

    listGroup = undefined;
    const { label, value, group, summary: summaryKey } = field;
    if (summaryKey !== undefined && summary[summaryKey] === undefined) {
      summary[summaryKey] = value;
      continue;
    }
    entries[group].push({ label, value });
  }

  if (summary.application === undefined) return null;
  omitRepeatedEquipment(entries.account);
  const groups = GROUP_ORDER.map((key) => ({ key, entries: entries[key] })).filter(
    (group) => group.entries.length > 0,
  );
  return {
    ...summary,
    application: summary.application,
    ...splitBuyingSignal(summary.score),
    groups,
  };
}
