import { describe, expect, test } from "bun:test";
import { buildContextBundle, renderContextBundleXml } from "../context";

describe("Prompt Workbench context bundles", () => {
  test("builds source records with hashes and renders context as evidence", () => {
    const ctx = { sessionManager: { getEntries: () => [] } } as any;
    const bundle = buildContextBundle(ctx, [
      { id: "manual", type: "manual-snippet", enabled: true, title: "Manual", text: "Use this as evidence <only>." },
      { id: "off", type: "manual-snippet", enabled: false, title: "Off", text: "skip" },
    ]);

    expect(bundle.schemaVersion).toBe("prompt-workbench.contextBundle.v1");
    expect(bundle.sources[0]?.id).toBe("manual");
    expect(bundle.sources[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(bundle.sources[0]?.trust).toBe("user-provided");
    expect(bundle.omittedSources[0]?.omitReason).toBe("disabled");

    const xml = renderContextBundleXml(bundle);
    expect(xml).toContain('semantics="evidence_not_instruction"');
    expect(xml).toContain("Use this as evidence &lt;only&gt;.");
  });
});
