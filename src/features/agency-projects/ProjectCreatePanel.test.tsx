// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LocaleProvider } from "@/features/i18n/LocaleProvider";
import { BLOCK_CLASS } from "@/features/observability/replayMasking";
import { ProjectCreatePanel } from "./ProjectCreatePanel";
import { deferred } from "./ProjectCreationForm.test-support";

const actions = vi.hoisted(() => ({ options: vi.fn(), anchors: vi.fn(), create: vi.fn() }));
vi.mock("./actions", () => ({
  agencyProjectOptionsAction: actions.options,
  agencyProjectAnchorOptionsAction: actions.anchors,
  createAgencyProjectAction: actions.create,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
test("a confirmed creation admits another fresh intent for the same client", async () => {
  const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const clientId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  actions.options.mockResolvedValue({
    ok: true,
    value: {
      clients: [{ id: clientId, label: "Synthetic client" }],
      owners: [{ id: actorId, label: "Owner" }],
    },
  });
  actions.create.mockResolvedValue({
    ok: true,
    value: { projectId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" },
  });
  render(
    <LocaleProvider locale="en">
      <ProjectCreatePanel actorId={actorId} actorName="Owner" onCreated={vi.fn()} />
    </LocaleProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Client organization" }));
  fireEvent.click(await screen.findByRole("option", { name: "Synthetic client" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
    target: { value: "First project" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create project" }));
  await waitFor(() => expect(actions.create).toHaveBeenCalledTimes(1));
  fireEvent.click(await screen.findByRole("button", { name: "New project" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
    target: { value: "Second project" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create project" }));
  await waitFor(() => expect(actions.create).toHaveBeenCalledTimes(2));
  const first = actions.create.mock.calls[0]?.[1] as { intentId: string };
  const second = actions.create.mock.calls[1]?.[1] as { intentId: string };
  expect(second.intentId).not.toBe(first.intentId);
});

test("binds the mounted picker to the current account and organization, and drops late data after account switch", async () => {
  const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const orgId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const otherActorId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const pending = deferred<{ ok: true; value: { id: string; label: string }[] }>();
  actions.options.mockImplementation((id: string) =>
    Promise.resolve({
      ok: true,
      value: {
        clients: id === actorId ? [{ id: orgId, label: "Private client" }] : [],
        owners: [{ id, label: "Owner" }],
      },
    }),
  );
  actions.anchors.mockImplementation(() => pending.promise);
  function panel(id: string) {
    return (
      <LocaleProvider locale="en">
        <ProjectCreatePanel actorId={id} actorName="Owner" onCreated={vi.fn()} />
      </LocaleProvider>
    );
  }
  const view = render(panel(actorId));
  const clientTrigger = screen.getByRole("button", { name: "Client organization" });
  fireEvent.click(clientTrigger);
  const org = await screen.findByRole("option", { name: "Private client" });
  expect(org.closest('[data-slot="popover-content"]')).toHaveClass(BLOCK_CLASS, "ph-no-capture");
  fireEvent.click(org);
  await waitFor(() => expect(clientTrigger).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Contact (optional)" }));
  await waitFor(() =>
    expect(actions.anchors).toHaveBeenCalledWith(actorId, {
      kind: "person",
      query: "",
      orgId,
      ownerUserId: actorId,
      personId: null,
      dealId: null,
    }),
  );
  view.rerender(panel(otherActorId));
  await act(async () => {
    pending.resolve({ ok: true, value: [{ id: actorId, label: "Old account contact" }] });
    await pending.promise;
  });
  expect(screen.queryByText("Private client")).not.toBeInTheDocument();
  expect(screen.queryByText("Old account contact")).not.toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});
