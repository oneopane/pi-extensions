import { describe, expect, test } from "bun:test";
import { createPreparedPromptHandoffEnvelope, createCompactPromptArtifactManifest } from "../persistence";
import { applyRefinementPatch, type RefinementPatch } from "../refinement-patch";
import { renderRecipesDoctor } from "../recipes-command";
import { createWorkbenchState } from "../state";
import type { PromptTemplate, WorkbenchState } from "../types";
import type { LoadedPromptRecipe, RecipeLoadResult } from "../recipe-loader";
import type { PromptRecipe } from "@oneopane/shared/prompt";

const template: PromptTemplate = {
  id: "test",
  label: "Test",
  description: "Test",
  defaultOptions: {},
  selectionHints: [],
  body: "Improve.",
  sourcePath: "test",
};

function stateWithArtifact(): WorkbenchState {
  const state = createWorkbenchState({ capture: { source: "command-args", text: "rough capture" }, template });
  state.promptArtifact = {
    schemaVersion: "prompt.artifact.v1",
    id: "artifact-1",
    sourceDraftSha256: "draft",
    intent: { objective: "Old objective" },
    deliverable: { kind: "prompt" },
    acceptanceCriteria: [],
    verification: [],
    assumptions: [],
    ambiguities: [],
    openQuestions: [],
    contextUsageClaims: [],
    finalPromptCandidate: "Old objective",
    renderedPrompt: { text: "Old objective", sha256: "old", renderer: "test", targetProfileId: "generic.prompt.v1", byteLength: 13 },
    finalPromptSha256: "old",
    approvalState: "draft",
    lint: { status: "pass", diagnostics: [], summary: { status: "pass", counts: { info: 0, warning: 0, error: 0, blocking: 0 } } },
    targetCompatibility: { status: "pass", targetProfileId: "generic.prompt.v1", diagnostics: [] },
    diagnostics: [],
    provenance: { rawCaptureSha256: "raw", generationManifestSha256: "gen", targetProfileId: "generic.prompt.v1" },
  };
  return state;
}

describe("prompt workbench wave 3 product surfaces", () => {
  test("creates inert handoff envelopes without execution permission", () => {
    const state = stateWithArtifact();
    const envelope = createPreparedPromptHandoffEnvelope(state.promptArtifact!);

    expect(envelope.handoffKind).toBe("prepared-prompt");
    expect(envelope.preparedPrompt).toBe("Old objective");
    expect(envelope.preparationBoundary.executionAllowed).toBe(false);
    expect(envelope.preparationBoundary.executionAdapter).toBeNull();
  });

  test("persists compact manifests with hashes and refs only", () => {
    const manifest = createCompactPromptArtifactManifest(stateWithArtifact());

    expect(manifest?.artifactId).toBe("artifact-1");
    expect(manifest?.privacyMode).toBe("hashes-only");
    expect(JSON.stringify(manifest)).not.toContain("rough capture");
    expect(JSON.stringify(manifest)).not.toContain("Old objective");
  });

  test("applies validated refinement patches deterministically", () => {
    const state = stateWithArtifact();
    const patch: RefinementPatch = {
      schemaVersion: "prompt.refinementPatch.v1",
      baseArtifactId: state.promptArtifact!.id,
      baseArtifactSha256: createPreparedPromptHandoffEnvelope(state.promptArtifact!).artifactSha256,
      operations: [
        { op: "set", path: "/intent/objective", value: "New objective" },
        { op: "append", path: "/acceptanceCriteria", value: "Meets requirements" },
      ],
    };

    const result = applyRefinementPatch(state, patch);

    expect(result.ok).toBe(true);
    expect(state.promptArtifact?.intent.objective).toBe("New objective");
    expect(state.promptArtifact?.acceptanceCriteria[0]?.id).toBe("ac-1");
    expect(state.currentDraft).toContain("New objective");
  });

  test("renders recipe doctor with search dirs, diagnostics, command collisions, and target profiles", () => {
    const recipe: PromptRecipe = { schemaVersion: "prompt.recipe.v1", assetType: "recipe", id: "x", label: "X", description: "X", command: { enabled: true, name: "prompt:workbench" } };
    const loaded: LoadedPromptRecipe = { recipe, source: { scope: "project", path: "/tmp/x.recipe.yaml", sha256: "0".repeat(64) }, issues: [] };
    const loadResult: RecipeLoadResult = { recipes: new Map([["x", loaded]]), loaded: [loaded], diagnostics: [], searchDirs: [{ dir: "/tmp/recipes", scope: "project", source: "project", precedence: 0 }] };

    const text = renderRecipesDoctor(loadResult);

    expect(text).toContain("prompt:workbench");
    expect(text).toContain("recipe-command-reserved");
    expect(text).toContain("/tmp/recipes");
    expect(text).toContain("pam.placeholder.v1");
  });
});
