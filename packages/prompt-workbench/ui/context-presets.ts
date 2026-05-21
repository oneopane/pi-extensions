import type { ContextSource, ImproveOptions } from "../types";

export type ContextPresetId = "raw-only" | "session-tail" | "last-assistant" | "custom";

export type ContextPresetDefinition = {
  id: ContextPresetId;
  label: string;
  detail: string;
};

export const CONTEXT_PRESETS: readonly ContextPresetDefinition[] = [
  { id: "raw-only", label: "Raw notes only", detail: "Ignore session-derived context for this generation." },
  { id: "session-tail", label: "Raw notes + recent conversation", detail: "Use the configured recent conversation tail." },
  { id: "last-assistant", label: "Raw notes + last assistant response", detail: "Use the latest assistant response and leave manual snippets intact." },
  { id: "custom", label: "Custom", detail: "Use the advanced source toggles exactly as configured." },
];

export function contextPresetLabel(id: ContextPresetId): string {
  return CONTEXT_PRESETS.find((preset) => preset.id === id)?.label ?? id;
}

function cloneSources(sources: ContextSource[]): ContextSource[] {
  return sources.map((source) => ({ ...source } as ContextSource));
}

function sessionTail(sources: ContextSource[]): Extract<ContextSource, { type: "session-tail" }> | undefined {
  return sources.find((source) => source.type === "session-tail") as Extract<ContextSource, { type: "session-tail" }> | undefined;
}

function lastAssistant(sources: ContextSource[]): Extract<ContextSource, { type: "last-assistant-message" }> | undefined {
  return sources.find((source) => source.type === "last-assistant-message") as Extract<ContextSource, { type: "last-assistant-message" }> | undefined;
}

function hasEnabledManualSnippet(sources: ContextSource[]): boolean {
  return sources.some((source) => source.type === "manual-snippet" && source.enabled);
}

export function deriveContextPreset(options: Pick<ImproveOptions, "contextPolicy">, sources: ContextSource[]): ContextPresetId {
  if (options.contextPolicy === "raw-only") return "raw-only";
  if (options.contextPolicy === "raw-plus-session-tail") return "session-tail";

  const sessionEnabled = sessionTail(sources)?.enabled ?? false;
  const lastAssistantEnabled = lastAssistant(sources)?.enabled ?? false;
  if (lastAssistantEnabled && !sessionEnabled && !hasEnabledManualSnippet(sources)) return "last-assistant";
  return "custom";
}

export function applyContextPreset(
  options: Pick<ImproveOptions, "contextPolicy">,
  sources: ContextSource[],
  preset: ContextPresetId,
): { options: Pick<ImproveOptions, "contextPolicy">; contextSources: ContextSource[] } {
  const next = cloneSources(sources);
  let contextPolicy = options.contextPolicy;

  if (preset === "raw-only") {
    contextPolicy = "raw-only";
  } else if (preset === "session-tail") {
    contextPolicy = "raw-plus-session-tail";
    const source = sessionTail(next);
    if (source) source.enabled = true;
    else next.unshift({ id: "session-tail", type: "session-tail", enabled: true, maxMessages: 20, maxChars: 25_000, includeToolCalls: true });
  } else if (preset === "last-assistant") {
    contextPolicy = "custom";
    const session = sessionTail(next);
    if (session) session.enabled = false;
    const source = lastAssistant(next);
    if (source) source.enabled = true;
    else next.push({ id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 });
  } else {
    contextPolicy = "custom";
  }

  return { options: { contextPolicy }, contextSources: next };
}
