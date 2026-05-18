import { describe, expect, test } from "bun:test";
import { defaultStatusGlyph, defaultStatusThemeToken, normalizeToolBoxStatus } from "@oneopane/shared/toolbox";

describe("toolBox status", () => {
  test("normalizes common statuses", () => {
    expect(normalizeToolBoxStatus({ status: "succeeded" })).toBe("completed");
    expect(normalizeToolBoxStatus({ status: "output_invalid" })).toBe("failed");
    expect(normalizeToolBoxStatus({ status: "timed_out" })).toBe("timeout");
    expect(normalizeToolBoxStatus({ state: "queued" })).toBe("running");
    expect(normalizeToolBoxStatus({ status: "cancelled" })).toBe("cancelled");
    expect(normalizeToolBoxStatus({ status: "paused" })).toBe("paused");
    expect(normalizeToolBoxStatus({ status: "warning" })).toBe("warning");
  });

  test("context and partial state override details", () => {
    expect(normalizeToolBoxStatus({ status: "succeeded" }, undefined, true)).toBe("running");
    expect(normalizeToolBoxStatus({ status: "succeeded" }, { isError: true })).toBe("error");
  });

  test("default glyphs include timeout and warning", () => {
    expect(defaultStatusGlyph("completed")).toBe("✓");
    expect(defaultStatusGlyph("running")).toBe("…");
    expect(defaultStatusGlyph("failed")).toBe("✗");
    expect(defaultStatusGlyph("timeout")).toBe("◷");
    expect(defaultStatusGlyph("warning")).toBe("⚠");
    expect(defaultStatusGlyph("cancelled")).toBe("⊘");
    expect(defaultStatusGlyph("paused")).toBe("⏸");
  });

  test("default theme tokens group status severities", () => {
    expect(defaultStatusThemeToken("completed")).toBe("success");
    expect(defaultStatusThemeToken("running")).toBe("warning");
    expect(defaultStatusThemeToken("timeout")).toBe("warning");
    expect(defaultStatusThemeToken("failed")).toBe("error");
    expect(defaultStatusThemeToken("error")).toBe("error");
  });
});
