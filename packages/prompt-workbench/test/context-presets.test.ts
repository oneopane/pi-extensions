import { describe, expect, test } from "bun:test";
import { defaultContextSources } from "../context";
import type { ContextSource, ImproveOptions } from "../types";
import { applyContextPreset, deriveContextPreset } from "../ui/context-presets";

const baseOptions: Pick<ImproveOptions, "contextPolicy"> = { contextPolicy: "raw-plus-session-tail" };

function manualSnippet(): Extract<ContextSource, { type: "manual-snippet" }> {
  return { id: "manual-1", type: "manual-snippet", enabled: true, title: "Manual", text: "manual context" };
}

describe("prompt workbench context presets", () => {
  test("derives raw-only and session-tail presets from context policy", () => {
    expect(deriveContextPreset({ contextPolicy: "raw-only" }, defaultContextSources())).toBe("raw-only");
    expect(deriveContextPreset({ contextPolicy: "raw-plus-session-tail" }, defaultContextSources())).toBe("session-tail");
  });

  test("derives last-assistant only for simple custom last-assistant context", () => {
    const sources: ContextSource[] = [
      { ...defaultContextSources()[0]!, enabled: false },
      { id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 },
    ];

    expect(deriveContextPreset({ contextPolicy: "custom" }, sources)).toBe("last-assistant");
    expect(deriveContextPreset({ contextPolicy: "custom" }, [...sources, manualSnippet()])).toBe("custom");
  });

  test("applies raw-only without deleting or mutating manual snippets", () => {
    const sources = [...defaultContextSources(), manualSnippet()];
    const result = applyContextPreset(baseOptions, sources, "raw-only");

    expect(result.options.contextPolicy).toBe("raw-only");
    expect(result.contextSources).toHaveLength(2);
    expect(result.contextSources.find((source) => source.type === "manual-snippet")).toMatchObject({ title: "Manual", enabled: true });
    expect(sources.find((source) => source.type === "manual-snippet")).toMatchObject({ enabled: true });
  });

  test("applies recent conversation by ensuring session tail exists and is enabled", () => {
    const result = applyContextPreset({ contextPolicy: "custom" }, [], "session-tail");

    expect(result.options.contextPolicy).toBe("raw-plus-session-tail");
    expect(result.contextSources.find((source) => source.type === "session-tail")).toMatchObject({ enabled: true, maxMessages: 20, maxChars: 25_000 });
  });

  test("applies last assistant by enabling/creating it while preserving manual snippets", () => {
    const sources = [...defaultContextSources(), manualSnippet()];
    const result = applyContextPreset(baseOptions, sources, "last-assistant");

    expect(result.options.contextPolicy).toBe("custom");
    expect(result.contextSources.find((source) => source.type === "session-tail")).toMatchObject({ enabled: false });
    expect(result.contextSources.find((source) => source.type === "last-assistant-message")).toMatchObject({ enabled: true, maxChars: 8_000 });
    expect(result.contextSources.find((source) => source.type === "manual-snippet")).toMatchObject({ title: "Manual", enabled: true });
  });
});
