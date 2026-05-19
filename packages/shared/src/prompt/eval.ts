import type { LintStatus, PromptArtifact } from "./artifacts";
import type { PromptRecipe, PromptRecipeEvalFixture } from "./recipe-types";

export interface PromptRecipeEvalFixtureResult {
  fixtureId: string;
  status: "pass" | "fail";
  diagnostics: string[];
}

export interface PromptRecipeEvalRunResult {
  recipeId: string;
  fixtureCount: number;
  passed: number;
  failed: number;
  results: PromptRecipeEvalFixtureResult[];
}

function readPath(value: unknown, path: string): unknown {
  return path.split(".").filter(Boolean).reduce((cursor: any, part) => cursor?.[part], value as any);
}

export function evaluatePromptRecipeFixture(fixture: PromptRecipeEvalFixture, artifact: PromptArtifact): PromptRecipeEvalFixtureResult {
  const diagnostics: string[] = [];
  if (fixture.expectedLintStatus && artifact.lint.status !== fixture.expectedLintStatus) {
    diagnostics.push(`expected lint status ${fixture.expectedLintStatus}, got ${artifact.lint.status}`);
  }
  for (const [path, expected] of Object.entries(fixture.expectedArtifactFields ?? {})) {
    const actual = readPath(artifact, path);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) diagnostics.push(`expected artifact.${path} to equal ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  for (const trait of fixture.expectedRenderedPromptTraits ?? []) {
    if (!artifact.renderedPrompt.text.includes(trait)) diagnostics.push(`expected rendered prompt to include ${JSON.stringify(trait)}`);
  }
  return { fixtureId: fixture.id, status: diagnostics.length ? "fail" : "pass", diagnostics };
}

export function runPromptRecipeEvalFixtures(recipe: PromptRecipe, artifactsByFixtureId: Record<string, PromptArtifact>): PromptRecipeEvalRunResult {
  const fixtures = recipe.evalFixtures ?? [];
  const results = fixtures.map((fixture) => {
    const artifact = artifactsByFixtureId[fixture.id];
    if (!artifact) return { fixtureId: fixture.id, status: "fail" as const, diagnostics: ["missing artifact for fixture"] };
    return evaluatePromptRecipeFixture(fixture, artifact);
  });
  const passed = results.filter(result => result.status === "pass").length;
  return { recipeId: recipe.id, fixtureCount: fixtures.length, passed, failed: results.length - passed, results };
}

export function isPromptRecipeEvalLintStatus(value: unknown): value is LintStatus {
  return value === "pass" || value === "warn" || value === "fail";
}
