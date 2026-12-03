// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { query, retry } = vi.hoisted(() => ({ query: vi.fn(), retry: vi.fn() }));
vi.mock("@/lib/trpc-client", () => ({
  trpc: { import: { getBatch: { useQuery: () => query() } } },
}));
vi.mock("@/features/import/useImportProgress", () => ({
  useImportProgress: () => ({ processed: 0, total: 0, status: null }),
}));

import { PhaseWait } from "./PhaseWait";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("makes a failed progress read retryable without treating it as a failed import", () => {
  query.mockReturnValue({ data: undefined, isError: true, refetch: retry });
  const onError = vi.fn();
  render(
    <PhaseWait batchId="b1" until="ready" label="Validating" onReady={vi.fn()} onError={onError} />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load these import details");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
  expect(onError).not.toHaveBeenCalled();
});

it.each([0, 2])(
  "keeps a failed validation wait at generation %i out of the committed result",
  (generation) => {
    const data = {
      id: "b1",
      status: "failed",
      mappingGeneration: generation,
      commitJobId: null,
      importedRows: 0,
    };
    query.mockReturnValue({ data });
    const ready = vi.fn();
    const conflict = vi.fn();
    const edit = vi.fn();
    const restart = vi.fn();
    render(
      <PhaseWait
        batchId="b1"
        expectedGeneration={generation}
        until="ready"
        label="Validating"
        onReady={ready}
        onError={vi.fn()}
        onConflict={conflict}
        onEditFailedMapping={edit}
        onStartOver={restart}
      />,
    );
    const alert = screen.getByRole("alert");
    if (generation === 0) {
      expect(alert).toHaveTextContent("does not identify which step failed");
      expect(screen.queryByRole("button", { name: "Back to mapping" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Import another file" }));
      expect(restart).toHaveBeenCalledOnce();
    } else {
      expect(alert).toHaveTextContent("Validation stopped");
      fireEvent.click(screen.getByRole("button", { name: "Back to mapping" }));
      expect(edit).toHaveBeenCalledWith(data);
    }
    expect(ready).not.toHaveBeenCalled();
    expect(conflict).not.toHaveBeenCalled();
  },
);

it.each(["isFetching", "isPlaceholderData"])(
  "waits for the settled same-generation read with %s",
  (flag) => {
    const ready = { id: "b1", status: "ready", mappingGeneration: 2, validRows: 1, errorRows: 0 };
    const failed = { ...ready, status: "failed", commitJobId: null, importedRows: 0 };
    const props = {
      batchId: "b1",
      expectedGeneration: 2,
      until: "ready" as const,
      label: "Validating",
      onReady: vi.fn(),
      onError: vi.fn(),
      onConflict: vi.fn(),
    };
    query.mockReturnValue({ data: ready, [flag]: true });
    const view = render(<PhaseWait {...props} />);
    expect(props.onReady).not.toHaveBeenCalled();
    query.mockReturnValue({ data: failed, [flag]: true });
    view.rerender(<PhaseWait {...props} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    query.mockReturnValue({ data: ready, [flag]: false });
    view.rerender(<PhaseWait {...props} />);
    expect(props.onReady).toHaveBeenCalledOnce();
    expect(props.onReady).toHaveBeenCalledWith(ready);
    expect(props.onConflict).not.toHaveBeenCalled();
  },
);
