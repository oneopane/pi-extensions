import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPreparedPromptHandoffEnvelope, createCompactPromptArtifactManifest, exportPromptArtifactJson, findLatestCompactPromptArtifactManifestEntry, rehydratePromptWorkbenchFromActiveBranch, writePromptWorkbenchExport } from "../persistence";
import { applyRefinementPatch, extractRefinementPatchFromText, type RefinementPatch } from "../refinement-patch";
import { getPromptWorkbenchArgumentCompletions, importPromptRecipeFile, renderRecipesDoctor } from "../recipes-command";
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

  test("rehydrates compact manifests from active branch custom entries", async () => {
    const state = stateWithArtifact();
    const manifest = createCompactPromptArtifactManifest(state)!;
    const newer = { ...manifest, artifactId: "artifact-new", storedAt: "2026-05-19T10:00:00.000Z" };
    const pi = { getActiveBranchEntries: () => [
      { type: "custom", customType: "other", data: {} },
      { type: "custom", customType: manifest.customType, data: manifest, timestamp: "2026-05-19T09:00:00.000Z" },
      { type: "custom", customType: newer.customType, data: newer, timestamp: "2026-05-19T10:00:00.000Z" },
    ] };

    const found = await rehydratePromptWorkbenchFromActiveBranch(pi, state);

    expect(found?.artifactId).toBe("artifact-new");
    expect(state.persistedArtifactManifest?.artifactId).toBe("artifact-new");
    expect(findLatestCompactPromptArtifactManifestEntry(await pi.getActiveBranchEntries())?.artifactId).toBe("artifact-new");
    expect(JSON.stringify(found)).not.toContain("rough capture");
  });

  test("exports artifact JSON and inert handoff JSON to explicit destinations", async () => {
    const state = stateWithArtifact();
    const dir = await mkdtemp(join(tmpdir(), "prompt-workbench-export-"));
    const artifactPayload = exportPromptArtifactJson(state.promptArtifact!, { includeRawCapture: true, rawCapture: state.rawCapture });
    const artifactPath = await writePromptWorkbenchExport(dir, artifactPayload, { artifact: state.promptArtifact!, format: "artifact-json" });
    const handoffPath = await writePromptWorkbenchExport(join(dir, "handoff.json"), JSON.stringify(createPreparedPromptHandoffEnvelope(state.promptArtifact!), null, 2), { artifact: state.promptArtifact!, format: "handoff-envelope-json" });

    const artifactJson = JSON.parse(await readFile(artifactPath, "utf8"));
    const handoffJson = JSON.parse(await readFile(handoffPath, "utf8"));
    expect(artifactPath).toContain("artifact-1");
    expect(artifactJson.exportPrivacy.rawCaptureIncluded).toBe(true);
    expect(artifactJson.exportedRawCapture).toBe("rough capture");
    expect(handoffJson.preparationBoundary.executionAllowed).toBe(false);
    expect(JSON.stringify(handoffJson)).not.toContain("sendUserMessage");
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

  test("rejects invalid refinement patch bases and unsupported paths", () => {
    const state = stateWithArtifact();
    const badBase: RefinementPatch = { schemaVersion: "prompt.refinementPatch.v1", baseArtifactId: "wrong", baseArtifactSha256: "bad", operations: [{ op: "set", path: "/intent/objective", value: "New" }] };
    const badPath: RefinementPatch = { schemaVersion: "prompt.refinementPatch.v1", baseArtifactId: state.promptArtifact!.id, baseArtifactSha256: createPreparedPromptHandoffEnvelope(state.promptArtifact!).artifactSha256, operations: [{ op: "set", path: "/provenance/generationManifestSha256", value: "evil" }] };

    expect(applyRefinementPatch(state, badBase).ok).toBe(false);
    const result = applyRefinementPatch(state, badPath);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "unsupported-refinement-patch-path")).toBe(true);
  });

  test("malformed refinement patch JSON can be detected for whole-regeneration fallback", () => {
    expect(extractRefinementPatchFromText("<refinement_patch_json>{not json}</refinement_patch_json>")).toBeUndefined();
  });

  test("patch refinement drops stale finalPromptCandidate unless explicitly patched", () => {
    const state = stateWithArtifact();
    const patch: RefinementPatch = { schemaVersion: "prompt.refinementPatch.v1", baseArtifactId: state.promptArtifact!.id, baseArtifactSha256: createPreparedPromptHandoffEnvelope(state.promptArtifact!).artifactSha256, operations: [{ op: "set", path: "/intent/objective", value: "Structured objective" }] };

    const result = applyRefinementPatch(state, patch);

    expect(result.ok).toBe(true);
    expect(state.promptArtifact?.finalPromptCandidate).toBeUndefined();
    expect(state.promptArtifact?.renderedPrompt.text).toContain("Structured objective");
    expect(state.promptArtifact?.targetCompatibility.targetProfileId).toBe("generic.prompt.v1");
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
    expect(text).toContain("provenance: project");
    expect(text).toContain("Target profiles");
  });

  test("generates Prompt Workbench completion items", () => {
    const recipe: PromptRecipe = { schemaVersion: "prompt.recipe.v1", assetType: "recipe", id: "x", label: "X", description: "X" };
    const loaded: LoadedPromptRecipe = { recipe, source: { scope: "project", path: "/tmp/x.recipe.yaml", sha256: "0".repeat(64) }, issues: [] };
    const loadResult: RecipeLoadResult = { recipes: new Map([["x", loaded]]), loaded: [loaded], diagnostics: [], searchDirs: [] };

    const items = getPromptWorkbenchArgumentCompletions("art", loadResult);

    expect(items?.some(item => item.value === "artifact-json")).toBe(true);
    expect(getPromptWorkbenchArgumentCompletions("--include", loadResult)?.map(item => item.value)).toContain("--include-raw-capture");
  });

  test("imports recipe files as data-only project recipes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "prompt-workbench-recipe-"));
    const file = join(dir, "sample.recipe.yaml");
    const targetDir = join(dir, "project-recipes");
    await writeFile(file, "schemaVersion: prompt.recipe.v1\nassetType: recipe\nid: sample\nlabel: Sample\ndescription: Sample\ndeliverable:\n  kind: prompt\n", "utf8");

    const imported = await importPromptRecipeFile(file, dir, targetDir);

    expect(imported).toBe(join(targetDir, "sample.recipe.yaml"));
    expect(await readFile(imported, "utf8")).toContain("sample");
  });
});
