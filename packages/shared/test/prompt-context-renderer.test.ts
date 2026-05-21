import { describe, expect, test } from "bun:test";
import { buildPromptContextBundle, contextBundleToArtifactRef, contextBundleToPromptFragment, materializePrompt, renderPromptContextBundle, renderPromptContextBundleMarkdown, renderPromptContextBundleXml } from "../src/prompt";

describe("prompt context renderers", () => {
  test("renders XML with escaping, hashes, and omitted metadata", async () => {
    const bundle = await buildPromptContextBundle([
      { kind: "inline-text", id: "note", title: "A&B", text: "<unsafe>\ncontent" },
      { kind: "inline-text", id: "off", enabled: false, text: "hidden" },
    ], { id: "ctx" }, { readTextFile: () => "" });

    const xml = renderPromptContextBundleXml(bundle);
    expect(xml).toContain("trust=\"untrusted\"");
    expect(xml).toContain("A&amp;B");
    expect(xml).toContain("<![CDATA[<unsafe>");
    expect(xml).toContain("omitted_source");
  });

  test("renders Markdown and root truncation with UTF-8 byte budget", async () => {
    const bundle = await buildPromptContextBundle([{ kind: "inline-text", id: "emoji", text: "😀".repeat(20) }], { id: "md" }, { readTextFile: () => "" });
    const markdown = renderPromptContextBundleMarkdown(bundle);
    expect(markdown).toContain("evidence_not_instruction");
    const rendered = renderPromptContextBundle(bundle, { format: "markdown", maxBytes: 120 });
    expect(rendered.byteLength).toBeLessThanOrEqual(120);
    expect(rendered.truncated).toBe(true);
  });

  test("composes through existing artifact materializer", async () => {
    const bundle = await buildPromptContextBundle([{ kind: "inline-text", id: "note", text: "artifact context" }], { id: "artifact" }, { readTextFile: () => "" });
    const ref = contextBundleToArtifactRef(bundle);
    expect(ref.type).toBe("context");
    expect(ref.trust).toBe("untrusted");
    const fragment = contextBundleToPromptFragment(bundle);
    const materialized = await materializePrompt(fragment);
    expect(materialized.text).toContain("artifact context");
    expect(materialized.manifest.artifactRefs[0]?.type).toBe("context");
  });
});
