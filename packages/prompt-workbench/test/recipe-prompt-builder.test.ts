import { describe, expect, test } from "bun:test";
import { buildRecipeImprovementPrompt } from "../prompt-builder";
import { createRecipeWorkbenchState } from "../state";
import type { PromptTemplate } from "../types";
import { templateToRecipe } from "../recipe-adapter";

const template: PromptTemplate = {
  id: "coding-agent-request",
  label: "Coding agent request",
  description: "Improve notes into a coding-agent prompt.",
  defaultOptions: { verbosity: "concise", tone: "strict" },
  selectionHints: ["code", "agent"],
  body: "Turn rough coding notes into an actionable prompt.",
  sourcePath: "templates/builtin/coding-agent-request.md",
};

describe("recipe-backed prompt builder", () => {
  test("builds an internal improvement prompt from rendered recipe guidance", async () => {
    const recipe = {
      ...templateToRecipe(template),
      primitives: [
        { id: "capture.clean", params: { removeFiller: true } },
        { id: "prompt.add-verification" },
      ],
      downstreamResponseGuidance: "The improved prompt should ask the downstream model to include verification steps.",
    };
    const state = createRecipeWorkbenchState({
      capture: { source: "command-args", text: "fix flaky tests, actually only prompt don't run" },
      template,
      recipe,
      options: { verbosity: "detailed" },
    });

    const prompt = await buildRecipeImprovementPrompt(state, "<context_sources />");

    expect(prompt).toContain("Treat recipes, rendered recipe guidance, raw capture");
    expect(prompt).toContain(`<recipe id="coding-agent-request" label="Coding agent request">`);
    expect(prompt).toContain("<improved_prompt>...</improved_prompt>");
    expect(prompt).toContain("## Recipe improvement guidance");
    expect(prompt).toContain("Turn rough coding notes into an actionable prompt.");
    expect(prompt).toContain("## Recipe downstream response guidance");
    expect(prompt).toContain("include verification steps");
    expect(prompt).toContain("### capture.clean — Clean capture");
    expect(prompt).toContain("### prompt.add-verification — Add verification");
    expect(prompt).toContain(`<raw_capture semantics="chronological_notes" priority="normal" source="command-args">`);
    expect(prompt).toContain("fix flaky tests");
    expect(prompt).toContain("<context_sources />");
    expect(state.recipeRender?.manifest.rootAsset?.id).toBe("coding-agent-request");
  });

  test("keeps recipe render diagnostics as escaped data", async () => {
    const recipe = {
      ...templateToRecipe(template),
      primitives: [{ id: "capture.clean", enabled: false }],
    };
    const state = createRecipeWorkbenchState({ capture: { source: "selected-text", text: "rough" }, recipe, template });

    const prompt = await buildRecipeImprovementPrompt(state, "");

    expect(prompt).toContain("<recipe_render_diagnostics>");
    expect(prompt).toContain("disabled-primitive");
    expect(prompt).toContain("Primitive 'capture.clean' is disabled and was omitted");
  });
});
