// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

afterEach(cleanup);

const getBatch = vi.fn();
const getResult = vi.fn();
const listRows = vi.fn();
vi.mock("@/lib/trpc-client", () => ({
  trpc: {
    import: {
      getBatch: { useQuery: (...a: unknown[]) => getBatch(...a) },
      getResult: { useQuery: (...a: unknown[]) => getResult(...a) },
      listRows: { useQuery: (...a: unknown[]) => listRows(...a) },
    },
  },
}));
// The realtime hook opens a WebSocket; stub it (its logic is covered by its own reducer test).
vi.mock("@/features/import/useImportProgress", () => ({
  useImportProgress: () => ({ processed: 0, total: 0, status: null }),
}));

import { CommitStep } from "./CommitStep";

beforeEach(() => {
  listRows.mockReturnValue({ data: [] });
});

it("shows the completed status and the exact server-computed split", () => {
  getBatch.mockReturnValue({ data: { status: "completed" } });
  getResult.mockReturnValue({ data: { imported: 5, skipped: 0, invalid: 0, total: 5 } });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByText("Import complete")).toBeInTheDocument();
  expect(screen.getByText(/5 imported/)).toBeInTheDocument();
});

it("shows partial status with the split and lets the user start over", () => {
  getBatch.mockReturnValue({ data: { status: "partial" } });
  getResult.mockReturnValue({ data: { imported: 3, skipped: 2, invalid: 0, total: 5 } });
  const onReset = vi.fn();
  render(<CommitStep batchId="b1" onReset={onReset} />);
  expect(screen.getByText("Import partially complete")).toBeInTheDocument();
  expect(screen.getByText("3 imported, 2 skipped, 0 failed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Import another file" }));
  expect(onReset).toHaveBeenCalledOnce();
});

it("shows the importing status while the commit job runs", () => {
  getBatch.mockReturnValue({ data: { status: "importing" } });
  getResult.mockReturnValue({ data: undefined });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByText("Importing...")).toBeInTheDocument();
});

it("waits for terminal result counts instead of inventing a zero split", () => {
  getBatch.mockReturnValue({ data: { status: "partial" } });
  getResult.mockReturnValue({ data: undefined, isError: false });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByText("Import partially complete")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Loading import results");
  expect(screen.queryByText("0 imported, 0 skipped, 0 failed")).not.toBeInTheDocument();
});

it("retries a failed terminal result read without submitting the import again", () => {
  const retry = vi.fn();
  getBatch.mockReturnValue({ data: { status: "completed" } });
  getResult.mockReturnValue({ data: undefined, isError: true, refetch: retry });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load these import details");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("lists the warnings of imported rows after the commit", () => {
  getBatch.mockReturnValue({ data: { status: "completed" } });
  getResult.mockReturnValue({ data: { imported: 2, skipped: 0, invalid: 0, total: 2 } });
  listRows.mockReturnValue({
    data: [
      {
        id: "r1",
        rowNumber: 4,
        status: "imported",
        errors: [],
        warnings: [{ field: "owner", message: "owner not found" }],
      },
      { id: "r2", rowNumber: 5, status: "imported", errors: [], warnings: [] },
    ],
  });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByText("Rows with warnings")).toBeInTheDocument();
  expect(screen.getByText("owner: owner not found")).toBeInTheDocument();
  expect(screen.getByText("#4")).toBeInTheDocument();
  expect(screen.queryByText("#5")).not.toBeInTheDocument();
});

it("hides stale cached counts and warnings when result reads fail", () => {
  getBatch.mockReturnValue({ data: { status: "partial" } });
  getResult.mockReturnValue({
    data: { imported: 0, skipped: 0, invalid: 0, total: 0 },
    isError: true,
  });
  listRows.mockReturnValue({
    data: [{ id: "old", rowNumber: 1, warnings: [{ field: "owner", message: "cached warning" }] }],
    isError: true,
  });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  expect(screen.queryByText("0 imported, 0 skipped, 0 failed")).not.toBeInTheDocument();
  expect(screen.queryByText(/cached warning/)).not.toBeInTheDocument();
});

it("shows a restored batch that has already been undone without replaying commit counts", () => {
  getBatch.mockReturnValue({ data: { status: "undone" } });
  getResult.mockReturnValue({ data: { imported: 9, skipped: 0, invalid: 0, total: 9 } });
  render(<CommitStep batchId="b1" onReset={vi.fn()} />);
  expect(screen.getByText("Undone")).toBeInTheDocument();
  expect(screen.queryByText(/9 imported/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Import another file" })).toBeInTheDocument();
});
