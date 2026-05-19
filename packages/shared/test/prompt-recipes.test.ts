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
  deliverable: {
    kind: "prd-writing-prompt",
    format: "markdown",
    description: "A prompt asking the downstream model to produce a PRD.",
    requiredSections: ["Summary", "Goals"],
    outputExpectations: ["Directly usable prompt text"],
  },
  target: {
    defaultProfile: "pi.prompt.v1",
    compatibleProfiles: ["generic.prompt.v1", "pi.prompt.v1"],
    maxPromptBytes: 12000,
  },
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
    expect(result.recipe?.deliverable?.kind).toBe("prd-writing-prompt");
    expect(result.recipe?.target?.defaultProfile).toBe("pi.prompt.v1");
  });

  test("accepts JSON strings", () => {
    const recipe = parsePromptRecipe(JSON.stringify(validRecipe));

    expect(recipe.id).toBe("prd");
    expect(recipe.command?.name).toBe("prompt:prd");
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

  test("warns but does not fail when deliverable contract is missing", () => {
    const { deliverable: _deliverable, ...withoutDeliverable } = validRecipe;
    const result = validatePromptRecipe(withoutDeliverable);

    expect(result.ok).toBe(true);
    expect(result.issues.some(issue => issue.severity === "warning" && issue.code === "missing-deliverable-contract")).toBe(true);
  });

  test("fails malformed deliverable and target metadata", () => {
    const result = validatePromptRecipe({ ...validRecipe, deliverable: { kind: "" }, target: { maxPromptBytes: -1 } });

    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.path === "$.deliverable.kind")).toBe(true);
    expect(result.issues.some(issue => issue.path === "$.target.maxPromptBytes")).toBe(true);
  });

  test("validates recipe fragments during recipe validation", () => {
    const result = validatePromptRecipe({
      ...validRecipe,
      fragments: [
        { kind: "compose", fragments: [{ kind: "text", text: "ok" }, { kind: "section", title: "Bad", fragments: "not-array" }] },
        { kind: "when", condition: { op: "missing" }, fragment: { kind: "text", text: "conditional" } },
        { kind: "artifact", ref: { type: "bad-ref" } },
        { kind: "unsupported", text: "nope" },
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.issues.some(issue => issue.path === "$.fragments[0].fragments[1].fragments")).toBe(true);
    expect(result.issues.some(issue => issue.code === "invalid-condition" && issue.path === "$.fragments[1].condition.op")).toBe(true);
    expect(result.issues.some(issue => issue.path === "$.fragments[2].ref.type")).toBe(true);
    expect(result.issues.some(issue => issue.code === "unsupported-fragment" && issue.path === "$.fragments[3].kind")).toBe(true);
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
