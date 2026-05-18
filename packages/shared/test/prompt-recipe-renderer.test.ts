import { describe, expect, test } from "bun:test";
import { renderRecipeGuidance, type PromptRecipe } from "../src/prompt";

const baseRecipe: PromptRecipe = {
  schemaVersion: "prompt.recipe.v1",
  assetType: "recipe",
  id: "prd",
  label: "PRD request",
  description: "Improve rough product notes into a PRD-writing prompt.",
  tags: ["product", "prd"],
  primitives: [
    { id: "capture.clean", params: { removeFiller: true } },
    { id: "capture.resolve-chronology" },
    { id: "prompt.add-downstream-response-guidance" },
  ],
  defaults: {
    verbosity: "balanced",
    questionsPolicy: "include-in-output",
  },
  improvementGuidance: "Interpret the raw capture as product discovery notes. Do not write the PRD.",
  downstreamResponseGuidance: "Ask the downstream model to produce a PRD with goals, non-goals, risks, and acceptance criteria.",
  selectionHints: ["requirements"],
};

describe("shared prompt recipe renderer", () => {
  test("renders deterministic recipe and primitive guidance with manifest provenance", async () => {
    const first = await renderRecipeGuidance(baseRecipe, { optionValues: { verbosity: "detailed" } });
    const second = await renderRecipeGuidance(baseRecipe, { optionValues: { verbosity: "detailed" } });

    expect(first.text).toContain("## Recipe metadata");
    expect(first.text).toContain("ID: prd");
    expect(first.text).toContain("## Selected options and defaults");
    expect(first.text).toContain('- verbosity: "detailed"');
    expect(first.text).toContain("## Recipe improvement guidance");
    expect(first.text).toContain("Interpret the raw capture as product discovery notes.");
    expect(first.text).toContain("### capture.clean — Clean capture");
    expect(first.text).toContain("## Recipe downstream response guidance");
    expect(first.text).toContain("Ask the downstream model to produce a PRD");
    expect(first.manifest.outputSha256).toBe(second.manifest.outputSha256);
    expect(first.manifest.rootAsset?.id).toBe("prd");
    expect(first.manifest.assetRefs[0]?.id).toBe("prd");
    expect(first.manifest.primitiveApplications).toHaveLength(3);
  });

  test("preserves separated guidance sections", async () => {
    const result = await renderRecipeGuidance(baseRecipe);

    expect(result.sections.improvementGuidance).toContain("Do not write the PRD");
    expect(result.sections.improvementGuidance).not.toContain("produce a PRD with goals");
    expect(result.sections.downstreamResponseGuidance).toContain("produce a PRD with goals");
    expect(result.sections.primitiveImprovementGuidance).toContain("Clean up rough capture");
    expect(result.sections.primitiveDownstreamGuidance).toContain("eventual downstream response");
  });

  test("omits disabled primitives and returns diagnostics", async () => {
    const result = await renderRecipeGuidance({
      ...baseRecipe,
      primitives: [
        { id: "capture.clean", enabled: false },
        { id: "intent.extract-objective" },
      ],
    });

    expect(result.text).not.toContain("### capture.clean");
    expect(result.text).toContain("### intent.extract-objective");
    expect(result.diagnostics.some(item => item.code === "disabled-primitive")).toBe(true);
    expect(result.manifest.primitiveApplications?.map(item => item.id)).toEqual(["intent.extract-objective"]);
  });

  test("uses deterministic last-wins policy for duplicate non-repeatable primitives", async () => {
    const result = await renderRecipeGuidance({
      ...baseRecipe,
      primitives: [
        { id: "style.set-tone", params: { tone: "strict" } },
        { id: "style.set-tone", params: { tone: "collaborative" } },
      ],
    });

    expect(result.text).not.toContain('- tone: "strict"');
    expect(result.text).toContain('- tone: "collaborative"');
    expect(result.primitiveApplications).toHaveLength(1);
    expect(result.primitiveApplications[0]?.index).toBe(1);
    expect(result.diagnostics.some(item => item.code === "duplicate-primitive-id")).toBe(true);
  });

  test("reports primitive validation warnings while still rendering valid applications", async () => {
    const result = await renderRecipeGuidance({
      ...baseRecipe,
      primitives: [{ id: "capture.clean", params: { extra: true } }],
    });

    expect(result.text).toContain("### capture.clean — Clean capture");
    expect(result.text).toContain("- extra: true");
    expect(result.diagnostics.some(item => item.code === "unknown-param" && item.severity === "warning")).toBe(true);
  });

  test("reports primitive validation errors and omits invalid applications", async () => {
    const result = await renderRecipeGuidance({
      ...baseRecipe,
      primitives: [{ id: "capture.clean", params: { removeFiller: "yes" } }],
    });

    expect(result.text).not.toContain("### capture.clean — Clean capture");
    expect(result.primitiveApplications).toEqual([]);
    expect(result.diagnostics.some(item => item.code === "invalid-params" && item.severity === "error")).toBe(true);
  });

  test("materializes recipe fragments with effective options", async () => {
    const result = await renderRecipeGuidance({
      ...baseRecipe,
      fragments: [
        {
          kind: "when",
          condition: { op: "optionEquals", key: "includeExtra", value: true },
          fragment: { kind: "text", text: "Extra deterministic fragment" },
        },
      ],
    }, { optionValues: { includeExtra: true } });

    expect(result.text).toContain("## Recipe fragments");
    expect(result.text).toContain("Extra deterministic fragment");
  });
});
