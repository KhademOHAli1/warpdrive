import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RAPTOR_CORE_COMMAND,
  RAPTOR_REQUEST_BYTES,
} from "@/features/workflows/v2/raptor/chatContract";
import { POST } from "./route";

const { mode, core, mutate } = vi.hoisted(() => ({
  mode: vi.fn<() => "disabled" | "local" | "model">(),
  core: vi.fn(),
  mutate: vi.fn(),
}));
vi.mock("@/frontend/config", () => ({ raptorAuthoringMode: mode }));
vi.mock("@/frontend/trpc", () => ({ coreClient: core }));

const workflowId = "b77674e0-4ed7-465b-a3eb-3ef3f1234082";
const body = { messages: [{ role: "user", text: "Build a synthetic workflow." }], definition: {} };

function forward(source: BodyInit, token?: string) {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: token === undefined ? {} : { "x-raptor-csrf": token },
    body: source,
    duplex: "half",
  };
  const request = new Request(`https://example.invalid/api/raptor/${workflowId}`, init);
  return POST(request, { params: Promise.resolve({ workflowId }) });
}

beforeEach(() => {
  mode.mockReset().mockReturnValue("local");
  mutate.mockReset();
  core.mockReset().mockReturnValue({ commands: { execute: { mutate } } });
});

describe("Raptor Web admission", () => {
  it("keeps the disabled route and missing CSRF tokens away from Core", async () => {
    mode.mockReturnValueOnce("disabled");
    const disabled = await forward(JSON.stringify(body), "synthetic-csrf");
    expect(disabled.status).toBe(404);
    expect((await forward(JSON.stringify(body))).status).toBe(403);
    expect(core).not.toHaveBeenCalled();
  });

  it("stops accepting a streamed body at the byte limit before calling Core", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(RAPTOR_REQUEST_BYTES));
        controller.enqueue(Uint8Array.of(1));
      },
      cancel,
    });
    const response = await forward(stream, "synthetic-csrf");
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect(core).not.toHaveBeenCalled();
  });

  it("forwards a valid command as one request and marks its response private", async () => {
    const reply = { mode: "local", message: "Synthetic reply." };
    mutate.mockResolvedValueOnce({ value: { ok: true, value: reply } });
    const response = await forward(JSON.stringify(body), "synthetic-csrf");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(reply);
    expect(core).toHaveBeenCalledExactlyOnceWith({ writableCookies: true });
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      { name: RAPTOR_CORE_COMMAND, args: [workflowId, body, "synthetic-csrf"] },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("keeps model saturation distinct from provider failure", async () => {
    mutate.mockResolvedValueOnce({ value: { ok: false, error: "busy" } });
    const response = await forward(JSON.stringify(body), "synthetic-csrf");
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
