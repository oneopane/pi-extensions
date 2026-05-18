import { describe, expect, test } from "bun:test";
import { materializePrompt, type PromptMaterialFragment } from "../src/prompt";

describe("shared prompt materializer", () => {
  test("renders text, compose, and section fragments deterministically", async () => {
    const fragment: PromptMaterialFragment = {
      kind: "section",
      title: "Goal",
      fragments: [
        { kind: "text", text: "Build the shared prompt substrate." },
        { kind: "compose", fragments: [{ kind: "text", text: "Keep it headless." }, { kind: "text", text: "Keep it deterministic." }] },
      ],
    };

    const first = await materializePrompt(fragment);
    const second = await materializePrompt(fragment);

    expect(first.text).toContain("## Goal");
    expect(first.text).toContain("Build the shared prompt substrate.");
    expect(first.text).toContain("Keep it deterministic.");
    expect(first.manifest.outputSha256).toBe(second.manifest.outputSha256);
    expect(first.diagnostics).toEqual([]);
  });

  test("resolves refs from render context", async () => {
    const result = await materializePrompt(
      { kind: "ref", id: "intro" },
      { refs: { intro: { kind: "text", text: "Referenced text" } } },
    );

    expect(result.text).toBe("Referenced text");
    expect(result.diagnostics).toEqual([]);
  });

  test("diagnoses missing refs", async () => {
    const result = await materializePrompt({ kind: "ref", id: "missing" });

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.code).toBe("unknown-ref");
    expect(result.diagnostics[0]?.refId).toBe("missing");
  });

  test("truncates by byte budget and records manifest truncation", async () => {
    const result = await materializePrompt({ kind: "truncate", maxBytes: 16, fragment: { kind: "text", text: "abcdefghijklmnopqrstuvwxyz" } });

    expect(result.manifest.outputBytes).toBeLessThanOrEqual(16);
    expect(result.manifest.truncations).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("content-truncated");
  });

  test("evaluates data-only conditions", async () => {
    const result = await materializePrompt(
      { kind: "when", condition: { op: "optionEquals", key: "include", value: true }, fragment: { kind: "text", text: "included" } },
      { options: { include: true } },
    );

    expect(result.text).toBe("included");
  });
});
