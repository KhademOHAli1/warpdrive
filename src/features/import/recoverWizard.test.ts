import { expect, it } from "vitest";
import { type RecoveryBatch, recoverWizard } from "./recoverWizard";
import { buildColumnMapping, initialWizardState } from "./wizardState";

const draft = {
  ...initialWizardState(),
  batchId: "batch",
  source: "pipedrive" as const,
  target: "deal" as const,
  step: "map" as const,
  mappingGeneration: 2,
  headers: ["Name", "Grade", "Org", "Ignored"],
  rows: [{ Name: "Invoice", Grade: "4", Org: "Acme", Ignored: "memo" }],
  phoneCountry: "US" as const,
  dateTimeZone: "America/New_York",
  columns: { Name: { entity: "deal" as const, field: "title", isCustom: false, key: "" } },
};
const saved = {
  columns: {
    Name: { field: "title", isCustom: false, key: "" },
    Grade: { entity: "deal", field: "", isCustom: true, key: "grade" },
    Org: { entity: "organization", field: "name", isCustom: false, key: "" },
  },
  dedupMode: "update",
  options: {
    dateCalendar: "persian",
    dateTimeZone: "Asia/Tehran",
    createMissingStages: true,
    rowNoteFromUnmapped: true,
  },
};
const batch: RecoveryBatch = {
  id: "batch",
  targetEntity: "deal",
  status: "ready",
  commitJobId: null,
  mappingGeneration: 3,
  importedRows: 0,
  validRows: 3,
  errorRows: 1,
  columnMapping: saved,
};

it("recovers every saved choice and parsing option, leaving the original CSV and local draft intact", () => {
  const latest = recoverWizard(draft, batch, false);
  expect(latest).toMatchObject({
    step: "preview",
    mappingGeneration: 3,
    validation: { valid: 3, invalid: 1 },
    source: "pipedrive",
    target: "deal",
    headers: draft.headers,
    rows: draft.rows,
  });
  expect(buildColumnMapping(latest)).toEqual({
    ...saved,
    columns: { ...saved.columns, Name: { ...saved.columns.Name, entity: "deal" } },
  });
  expect(latest.phoneCountry).toBeUndefined();
  const local = recoverWizard(draft, batch, true);
  expect(local.columns).toBe(draft.columns);
  expect(local).toMatchObject({
    step: "map",
    mappingGeneration: 3,
    validation: null,
    phoneCountry: "US",
    dateTimeZone: "America/New_York",
  });
});

it("ignores an older revision or a different batch and opens terminal status without an editable mapping", () => {
  expect(recoverWizard(draft, { ...batch, mappingGeneration: 1 }, false)).toBe(draft);
  expect(recoverWizard(draft, { ...batch, id: "different" }, true)).toBe(draft);
  expect(recoverWizard(draft, { ...batch, status: "undone" }, true)).toMatchObject({
    step: "commit",
    validation: null,
  });
});

it("reopens a versioned validation failure on its saved mapping or the user's explicit draft", () => {
  const failed = { ...batch, status: "failed" as const };
  const checking = { ...draft, step: "validating" as const, validation: { valid: 9, invalid: 0 } };
  const recovered = recoverWizard(checking, failed, false);
  expect(recovered).toMatchObject({ step: "map", mappingGeneration: 3, validation: null });
  expect(recovered.columns).toEqual(recoverWizard(draft, batch, false).columns);
  expect(recoverWizard(draft, failed, true)).toMatchObject({
    step: "map",
    columns: draft.columns,
    mappingGeneration: 3,
    validation: null,
  });
});

it("uses durable commit evidence for failed runs and leaves an unknown legacy phase unchanged", () => {
  const failed = { ...batch, status: "failed" as const, mappingGeneration: 0 };
  const legacy = { ...draft, mappingGeneration: 0 };
  for (const step of ["map", "validating", "commit"] as const) {
    const current = { ...legacy, step };
    expect(recoverWizard(current, failed, false)).toBe(current);
  }
  for (const evidence of [
    { commitJobId: "job" },
    { importedRows: 1 },
    { commitJobId: "job", mappingGeneration: 4 },
  ]) {
    expect(recoverWizard(legacy, { ...failed, ...evidence }, true)).toMatchObject({
      step: "commit",
      validation: null,
    });
  }
});
