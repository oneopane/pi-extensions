import { describe, expect, test } from "bun:test";
import { evaluatePromptRecipeFixture, runPromptRecipeEvalFixtures, type PromptArtifact, type PromptRecipe } from "../src/prompt";

function artifact(): PromptArtifact {
  return {
    schemaVersion: "prompt.artifact.v1",
    id: "artifact-1",
    sourceDraftSha256: "draft",
    intent: { objective: "Write tests" },
    deliverable: { kind: "prompt" },
    acceptanceCriteria: [{ id: "ac-1", text: "Covers behavior" }],
    verification: [],
    assumptions: [],
    ambiguities: [],
    openQuestions: [],
    contextUsageClaims: [],
    renderedPrompt: { text: "Please write tests for behavior", sha256: "hash", renderer: "test", byteLength: 31, targetProfileId: "generic.prompt.v1" },
    finalPromptSha256: "hash",
    approvalState: "draft",
    lint: { status: "pass", diagnostics: [], summary: { status: "pass", counts: { info: 0, warning: 0, error: 0, blocking: 0 } } },
    targetCompatibility: { status: "pass", targetProfileId: "generic.prompt.v1", diagnostics: [] },
    diagnostics: [],
    provenance: { rawCaptureSha256: "raw", generationManifestSha256: "gen" },
  };
}

describe("prompt recipe eval fixtures", () => {
  test("checks expected artifact fields, lint status, and render traits", () => {
    const result = evaluatePromptRecipeFixture({ id: "fx", roughCapture: "tests", expectedArtifactFields: { "intent.objective": "Write tests" }, expectedLintStatus: "pass", expectedRenderedPromptTraits: ["write tests"] }, artifact());

    expect(result.status).toBe("pass");
  });

  test("runs fixture skeleton for recipe packs", () => {
    const recipe: PromptRecipe = { schemaVersion: "prompt.recipe.v1", assetType: "recipe", id: "r", label: "R", description: "R", evalFixtures: [{ id: "fx", roughCapture: "tests", expectedLintStatus: "fail" }] };
    const result = runPromptRecipeEvalFixtures(recipe, { fx: artifact() });

    expect(result.fixtureCount).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.results[0]?.diagnostics[0]).toContain("expected lint status");
  });
});
