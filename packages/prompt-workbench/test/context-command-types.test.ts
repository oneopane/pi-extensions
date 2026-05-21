import { describe, expect, test } from "bun:test";
import { PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE, PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION, isValidContextCommandName, sanitizeExportSlug, sanitizePromptContextCommandExportSpec, validatePromptContextCommandExportSpec } from "../context-export-types";

function baseSpec(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: PROMPT_CONTEXT_COMMAND_EXPORT_SCHEMA_VERSION,
    assetType: PROMPT_CONTEXT_COMMAND_EXPORT_ASSET_TYPE,
    id: "ship-it",
    title: "Ship It",
    description: "Prepare the ship-it prompt",
    command: { name: "prompt:ship-it", description: "Prepare ship-it" },
    prompt: { text: "Summarize the current work and risks.", argumentInsertion: "append-section" },
    context: {
      mode: "dynamic",
      sources: [
        { kind: "file-slice", id: "plan", path: "docs/plan.md", ranges: [{ startLine: 1, endLine: 12 }], priority: 10 },
      ],
      buildOptions: {
        root: "/repo",
        budget: { maxBytes: 20_000, perSourceMaxBytes: 8_000, onSourceOverBudget: "truncate", onBundleOverBudget: "omit-sources" },
      },
    },
    privacy: { mode: "hashes-only" },
    provenance: { exportedAt: "2026-05-20T00:00:00.000Z", exporter: "test" },
    ...extra,
  };
}

describe("Prompt Workbench context command export contracts", () => {
  test("validates data-only dynamic specs and defaults shared render options", () => {
    const result = validatePromptContextCommandExportSpec(baseSpec());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected valid spec");
    expect(result.spec.schemaVersion).toBe("prompt.contextCommandExport.v1");
    expect(result.spec.assetType).toBe("prompt-context-command-export");
    expect(result.spec.command.name).toBe("prompt:ship-it");
    expect(result.spec.context.sources[0]?.kind).toBe("file-slice");
    expect(result.spec.context.renderOptions).toEqual({ format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true });
    expect(result.spec.context.buildOptions?.budget?.onBundleOverBudget).toBe("omit-sources");
    expect(result.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  });

  test("delegates context source validation to shared prompt context contracts", () => {
    const result = validatePromptContextCommandExportSpec(baseSpec({
      context: { mode: "dynamic", sources: [{ kind: "file-slice", path: "docs/plan.md" }] },
    }));

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error",
      code: "invalid-context-source",
      path: "$.context.sources[0].ranges",
    }));
  });

  test("sanitization drops malformed shared sources as diagnostics instead of crashing", () => {
    const result = sanitizePromptContextCommandExportSpec(baseSpec({
      context: {
        mode: "dynamic",
        sources: [
          { kind: "inline-text", id: "ok", text: "Keep this snippet." },
          { kind: "file-slice", id: "bad", path: "missing-ranges.ts" },
        ],
      },
    }));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected sanitized spec");
    expect(result.spec.context.sources).toHaveLength(1);
    expect(result.spec.context.sources[0]?.kind).toBe("inline-text");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: "warning", code: "invalid-context-source" }));
  });

  test("defaults generated command names to prompt namespace and can enforce namespace", () => {
    const defaulted = validatePromptContextCommandExportSpec(baseSpec({ command: undefined }));
    expect(defaulted.ok).toBe(true);
    if (!defaulted.ok) throw new Error("expected defaulted command");
    expect(defaulted.spec.command.name).toBe("prompt:ship-it");
    expect(defaulted.diagnostics).toContainEqual(expect.objectContaining({ code: "context-command-name-defaulted", commandName: "prompt:ship-it" }));

    const outsideNamespace = validatePromptContextCommandExportSpec(baseSpec({ command: { name: "ship-it" } }));
    expect(outsideNamespace.ok).toBe(false);
    expect(outsideNamespace.diagnostics).toContainEqual(expect.objectContaining({ code: "invalid-context-command-name", commandName: "ship-it" }));

    const allowedOutsideNamespace = validatePromptContextCommandExportSpec(baseSpec({ command: { name: "ship-it" } }), { requirePromptNamespace: false });
    expect(allowedOutsideNamespace.ok).toBe(true);
  });

  test("validates command names and normalizes safe slugs", () => {
    expect(isValidContextCommandName("prompt:my-command")).toBe(true);
    expect(isValidContextCommandName("/prompt:bad")).toBe(false);
    expect(isValidContextCommandName("Prompt:Bad")).toBe(false);
    expect(isValidContextCommandName("my-command", { requirePromptNamespace: false })).toBe(true);
    expect(sanitizeExportSlug("/Prompt: Context Export!")).toBe("prompt-context-export");
  });

  test("reports structured diagnostics for malformed top-level specs", () => {
    const result = validatePromptContextCommandExportSpec({ schemaVersion: "wrong", assetType: "wrong" });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual(expect.arrayContaining([
      "invalid-context-command-schema",
      "invalid-context-command-asset-type",
      "missing-context-command-field",
      "invalid-context-command-prompt",
      "invalid-context-command-context",
    ]));
  });
});
