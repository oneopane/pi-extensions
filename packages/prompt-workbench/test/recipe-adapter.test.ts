import { describe, expect, test } from "bun:test";
import { improveOptionsToJsonRecord, recipeDefaultsToImproveOptions, recipeToPromptTemplate, templateToRecipe, validateRecipeDefaultsForImproveOptions } from "../recipe-adapter";
import type { PromptTemplate } from "../types";

const template: PromptTemplate = {
  id: "coding-agent-request",
  label: "Coding agent request",
  description: "Improve notes into a coding-agent prompt.",
  defaultOptions: { verbosity: "concise", tone: "strict" },
  selectionHints: ["code", "agent"],
  body: "Turn rough coding notes into an actionable prompt.",
  sourcePath: "templates/builtin/coding-agent-request.md",
};

describe("prompt workbench recipe adapter", () => {
  test("maps current templates to shared prompt recipes", () => {
    const recipe = templateToRecipe(template);

    expect(recipe.schemaVersion).toBe("prompt.recipe.v1");
    expect(recipe.assetType).toBe("recipe");
    expect(recipe.id).toBe(template.id);
    expect(recipe.label).toBe(template.label);
    expect(recipe.description).toBe(template.description);
    expect(recipe.defaults).toEqual({ verbosity: "concise", tone: "strict" });
    expect(recipe.improvementGuidance).toBe(template.body);
    expect(recipe.selectionHints).toEqual(template.selectionHints);
    expect(recipe.metadata?.promptWorkbenchTemplateSourcePath).toBe(template.sourcePath);
  });

  test("filters generic recipe defaults to known ImproveOptions", () => {
    const options = recipeDefaultsToImproveOptions({
      verbosity: "detailed",
      tone: "collaborative",
      preserveUserVoice: true,
      unknownOption: "ignored",
      acceptanceCriteria: "not-valid",
    });

    expect(options).toEqual({ verbosity: "detailed", tone: "collaborative", preserveUserVoice: true });
  });

  test("creates compatibility templates from recipes", () => {
    const recipe = templateToRecipe(template);
    const compatibilityTemplate = recipeToPromptTemplate({
      ...recipe,
      downstreamResponseGuidance: "Ask the downstream model to include verification.",
    });

    expect(compatibilityTemplate.id).toBe(template.id);
    expect(compatibilityTemplate.defaultOptions).toEqual({ verbosity: "concise", tone: "strict" });
    expect(compatibilityTemplate.body).toContain("Turn rough coding notes");
    expect(compatibilityTemplate.body).toContain("include verification");
    expect(compatibilityTemplate.sourcePath).toBe(`recipe:${template.id}`);
  });

  test("converts ImproveOptions subsets to JSON records", () => {
    expect(improveOptionsToJsonRecord({ verbosity: "balanced", latestNoteWins: true })).toEqual({
      verbosity: "balanced",
      latestNoteWins: true,
    });
  });

  test("reports recipe defaults Prompt Workbench will ignore", () => {
    const issues = validateRecipeDefaultsForImproveOptions({
      verbosity: "extreme",
      tone: "direct",
      unknownOption: true,
    });

    expect(issues.map(issue => issue.code)).toEqual(["invalid-default-option-value", "unknown-default-option"]);
    expect(issues.map(issue => issue.path)).toEqual(["$.defaults.verbosity", "$.defaults.unknownOption"]);
  });
});
