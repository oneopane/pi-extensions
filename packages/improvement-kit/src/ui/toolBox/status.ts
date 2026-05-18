import { findScalar } from "./extract";

export type NormalizedToolBoxStatus = "completed" | "running" | "failed" | "error" | "timeout" | "warning" | "cancelled" | "paused";

export function normalizeToolBoxStatus(details: Record<string, unknown>, context?: { isError?: boolean } | undefined, isPartial?: boolean): NormalizedToolBoxStatus {
  if (isPartial) return "running";
  if (context?.isError) return "error";
  const raw = String(findScalar(details, ["status", "state", "failureKind"]) ?? "completed").toLowerCase();
  if (/cancel/.test(raw)) return "cancelled";
  if (/pause|interrupt/.test(raw)) return "paused";
  if (/timeout|timed[_-]?out/.test(raw)) return "timeout";
  if (/fail|error|invalid|blocked/.test(raw)) return "failed";
  if (/warn|partial/.test(raw)) return "warning";
  if (/queued|running|active|pending|progress/.test(raw)) return "running";
  if (/success|succeed|complete|completed|done|valid/.test(raw)) return "completed";
  return "completed";
}

export function defaultStatusGlyph(status: string): string {
  if (status === "completed") return "✓";
  if (status === "running") return "…";
  if (status === "failed" || status === "error") return "✗";
  if (status === "timeout") return "◷";
  if (status === "warning") return "⚠";
  if (status === "cancelled") return "⊘";
  if (status === "paused") return "⏸";
  return "✓";
}

export function defaultStatusThemeToken(status: string): string {
  if (status === "failed" || status === "error") return "error";
  if (status === "warning" || status === "timeout" || status === "paused" || status === "running") return "warning";
  return "success";
}
