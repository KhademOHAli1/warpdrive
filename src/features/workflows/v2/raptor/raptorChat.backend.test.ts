import { beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/types/result";
import { RAPTOR_REQUEST_BYTES, type RaptorTurnRequest } from "./chatContract";
import { raptorTurnAction } from "./raptorChat.backend";

const { mode, csrf, context, access, provider } = vi.hoisted(() => ({
  mode: vi.fn<() => "disabled" | "local" | "model">(),
  csrf: vi.fn(),
  context: vi.fn(),
  access: vi.fn(),
  provider: vi.fn(),
}));
vi.mock("./availability", () => ({ resolveRaptorAuthoringMode: mode }));
vi.mock("@/config/env", () => ({ env: { NODE_ENV: "production" } }));
vi.mock("@/features/identity/actions/shared", () => ({ guardCsrf: csrf }));
vi.mock("@/server/trpc/context", () => ({ createContext: context }));
vi.mock("@/server/request", () => ({ backendRequest: () => undefined }));
vi.mock("../shared", () => ({ authorizedWorkflow: access }));
vi.mock("../aiActions", () => ({ readWorkflowAiProvider: provider }));

const workflowId = "b77674e0-4ed7-465b-a3eb-3ef3f1234082";
const request: RaptorTurnRequest = {
  messages: [{ role: "user", text: "Start manually and wait 5 minutes." }],
  definition: {
    schemaVersion: 2,
    trigger: { type: "manual", config: {} },
    nodes: [],
    edges: [],
    entryNodeIds: [],
  },
};

beforeEach(() => {
  mode.mockReset().mockReturnValue("local");
  csrf.mockReset().mockResolvedValue(ok(true));
  context.mockReset().mockResolvedValue({ db: {}, actor: { id: "synthetic-editor" } });
  access.mockReset().mockResolvedValue(ok({ workflow: { archivedAt: null } }));
  provider.mockReset().mockResolvedValue(null);
});

describe("Raptor Core admission", () => {
  it("proposes a local draft without reading provider configuration", async () => {
    expect(await raptorTurnAction(workflowId, request, "synthetic-csrf")).toMatchObject({
      ok: true,
      value: { mode: "local", definition: { nodes: [{ type: "DELAY" }] } },
    });
    expect(access).toHaveBeenCalledExactlyOnceWith(
      {},
      { id: "synthetic-editor" },
      workflowId,
      "edit",
      expect.any(AbortSignal),
    );
    expect(provider).not.toHaveBeenCalled();
  });

  it("keeps disabled, CSRF-denied and unauthorized calls away from the provider", async () => {
    mode.mockReturnValueOnce("disabled");
    expect(await raptorTurnAction(workflowId, request, "synthetic-csrf")).toEqual(err("denied"));
    expect(csrf).not.toHaveBeenCalled();

    mode.mockReturnValue("model");
    csrf.mockResolvedValueOnce(err("invalid CSRF"));
    expect(await raptorTurnAction(workflowId, request, "synthetic-csrf")).toEqual(err("denied"));
    expect(context).not.toHaveBeenCalled();

    access.mockResolvedValueOnce(err("no access"));
    expect(await raptorTurnAction(workflowId, request, "synthetic-csrf")).toEqual(err("denied"));
    access.mockResolvedValueOnce(ok({ workflow: { archivedAt: new Date() } }));
    expect(await raptorTurnAction(workflowId, request, "synthetic-csrf")).toEqual(err("denied"));
    expect(provider).not.toHaveBeenCalled();
  });

  it("enforces its own request budget on a direct Core command", async () => {
    const oversized = {
      ...request,
      definition: { ...request.definition, layout: { note: "x".repeat(RAPTOR_REQUEST_BYTES) } },
    };
    expect(await raptorTurnAction(workflowId, oversized, "synthetic-csrf")).toEqual(
      err("too_large"),
    );
    expect(access).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it("bounds simultaneous model turns before provider lookup and releases capacity when they finish", async () => {
    mode.mockReturnValue("model");
    const response = ok({
      status: 200,
      headers: {},
      body: { choices: [{ message: { content: "Synthetic model response." } }] },
    });
    let resolve!: (value: typeof response) => void;
    const promise = new Promise<typeof response>((complete) => {
      resolve = complete;
    });
    const complete = vi.fn().mockReturnValue(promise);
    provider.mockResolvedValue({
      models: ["synthetic-model"],
      defaultModel: "synthetic-model",
      request: complete,
    });
    const run = () => raptorTurnAction(workflowId, request, "synthetic-csrf");
    const first = run();
    const second = run();
    try {
      await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
      expect(await run()).toEqual(err("busy"));
      expect(provider).toHaveBeenCalledTimes(2);
    } finally {
      resolve(response);
      await Promise.all([first, second]);
    }
    expect(await run()).toMatchObject({ ok: true, value: { mode: "model" } });
    expect(complete).toHaveBeenCalledTimes(3);
  });
});
