export type RaptorAuthoringMode = "disabled" | "local" | "model";

export function resolveRaptorAuthoringMode(
  nodeEnv: string | undefined,
  configured?: string,
): RaptorAuthoringMode {
  if (configured === "disabled" || configured === "local") return configured;
  const useDefault = configured === undefined || configured === "";
  if (nodeEnv === "development" && useDefault) return "model";
  if (configured === "model" && (nodeEnv === "development" || nodeEnv === "production")) {
    return "model";
  }
  return nodeEnv === "production" && useDefault ? "local" : "disabled";
}
