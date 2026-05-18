import { describe, expect, test } from "bun:test";
import { byteTruncate, materializePrompt, validatePromptFragment, type PromptMaterialFragment } from "../src/prompt";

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

  test("diagnoses missing refs by default", async () => {
    const result = await materializePrompt({ kind: "ref", id: "missing" });

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.severity).toBe("warning");
    expect(result.diagnostics[0]?.code).toBe("unknown-ref");
    expect(result.diagnostics[0]?.refId).toBe("missing");
  });

  test("honors missing ref error policy", async () => {
    const result = await materializePrompt(
      { kind: "ref", id: "missing" },
      { policy: { onMissingRef: "error" } },
    );

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.code).toBe("unknown-ref");
  });

  test("honors missing ref omit policy", async () => {
    const result = await materializePrompt(
      { kind: "ref", id: "missing" },
      { policy: { onMissingRef: "omit" } },
    );

    expect(result.text).toBe("");
    expect(result.diagnostics).toEqual([]);
  });

  test("detects ref cycles", async () => {
    const result = await materializePrompt(
      { kind: "ref", id: "a" },
      { refs: { a: { kind: "ref", id: "b" }, b: { kind: "ref", id: "a" } } },
    );

    expect(result.text).toBe("");
    expect(result.diagnostics.some(item => item.code === "cycle-detected")).toBe(true);
  });

  test("diagnoses unsupported fragment kinds at runtime", async () => {
    const result = await materializePrompt({ kind: "unknown", text: "ignored" } as unknown as PromptMaterialFragment);

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.code).toBe("unsupported-fragment");
  });

  test("diagnoses malformed runtime fragment shapes", async () => {
    const result = await materializePrompt({ text: "ignored" } as unknown as PromptMaterialFragment);

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.code).toBe("unsupported-fragment");
  });

  test("diagnoses malformed known-kind fragments instead of throwing", async () => {
    const malformedFragments = [
      { kind: "compose" },
      { kind: "join", fragments: [] },
      { kind: "section", title: "Missing children" },
      { kind: "truncate", maxBytes: 10 },
      { kind: "artifact", include: "content" },
      { kind: "when", fragment: { kind: "text", text: "ignored" } },
    ];

    for (const fragment of malformedFragments) {
      const result = await materializePrompt(fragment as unknown as PromptMaterialFragment);
      expect(result.text).toBe("");
      expect(result.diagnostics[0]?.severity).toBe("error");
      expect(result.diagnostics[0]?.code).toBe("unsupported-fragment");
    }
  });

  test("validates malformed known-kind fragments", () => {
    const result = validatePromptFragment({ kind: "compose" });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("invalid-fragment");
    expect(result.issues[0]?.path).toBe("$root.fragments");
  });

  test("diagnoses cyclic condition fragments instead of throwing", async () => {
    const condition: any = { op: "not" };
    condition.condition = condition;

    const result = await materializePrompt({ kind: "when", condition, fragment: { kind: "text", text: "ignored" } } as unknown as PromptMaterialFragment);

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.code).toBe("unsupported-fragment");
  });

  test("fragment validation allows reused object references that are not cycles", () => {
    const child = { kind: "text", text: "repeat" } as const;
    const result = validatePromptFragment({ kind: "compose", fragments: [child, child] });

    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  test("byte truncation preserves UTF-8 boundaries", () => {
    const result = byteTruncate("😀x", 3);

    expect(result.text).toBe("");
    expect(result.renderedBytes).toBe(0);
    expect(result.text).not.toContain("�");
  });

  test("truncates fragment content by byte budget and records manifest truncation", async () => {
    const result = await materializePrompt({ kind: "truncate", maxBytes: 16, fragment: { kind: "text", text: "abcdefghijklmnopqrstuvwxyz" } });

    expect(result.manifest.outputBytes).toBeLessThanOrEqual(16);
    expect(result.manifest.truncations).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("content-truncated");
  });

  test("honors root budget truncate policy", async () => {
    const result = await materializePrompt(
      { kind: "text", text: "abcdefghijklmnopqrstuvwxyz" },
      { budgets: { maxBytes: 16 }, policy: { onBudgetExceeded: "truncate" } },
    );

    expect(result.manifest.outputBytes).toBeLessThanOrEqual(16);
    expect(result.diagnostics.some(item => item.code === "budget-exceeded")).toBe(true);
    expect(result.diagnostics.some(item => item.code === "content-truncated")).toBe(true);
    expect(result.manifest.truncations).toHaveLength(1);
  });

  test("honors root budget omit policy", async () => {
    const result = await materializePrompt(
      { kind: "text", text: "abcdefghijklmnopqrstuvwxyz" },
      { budgets: { maxBytes: 16 }, policy: { onBudgetExceeded: "omit" } },
    );

    expect(result.text).toBe("");
    expect(result.diagnostics[0]?.code).toBe("budget-exceeded");
    expect(result.manifest.truncations).toHaveLength(0);
  });

  test("honors root budget error policy", async () => {
    const result = await materializePrompt(
      { kind: "text", text: "abcdefghijklmnopqrstuvwxyz" },
      { budgets: { maxBytes: 16 }, policy: { onBudgetExceeded: "error" } },
    );

    expect(result.text).toBe("abcdefghijklmnopqrstuvwxyz");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.code).toBe("budget-exceeded");
    expect(result.manifest.truncations).toHaveLength(0);
  });

  test("renders artifact metadata and records artifact refs", async () => {
    const result = await materializePrompt({
      kind: "artifact",
      include: "metadata",
      ref: { type: "file", id: "spec", path: "docs/spec.md", sha256: "abc123", trust: "trusted" },
    });

    expect(result.text).toContain("[artifact type=file id=spec path=docs/spec.md");
    expect(result.manifest.artifactRefs).toHaveLength(1);
  });

  test("renders inline artifact content", async () => {
    const result = await materializePrompt({
      kind: "artifact",
      include: "content",
      ref: { type: "inline", id: "note", content: "Inline note" },
    });

    expect(result.text).toBe("Inline note");
    expect(result.diagnostics).toEqual([]);
  });

  test("renders artifact content through resolver", async () => {
    const result = await materializePrompt(
      { kind: "artifact", include: "content", ref: { type: "file", id: "file-a", path: "a.md" } },
      {},
      { readArtifact: ref => ({ ref, content: "Resolved file content" }) },
    );

    expect(result.text).toBe("Resolved file content");
  });

  test("diagnoses unavailable artifact content and falls back to metadata", async () => {
    const result = await materializePrompt({ kind: "artifact", include: "content", ref: { type: "file", id: "missing", path: "missing.md" } });

    expect(result.text).toContain("[artifact type=file id=missing path=missing.md");
    expect(result.diagnostics[0]?.code).toBe("artifact-unavailable");
  });

  test("truncates artifact content and records ref id", async () => {
    const result = await materializePrompt({
      kind: "artifact",
      include: "content",
      maxBytes: 16,
      ref: { type: "inline", id: "long", content: "abcdefghijklmnopqrstuvwxyz" },
    });

    expect(result.manifest.outputBytes).toBeLessThanOrEqual(16);
    expect(result.manifest.truncations[0]?.refId).toBe("long");
    expect(result.diagnostics.some(item => item.code === "content-truncated")).toBe(true);
  });

  test("evaluates data-only conditions", async () => {
    const result = await materializePrompt(
      { kind: "when", condition: { op: "optionEquals", key: "include", value: true }, fragment: { kind: "text", text: "included" } },
      { options: { include: true } },
    );

    expect(result.text).toBe("included");
  });
});
