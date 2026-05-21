import { describe, expect, test } from "bun:test";
import { buildPromptContextBundle, createPromptContextBundle } from "../src/prompt/context";

const files = new Map<string, string>([
  ["/repo/src/a.ts", "one\ntwo\nthree\nfour\nfive"],
  ["/repo/src/b.ts", "bee\nsecond"],
]);
const services = {
  readTextFile(path: string) {
    const text = files.get(path);
    if (text === undefined) throw new Error(`missing ${path}`);
    return text;
  },
};

describe("prompt context builder", () => {
  test("builds deterministic file-slice bundles with hashes and ranges", async () => {
    const bundle = await buildPromptContextBundle([
      { kind: "file-slice", id: "a", path: "src/a.ts", ranges: [{ startLine: 2, endLine: 3 }], contextLines: 1, language: "ts" },
    ], { id: "ctx", root: "/repo", renderer: { lineNumbers: true } }, services);

    expect(bundle.schemaVersion).toBe("prompt.contextBundle.v1");
    expect(bundle.sources[0]?.mergedRanges).toEqual([{ startLine: 1, endLine: 4 }]);
    expect(bundle.sources[0]?.renderedContent).toContain("2 | two");
    expect(bundle.sources[0]?.provenance.fullFileSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(bundle.render?.text).toContain("semantics=\"evidence_not_instruction\"");
  });

  test("preserves priority order and records budget omissions", async () => {
    const bundle = await buildPromptContextBundle([
      { kind: "inline-text", id: "low", priority: 0, text: "x".repeat(120) },
      { kind: "inline-text", id: "high", priority: 10, text: "important" },
    ], { id: "budget", budget: { maxBytes: 700, onBundleOverBudget: "omit-sources" } }, services);

    expect(bundle.sources.map(source => source.id)).toEqual(["high"]);
    expect(bundle.omittedSources.some(source => source.id === "low" && source.reason === "budget-exhausted")).toBe(true);
  });

  test("builder wrapper and omitted error cases are ergonomic", async () => {
    const bundle = await createPromptContextBundle({ id: "builder", root: "/repo" })
      .addFileSlice("../secret.txt", { id: "secret", ranges: [{ startLine: 1, endLine: 1 }] })
      .addInlineText({ id: "note", text: "research note" })
      .build(services);

    expect(bundle.sources.map(source => source.id)).toEqual(["note"]);
    expect(bundle.omittedSources[0]?.reason).toBe("path-outside-root");
  });
});
