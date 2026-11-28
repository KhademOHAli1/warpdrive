import { describe, expect, it } from "vitest";
import { resolveRaptorAuthoringMode } from "./availability";

describe("Raptor deployment mode", () => {
  it.each([
    ["production", undefined, "local"],
    ["production", "", "local"],
    ["production", "model", "model"],
    ["production", "disabled", "disabled"],
    ["production", "unknown", "disabled"],
    ["development", undefined, "model"],
    ["development", "local", "local"],
    ["test", undefined, "disabled"],
  ])("resolves %s with configuration %s to %s", (environment, configured, expected) => {
    expect(resolveRaptorAuthoringMode(environment, configured)).toBe(expected);
  });
});
