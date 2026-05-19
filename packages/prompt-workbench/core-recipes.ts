import type { PromptRecipe } from "@oneopane/shared/prompt";

export const GENERIC_PROMPT_IMPROVEMENT_RECIPE: PromptRecipe = {
  schemaVersion: "prompt.recipe.v1",
  assetType: "recipe",
  id: "generic-prompt-improvement",
  label: "Generic prompt improvement",
  description: "Improve rough chronological notes into a clear prompt without executing the downstream task.",
  defaults: {
    outputStructure: "structured-sections",
    verbosity: "balanced",
    assumptionsPolicy: "only-if-needed",
    questionsPolicy: "include-in-output",
    acceptanceCriteria: "add-if-useful",
  },
  deliverable: {
    kind: "prompt",
    format: "markdown",
    description: "A clear downstream prompt that the user may review, copy, or insert later.",
    outputExpectations: ["Directly usable prompt text", "No Workbench-only notes inside the final prompt"],
  },
  target: {
    defaultProfile: "pi.prompt.v1",
    compatibleProfiles: ["generic.prompt.v1", "pi.prompt.v1", "coding-agent.generic.v1"],
  },
  improvementGuidance: `# Objective

Transform the raw capture into a clear, directly usable prompt for Pi.

# Rules

- Do not answer or execute the request.
- Preserve reliable constraints, file paths, commands, identifiers, quoted text, and must-not-do instructions.
- Resolve chronological corrections using latest-note-wins semantics.
- Remove filler, repetition, and process chatter unless it affects intent.
- Structure the improved prompt according to the selected options.
- Include assumptions, questions, acceptance criteria, or verification guidance according to the selected options.
- Keep the improved prompt focused on what the user wants the eventual model to do.`,
};
