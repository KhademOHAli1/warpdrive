// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BLOCK_CLASS } from "@/features/observability/replayMasking";
import {
  ControlledCreationView,
  creationProps,
  deferred,
  otherOwnerId,
  ownerId,
} from "./ProjectCreationForm.test-support";
import type { ProjectAnchorLookup } from "./projectCreationUiTypes";

const orgId = "11111111-1111-4111-8111-111111111111";
const person = { id: "22222222-2222-4222-8222-222222222222", label: "Existing contact" };
const deal = { id: "33333333-3333-4333-8333-333333333333", label: "Existing deal" };
function orgForm(lookupAnchors: ProjectAnchorLookup) {
  const props = creationProps({ lookupAnchors });
  props.draft.input = { ...props.draft.input, orgId, dealId: null };
  return props;
}
async function pick(label: string, option: string) {
  const trigger = screen.getByRole("button", { name: label });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("option", { name: option }));
  await waitFor(() => expect(trigger).toHaveFocus());
}
afterEach(cleanup);

it("submits and retries exactly the chosen organization, contact, deal and original intent", async () => {
  const lookup = vi.fn<ProjectAnchorLookup>(({ kind }) =>
    Promise.resolve({
      ok: true,
      value: [kind === "person" ? person : deal],
    }),
  );
  const props = orgForm(lookup);
  const submit = vi
    .fn<typeof props.submit>()
    .mockResolvedValueOnce({ ok: false, error: "unknown" })
    .mockResolvedValueOnce({
      ok: true,
      value: { projectId: "44444444-4444-4444-8444-444444444444" },
    });
  render(<ControlledCreationView {...props} locale="en" submit={submit} />);
  await pick("Contact (optional)", person.label);
  await pick("Deal (optional)", deal.label);
  expect(lookup).toHaveBeenLastCalledWith({
    kind: "deal",
    ownerUserId: ownerId,
    query: "",
    orgId,
    personId: person.id,
    dealId: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "Clear contact" }));
  expect(screen.queryByText(person.label)).not.toBeInTheDocument();
  expect(screen.getByText(deal.label)).toBeInTheDocument();
  await pick("Contact (optional)", person.label);
  fireEvent.submit(screen.getByRole("form"));
  const retry = await screen.findByRole("button", { name: "Retry the same request" });
  expect(screen.getByRole("button", { name: "Clear deal" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Contact (optional)" })).toBeDisabled();
  fireEvent.click(retry);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  expect(submit.mock.calls[0]?.[0]).toMatchObject({
    intentId: props.draft.input.intentId,
    ownerUserId: ownerId,
    orgId,
    personId: person.id,
    dealId: deal.id,
  });
  expect(submit.mock.calls[0]?.[0]).toBe(submit.mock.calls[1]?.[0]);
});

it("drops both private choices on owner change and ignores the earlier owner's response", async () => {
  const pending = deferred<Awaited<ReturnType<ProjectAnchorLookup>>>();
  const lookup = vi
    .fn<ProjectAnchorLookup>()
    .mockResolvedValueOnce({ ok: true, value: [person] })
    .mockResolvedValueOnce({ ok: true, value: [deal] })
    .mockImplementationOnce(() => pending.promise)
    .mockResolvedValue({ ok: true, value: [] });
  const props = orgForm(lookup);
  render(<ControlledCreationView {...props} locale="en" />);
  await pick("Contact (optional)", person.label);
  await pick("Deal (optional)", deal.label);
  fireEvent.click(screen.getByRole("button", { name: "Deal (optional)" }));
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(3));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search deals" }), { key: "Escape" });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Deal (optional)" })).toHaveFocus(),
  );
  const owner = screen.getByRole("combobox", { name: "Internal owner" });
  fireEvent.click(owner);
  fireEvent.click(screen.getByRole("option", { name: "Alex Müller" }));
  await waitFor(() => expect(owner).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Deal (optional)" }));
  expect(await screen.findByText("No matches.")).toBeInTheDocument();
  await act(async () => {
    pending.resolve({ ok: true, value: [{ ...deal, label: "Former owner's deal" }] });
    await pending.promise;
  });
  expect(screen.queryByText("Former owner's deal")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Clear contact" })).not.toBeInTheDocument();
  expect(screen.queryByText(deal.label)).not.toBeInTheDocument();
  expect(lookup).toHaveBeenLastCalledWith({
    kind: "deal",
    orgId,
    personId: null,
    dealId: null,
    ownerUserId: otherOwnerId,
    query: "",
  });
});

it("masks RTL results, enforces the query limit and distinguishes a denied lookup from no matches", async () => {
  const lookup = vi
    .fn<ProjectAnchorLookup>()
    .mockResolvedValueOnce({ ok: false, error: "project_unavailable" })
    .mockResolvedValueOnce({ ok: true, value: [person] })
    .mockResolvedValue({ ok: true, value: [] });
  const props = orgForm(lookup);
  render(<ControlledCreationView {...props} locale="fa" />);
  fireEvent.click(screen.getByRole("button", { name: "مخاطب (اختیاری)" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("موردی پیدا نشد.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
  const option = await screen.findByRole("option", { name: person.label });
  const portal = option.closest('[data-slot="popover-content"]');
  expect(portal).toHaveClass(BLOCK_CLASS, "ph-no-capture");
  expect(portal).toHaveAttribute("dir", "rtl");
  const input = screen.getByRole("combobox", { name: "جستجوی مخاطبان" });
  expect(input).toHaveAttribute("maxlength", "120");
  fireEvent.change(input, { target: { value: "x".repeat(145) } });
  expect(screen.queryByRole("option", { name: person.label })).not.toBeInTheDocument();
  await screen.findByText("موردی پیدا نشد.");
  expect(lookup.mock.lastCall?.[0].query).toBe("x".repeat(120));
});

it("keeps a superseded query's private results out of the open picker", async () => {
  const pending = deferred<Awaited<ReturnType<ProjectAnchorLookup>>>();
  const lookup = vi
    .fn<ProjectAnchorLookup>()
    .mockImplementationOnce(() => pending.promise)
    .mockResolvedValueOnce({ ok: true, value: [] });
  const props = orgForm(lookup);
  render(<ControlledCreationView {...props} locale="en" />);
  fireEvent.click(screen.getByRole("button", { name: "Contact (optional)" }));
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByRole("combobox", { name: "Search contacts" }), {
    target: { value: "Other" },
  });
  await screen.findByText("No matches.");
  await act(async () => {
    pending.resolve({ ok: true, value: [person] });
    await pending.promise;
  });
  expect(screen.queryByRole("option", { name: person.label })).not.toBeInTheDocument();
  expect(screen.getByText("No matches.")).toBeInTheDocument();
});

it("removes both labels on an authoritative denial, retains the draft and allows clearing and reselection", async () => {
  const lookup = vi
    .fn<ProjectAnchorLookup>()
    .mockResolvedValueOnce({ ok: true, value: [person] })
    .mockResolvedValueOnce({ ok: true, value: [deal] })
    .mockResolvedValueOnce({ ok: false, error: "project_unavailable" })
    .mockResolvedValueOnce({ ok: true, value: [person] });
  const props = orgForm(lookup);
  let retained = props.draft;
  props.onDraftChange = (next) => {
    retained = next;
  };
  const view = render(<ControlledCreationView {...props} locale="en" />);
  await pick("Contact (optional)", person.label);
  await pick("Deal (optional)", deal.label);
  expect(screen.getByRole("button", { name: "Deal (optional)" })).toHaveAccessibleDescription(
    deal.label,
  );
  fireEvent.click(screen.getByRole("button", { name: "Contact (optional)" }));
  await screen.findByRole("alert");
  for (const label of [person.label, deal.label]) {
    expect(screen.queryByText(label)).not.toBeInTheDocument();
    expect(document.querySelector(`[aria-description="${label}"]`)).toBeNull();
  }
  expect(retained.input).toMatchObject({
    orgId,
    ownerUserId: ownerId,
    title: props.draft.input.title,
    intentId: props.draft.input.intentId,
    personId: person.id,
    dealId: deal.id,
  });
  expect(props.submit).not.toHaveBeenCalled();
  view.unmount();
  render(<ControlledCreationView {...props} draft={retained} locale="en" />);
  expect(
    screen.getByRole("button", { name: "Contact (optional)" }),
  ).not.toHaveAccessibleDescription();
  expect(screen.getByText("Deal selected")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear deal" }));
  expect(retained.input).toMatchObject({ personId: person.id, dealId: null });
  fireEvent.click(screen.getByRole("button", { name: "Clear contact" }));
  await pick("Contact (optional)", person.label);
  expect(screen.getByRole("button", { name: "Contact (optional)" })).toHaveAccessibleDescription(
    person.label,
  );
  expect(screen.queryByText(deal.label)).not.toBeInTheDocument();
});

it("retains the editable selection after a transport failure", async () => {
  const lookup = vi
    .fn<ProjectAnchorLookup>()
    .mockResolvedValueOnce({ ok: true, value: [person] })
    .mockRejectedValueOnce(new Error("network unavailable"));
  const props = orgForm(lookup);
  render(<ControlledCreationView {...props} locale="en" />);
  await pick("Contact (optional)", person.label);
  fireEvent.click(screen.getByRole("button", { name: "Deal (optional)" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Contact (optional)" })).toHaveAccessibleDescription(
    person.label,
  );
  expect(screen.getByRole("button", { name: "Clear contact" })).toBeEnabled();
  expect(screen.getByRole("textbox", { name: "Project name" })).toHaveValue(
    props.draft.input.title,
  );
  expect(props.submit).not.toHaveBeenCalled();
});
