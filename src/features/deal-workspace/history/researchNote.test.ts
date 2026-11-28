import { describe, expect, it } from "vitest";
import { parseResearchNote } from "./researchNote";

const opening =
  "PITANT R24 sales research — research-qualified account; no active purchase or outreach permission inferred.";
const application = "Proposed R24 application: Temperature history alongside furnace panels.";

describe("parseResearchNote", () => {
  it("groups the legacy import and keeps its qualification caveat", () => {
    const result = parseResearchNote(
      [
        opening,
        "PITANT account ID: legacy-source-id",
        "Segment: industrial controls OEM",
        "Score / tier: 66 / C; buying signal: S3",
        "Outreach: review required; public contact information is not consent.",
        "Organization activity: Manufactures furnace controllers.",
        "Relevant equipment: Manufactures furnace controllers.",
        application,
        "Commercial opportunity: Integration or distribution hypothesis",
        "Operating location: Centurion, South Africa",
        "Last verified: 2026-11-27",
        "Opening question: How are historical process values recorded?",
        "Published professional routes (outreach review required):",
        " - Technical quotations | info@example.com | Source: https://example.com/contact",
        "Evidence sources:",
        " - https://example.com/controllers",
      ].join("\r\n"),
    );

    expect(result).toEqual({
      application: "Temperature history alongside furnace panels.",
      score: "66 / C",
      buyingSignal: "S3",
      outreach: "review required; public contact information is not consent.",
      location: "Centurion, South Africa",
      groups: [
        {
          key: "account",
          entries: [
            { label: "Segment", value: "industrial controls OEM" },
            { label: "Organization activity", value: "Manufactures furnace controllers." },
            { label: "Commercial opportunity", value: "Integration or distribution hypothesis" },
          ],
        },
        {
          key: "nextSteps",
          entries: [
            { label: "Opening question", value: "How are historical process values recorded?" },
          ],
        },
        {
          key: "verification",
          entries: [
            { value: opening },
            { label: "PITANT account ID", value: "legacy-source-id" },
            { label: "Last verified", value: "2026-11-27" },
          ],
        },
        {
          key: "contactRoutes",
          entries: [
            {
              value:
                "Technical quotations | info@example.com | Source: https://example.com/contact",
            },
          ],
        },
        { key: "sources", entries: [{ value: "https://example.com/controllers" }] },
      ],
    });
  });

  it.each([
    `${opening}\nProposed R24 application:   `,
    `${opening}\nA regular note body`,
    `Related PITANT R24 sales research\n${application}`,
    `PITANT R24 sales research notes to discuss\n${application}`,
  ])("leaves nonmatching notes with the existing renderer", (body) => {
    expect(parseResearchNote(body)).toBeNull();
  });

  it("keeps repeated fields, unrecognized lines and their significant whitespace", () => {
    const result = parseResearchNote(
      [
        opening,
        "Proposed R24 application:   ",
        application,
        "Proposed R24 application: Alternative use",
        "Score / tier: Review pending; buying signal: provisional",
        "Organization activity: Builds controls",
        "Relevant equipment: Builds controls",
        "Relevant equipment: Builds controls",
        "Relevant equipment: Furnaces",
        "Unknown label: A: B",
        "  Continuation with internal  spacing",
        "Evidence sources:",
        "Unformatted source https://example.com",
      ].join("\n"),
    );

    expect(result?.score).toBe("Review pending; buying signal: provisional");
    expect(result?.buyingSignal).toBeUndefined();
    expect(result?.groups).toEqual([
      {
        key: "account",
        entries: [
          { label: "Proposed R24 application", value: "Alternative use" },
          { label: "Organization activity", value: "Builds controls" },
          { label: "Relevant equipment", value: "Builds controls" },
          { label: "Relevant equipment", value: "Furnaces" },
        ],
      },
      { key: "verification", entries: [{ value: opening }] },
      { key: "sources", entries: [{ value: "Unformatted source https://example.com" }] },
      {
        key: "other",
        entries: [
          { value: "Proposed R24 application:   " },
          { value: "Unknown label: A: B" },
          { value: "  Continuation with internal  spacing" },
        ],
      },
    ]);
  });
});
