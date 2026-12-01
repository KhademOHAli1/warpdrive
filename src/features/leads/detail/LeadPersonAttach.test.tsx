// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LeadPersonAttach } from "./LeadPersonAttach";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  update: vi.fn(),
  query: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/features/leads/leadServerActions", () => ({ updateLeadAction: mocks.update }));
vi.mock("@/utils/csrfCookie", () => ({ readCsrfToken: () => "csrf-token" }));
vi.mock("@/lib/trpc-client", () => ({
  trpc: { contacts: { listPeopleForOrg: { useQuery: mocks.query } } },
}));

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.update.mockResolvedValue({
    ok: true,
    value: { id: "lead-1", updatedAt: "2026-11-28T00:00:01.000Z" },
  });
  mocks.query.mockReturnValue({
    isLoading: false,
    isError: false,
    data: [
      {
        id: "person-1",
        name: "Dana Smith",
        primaryEmail: "dana@example.com",
        orgId: "org-1",
        deletedAt: null,
      },
      {
        id: "person-2",
        name: "Other organization",
        primaryEmail: null,
        orgId: "org-2",
        deletedAt: null,
      },
      {
        id: "person-3",
        name: "Deleted",
        primaryEmail: null,
        orgId: "org-1",
        deletedAt: new Date(),
      },
    ],
  });
});

function view() {
  return render(
    <LeadPersonAttach
      leadId="lead-1"
      updatedAt="2026-11-28T00:00:00.000Z"
      orgId="org-1"
      orgName="Acme"
    />,
  );
}

it("shows only active people in the lead organization and requires explicit confirmation", async () => {
  view();
  expect(mocks.query).toHaveBeenCalledWith({ orgId: "org-1" });
  expect(screen.queryByRole("option", { name: "Other organization" })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Deleted" })).not.toBeInTheDocument();
  const link = screen.getByRole("button", { name: "Link person" });
  expect(link).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Select a person"), { target: { value: "person-1" } });
  expect(
    screen.getByText("Link Dana Smith — dana@example.com at Acme to this lead?"),
  ).toBeInTheDocument();
  expect(mocks.update).not.toHaveBeenCalled();
  fireEvent.click(link);
  await waitFor(() =>
    expect(mocks.update).toHaveBeenCalledWith(
      { leadId: "lead-1", personId: "person-1", expectedUpdatedAt: "2026-11-28T00:00:00.000Z" },
      "csrf-token",
    ),
  );
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
});

it("clears the selection and refreshes after a rejected or uncertain write", async () => {
  mocks.update.mockResolvedValue({ ok: false, error: { id: "E_LEAD_007" } });
  view();
  fireEvent.change(screen.getByLabelText("Select a person"), { target: { value: "person-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Link person" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not link this person");
  expect(screen.getByRole("button", { name: "Link person" })).toBeDisabled();
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("reports a failed people query without enabling a write", () => {
  mocks.query.mockReturnValue({ isLoading: false, isError: true });
  view();
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load people");
  expect(screen.getByRole("button", { name: "Link person" })).toBeDisabled();
});

it("does not offer indistinguishable contact records for selection", () => {
  mocks.query.mockReturnValue({
    isLoading: false,
    isError: false,
    data: [
      { id: "one", name: "Alex", primaryEmail: null, orgId: "org-1", deletedAt: null },
      { id: "two", name: "Alex", primaryEmail: null, orgId: "org-1", deletedAt: null },
    ],
  });
  view();
  expect(screen.queryByRole("option", { name: "Alex" })).not.toBeInTheDocument();
  expect(screen.getByText(/Some people have identical details/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Link person" })).toBeDisabled();
});

it("honors hidden email fields in choices and confirmation", () => {
  render(
    <LeadPersonAttach
      leadId="lead-1"
      updatedAt="2026-11-28T00:00:00.000Z"
      orgId="org-1"
      orgName="Acme"
      hideEmail
    />,
  );
  expect(screen.getByRole("option", { name: "Dana Smith" })).toBeInTheDocument();
  expect(screen.queryByText(/dana@example.com/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Select a person"), { target: { value: "person-1" } });
  expect(screen.getByText("Link Dana Smith at Acme to this lead?")).toBeInTheDocument();
  expect(screen.queryByText(/dana@example.com/)).not.toBeInTheDocument();
});

it("treats same-name contacts as ambiguous when distinguishing emails are hidden", () => {
  mocks.query.mockReturnValue({
    isLoading: false,
    isError: false,
    data: [
      { id: "one", name: "Alex", primaryEmail: "one@example.com", orgId: "org-1", deletedAt: null },
      { id: "two", name: "Alex", primaryEmail: "two@example.com", orgId: "org-1", deletedAt: null },
    ],
  });
  render(
    <LeadPersonAttach
      leadId="lead-1"
      updatedAt="2026-11-28T00:00:00.000Z"
      orgId="org-1"
      orgName="Acme"
      hideEmail
    />,
  );
  expect(screen.queryByRole("option", { name: /Alex/ })).not.toBeInTheDocument();
  expect(screen.getByText(/Some people have identical details/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Link person" })).toBeDisabled();
});

it("clears a selected cached person on query failure and does not restore it on recovery", () => {
  const original = mocks.query();
  const props = {
    leadId: "lead-1",
    updatedAt: "2026-11-28T00:00:00.000Z",
    orgId: "org-1",
    orgName: "Acme",
  };
  const { rerender } = render(<LeadPersonAttach {...props} />);
  fireEvent.change(screen.getByLabelText("Select a person"), { target: { value: "person-1" } });
  expect(screen.getByRole("button", { name: "Link person" })).toBeEnabled();
  mocks.query.mockReturnValue({ ...original, isError: true });
  rerender(<LeadPersonAttach {...props} />);
  const button = screen.getByRole("button", { name: "Link person" });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(mocks.update).not.toHaveBeenCalled();
  mocks.query.mockReturnValue(original);
  rerender(<LeadPersonAttach {...props} />);
  expect(screen.getByLabelText("Select a person")).toHaveValue("");
  expect(button).toBeDisabled();
});

it("prevents submission while a cached people query is refetching", () => {
  const original = mocks.query();
  const props = {
    leadId: "lead-1",
    updatedAt: "2026-11-28T00:00:00.000Z",
    orgId: "org-1",
    orgName: "Acme",
  };
  const { rerender } = render(<LeadPersonAttach {...props} />);
  fireEvent.change(screen.getByLabelText("Select a person"), { target: { value: "person-1" } });
  mocks.query.mockReturnValue({ ...original, isFetching: true });
  rerender(<LeadPersonAttach {...props} />);
  expect(screen.getByRole("button", { name: "Link person" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Link person" }));
  expect(mocks.update).not.toHaveBeenCalled();
});
