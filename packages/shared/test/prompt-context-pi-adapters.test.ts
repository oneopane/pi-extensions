import { describe, expect, test } from "bun:test";
import { buildPromptContextBundle, renderBundleForSessionPrompt, sanitizePromptContextSources, toAgentsFilesOverrideEntry, toPiCustomMessage, toPiUserMessageContent, validatePromptContextSources } from "../src/prompt/context";

describe("prompt context Pi adapters and validation", () => {
  test("returns pure adapter shapes without invoking Pi", async () => {
    const bundle = await buildPromptContextBundle([{ kind: "inline-text", id: "note", text: "adapter evidence" }], { id: "adapter" }, { readTextFile: () => "" });

    expect(renderBundleForSessionPrompt(bundle, "Do the task")).toContain("<user_prompt>");
    expect(toPiUserMessageContent(bundle, "Do the task")).toContain("adapter evidence");
    const custom = toPiCustomMessage(bundle);
    expect(custom.customType).toBe("prompt-context-bundle");
    expect(custom.details.bundleId).toBe("adapter");
    const file = toAgentsFilesOverrideEntry(bundle, { format: "markdown" });
    expect(file.path).toBe(".pi/context-bundles/adapter.md");
    expect(file.content).toContain("adapter evidence");
  });

  test("validates and sanitizes unknown source input", () => {
    const validation = validatePromptContextSources([{ kind: "file-slice", path: "a.ts", ranges: [{ startLine: 1, endLine: 1 }] }, { kind: "bogus" }]);
    expect(validation.ok).toBe(false);
    expect(validation.issues.some(issue => issue.code === "unsupported-context-source")).toBe(true);

    const sanitized = sanitizePromptContextSources([{ kind: "inline-text", text: "keep" }, { kind: "inline-text", text: 1 }]);
    expect(sanitized.ok).toBe(true);
    expect(sanitized.sanitizedSources?.length).toBe(1);
  });
});
