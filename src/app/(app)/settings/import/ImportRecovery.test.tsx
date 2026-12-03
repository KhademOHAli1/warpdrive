// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/trpc-client", () => ({
  trpc: { useUtils: () => ({ client: { import: { getBatch: { query } } } }) },
}));

import { ImportRecovery } from "./ImportRecovery";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const stopped = {
  status: "failed",
  id: "batch",
  importedRows: 0,
  mappingGeneration: 1,
  commitJobId: null,
};

it.each([
  ["Back to mapping", false],
  ["Edit my current choices", true],
] as const)(
  "preserves the choice to %s after a mapping response was lost",
  async (label, keepDraft) => {
    query.mockResolvedValue(stopped);
    const onRecovered = vi.fn();
    render(
      <ImportRecovery
        batchId="batch"
        reason="mapping"
        expectedGeneration={0}
        hasDraft
        onRecovered={onRecovered}
        onStartOver={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Check import status" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Validation stopped");
    expect(onRecovered).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onRecovered).toHaveBeenCalledWith(stopped, keepDraft);
    expect(query).toHaveBeenCalledOnce();
  },
);

it("offers a fresh import for an ambiguous legacy failure and preserves a confirmed legacy commit", async () => {
  const unknown = { ...stopped, mappingGeneration: 0 };
  query.mockResolvedValue(unknown);
  const onRecovered = vi.fn();
  const onStartOver = vi.fn();
  const props = {
    batchId: "batch",
    reason: "conflict" as const,
    expectedGeneration: 0,
    hasDraft: true,
    onRecovered,
    onStartOver,
  };
  const unknownView = render(<ImportRecovery {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Check import status" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("does not identify which step failed");
  expect(screen.queryByRole("button", { name: "Back to mapping" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Import another file" }));
  expect(onStartOver).toHaveBeenCalledOnce();
  expect(onRecovered).not.toHaveBeenCalled();
  unknownView.unmount();
  const committed = { ...unknown, commitJobId: "owning-job" };
  query.mockResolvedValue(committed);
  render(<ImportRecovery {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Check import status" }));
  await waitFor(() => expect(onRecovered).toHaveBeenCalledWith(committed, false));
});
