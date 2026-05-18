import { describe, expect, test } from "bun:test";
import { parsePromptRecipe, validatePromptRecipe } from "../src/prompt";

const validRecipe = {
  schemaVersion: "prompt.recipe.v1",
  assetType: "recipe",
  id: "prd",
  label: "PRD request",
  description: "Improve rough product notes into a PRD-writing prompt.",
  command: {
    enabled: true,
  },
  primitives: [
    { id: "capture.clean", params: { removeFiller: true } },
    { id: "capture.resolve-chronology" },
    { id: "prompt.add-downstream-response-guidance" },
  ],
  defaults: {
    verbosity: "detailed",
    questionsPolicy: "include-in-output",
  },
  optionsUi: {
    groups: [
      {
        id: "output",
        label: "Output",
        options: ["verbosity", "questionsPolicy"],
        primitiveParams: [{ primitive: "capture.clean", param: "removeFiller" }],
      },
    ],
  },
  improvementGuidance: "Improve the raw capture into a downstream prompt.",
  downstreamResponseGuidance: "Ask the downstream model to produce a PRD.",
  selectionHints: ["product", "requirements"],
};

describe("shared prompt recipe validation", () => {
  test("validates and normalizes a valid parsed recipe object", () => {
    const result = validatePromptRecipe(validRecipe);

    expect(result.ok).toBe(true);
    expect(result.recipe?.schemaVersion).toBe("prompt.recipe.v1");
    expect(result.recipe?.assetType).toBe("recipe");
    expect(result.recipe?.command?.name).toBe("prompt:prd");
    expect(result.recipe?.primitives).toHaveLength(3);
  });

  test("accepts JSON strings", () => {
    const recipe = parsePromptRecipe(JSON.stringify(validRecipe));

    expect(recipe.id).toBe("prd");
    expect(recipe.command?.name).toBe("prompt:prd");
  });

  test("accepts legacy schema alias with warning and normalizes to canonical schema", () => {
    const result = validatePromptRecipe({ ...validRecipe, schemaVersion: "prompt-workbench.recipe.v1" });

    expect(result.ok).toBe(true);
    expect(result.recipe?.schemaVersion).toBe("prompt.recipe.v1");
    expect(result.issues[0]?.severity).toBe("warning");
    expect(result.issues[0]?.code).toBe("legacy-schema-version");
  });

  test("allows omitted assetType by default and normalizes it", () => {
    const { assetType: _assetType, ...withoutAssetType } = validRecipe;
    const result = validatePromptRecipe(withoutAssetType);

    expect(result.ok).toBe(true);
    expect(result.recipe?.assetType).toBe("recipe");
  });

  test("can require authored assetType", () => {
    const { assetType: _assetType, ...withoutAssetType } = validRecipe;
    const result = validatePromptRecipe(withoutAssetType, { requireAssetType: true });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("missing-required-field");
  });

  test("fails on missing required fields", () => {
    const result = validatePromptRecipe({ schemaVersion: "prompt.recipe.v1", id: "missing-fields" });

    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.path === "$.label")).toBe(true);
    expect(result.issues.some(issue => issue.path === "$.description")).toBe(true);
  });

  test("fails on unsupported schema version", () => {
    const result = validatePromptRecipe({ ...validRecipe, schemaVersion: "prompt.recipe.v2" });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("invalid-schema-version");
  });

  test("fails on unknown primitive IDs", () => {
    const result = validatePromptRecipe({ ...validRecipe, primitives: [{ id: "unknown.primitive" }] });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("unknown-primitive");
  });

  test("fails on invalid primitive params shape", () => {
    const result = validatePromptRecipe({ ...validRecipe, primitives: [{ id: "capture.clean", params: "bad" }] });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("invalid-primitive-params");
  });

  test("keeps generic defaults without validating Prompt Workbench option keys", () => {
    const result = validatePromptRecipe({ ...validRecipe, defaults: { anyProductSpecificOption: "accepted-in-shared" } });

    expect(result.ok).toBe(true);
    expect(result.recipe?.defaults).toEqual({ anyProductSpecificOption: "accepted-in-shared" });
  });

  test("validates optionsUi primitive param refs", () => {
    const result = validatePromptRecipe({
      ...validRecipe,
      optionsUi: {
        groups: [{ id: "bad", label: "Bad", primitiveParams: [{ primitive: "unknown.primitive", param: "x" }] }],
      },
    });

    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("unknown-primitive");
  });

  test("throws from parsePromptRecipe on invalid input", () => {
    expect(() => parsePromptRecipe("not json")).toThrow();
  });
});
