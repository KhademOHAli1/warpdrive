import { expect, it } from "vitest";
import { parseResearchNote } from "@/features/deal-workspace/history/researchNote";
import { parseCsv } from "./csvParse";
import { escapeCsv } from "./csvSafe";
import { applyMapping, validateMappedRow } from "./mapRow";
import { type ColumnMappingInput, mappingEntityErrors, normalizeMapping } from "./schemas";

it("keeps R24 research and plain lead notes through CSV mapping and validation", () => {
  const opening =
    "PITANT R24 sales research — preliminary research; outreach still requires review.";
  const sourceAccountId = "11111111-1111-4111-8111-111111111111";
  const application = 'Log temperature for the "North Line" kiln.';
  const outreach = "review required; public contact information is not consent.";
  const source = "https://example.com/kiln-controls";
  const researchBody = [
    opening,
    `PITANT account ID: ${sourceAccountId}`,
    "Score / tier: 66 / C; buying signal: S3",
    `Outreach: ${outreach}`,
    `Proposed R24 application: ${application}`,
    "Operating location: Centurion, South Africa",
    "Evidence sources:",
    ` - ${source}`,
  ].join("\r\n");
  const plainBody = "Spoke to the service team.\r\nSend the standard spec sheet, if requested.";
  const researchSupplement = "Check the product catalogue before proposing a fit.";
  const csv = [
    ["Lead title", "Source channel", "Source account ID", "Research note", "Review reminder"],
    ["R24 research: Kiln Controls", "other", sourceAccountId, researchBody, researchSupplement],
    ["Service conversation", "other", "service-02", plainBody, ""],
  ]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\r\n");
  const { headers, rows } = parseCsv(csv);
  const columnMapping = {
    columns: {
      "Lead title": { entity: "lead", field: "title", isCustom: false, key: "" },
      "Source channel": { entity: "lead", field: "sourceChannel", isCustom: false, key: "" },
      "Source account ID": { entity: "lead", field: "sourceChannelId", isCustom: false, key: "" },
      "Research note": { entity: "note", field: "body", isCustom: false, key: "" },
    },
    options: { rowNoteFromUnmapped: true },
  } satisfies ColumnMappingInput;

  expect(rows).toHaveLength(2);
  expect(mappingEntityErrors(columnMapping, "lead", "csv")).toEqual([]);
  const mapping = normalizeMapping(columnMapping, "lead");
  const [research, plain] = rows.map((row) => {
    const result = validateMappedRow(
      "lead",
      applyMapping(row, mapping, "lead", headers),
      [],
      "csv",
    );
    if (result.ok === false) throw new Error(JSON.stringify(result.errors));
    return result.value;
  });

  expect(research?.primary).toMatchObject({
    sourceChannel: "other",
    sourceChannelId: sourceAccountId,
  });
  expect(research?.note?.body).toBe(`${researchBody}\n\nReview reminder: ${researchSupplement}`);
  const note = parseResearchNote(research?.note?.body ?? "");
  expect(note).toMatchObject({
    application,
    location: "Centurion, South Africa",
    score: "66 / C",
    buyingSignal: "S3",
    outreach,
  });
  expect(note?.groups).toEqual(
    expect.arrayContaining([
      {
        key: "verification",
        entries: [{ value: opening }, { label: "PITANT account ID", value: sourceAccountId }],
      },
      { key: "sources", entries: [{ value: source }] },
      { key: "other", entries: [{ value: `Review reminder: ${researchSupplement}` }] },
    ]),
  );
  expect(plain?.note?.body).toBe(plainBody);
  expect(parseResearchNote(plain?.note?.body ?? "")).toBeNull();
});
