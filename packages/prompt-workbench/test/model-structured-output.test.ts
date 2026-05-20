import { describe, expect, test } from "bun:test";
import { extractPromptWorkbenchStructuredOutput, PROMPT_WORKBENCH_OUTPUT_TOOL_NAME } from "../model";

describe("prompt workbench structured-output tool extraction", () => {
  test("extracts validated structured output from a tool call", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [
        {
          type: "toolCall",
          name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
          arguments: {
            artifactDraft: {
              objective: "Do the thing.",
              deliverable: { kind: "prompt" },
              finalPromptCandidate: "# Prompt\nDo the thing.",
            },
            improvedPrompt: "  # Prompt\nDo the thing.  ",
            workbenchNotes: "Internal note.",
            assumptions: "Assume tests exist.",
            questions: "Should this be read-only?",
            changeLog: "Converted rough notes.",
          },
        },
      ],
    });

    expect(result.output?.improvedPrompt).toBe("# Prompt\nDo the thing.");
    expect(result.output?.artifactDraft?.objective).toBe("Do the thing.");
    expect(result.output?.workbenchNotes).toBe("Internal note.");
    expect(result.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toHaveLength(0);
  });

  test("reports missing or invalid structured tool calls", () => {
    const missing = extractPromptWorkbenchStructuredOutput({ content: [{ type: "text", text: "<improved_prompt>x</improved_prompt>" }] });
    expect(missing.output).toBeUndefined();
    expect(missing.diagnostics.some(diagnostic => diagnostic.code === "missing-structured-tool-call")).toBe(true);

    const invalid = extractPromptWorkbenchStructuredOutput({
      content: [{ type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "" } }],
    });
    expect(invalid.output).toBeUndefined();
    expect(invalid.diagnostics.some(diagnostic => diagnostic.code === "empty-structured-field")).toBe(true);
  });

  test("rejects malformed artifact draft while preserving useful diagnostics", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [{ type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "ok", artifactDraft: { acceptanceCriteria: "bad" } } }],
    });

    expect(result.output).toBeUndefined();
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-artifact-draft-field")).toBe(true);
  });

  test("uses the last duplicate structured tool call and records a warning", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [
        { type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "first" } },
        { type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improved_prompt: "second" } },
      ],
    });

    expect(result.output?.improvedPrompt).toBe("second");
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "duplicate-structured-tool-call")).toBe(true);
  });

  test("synthesizes a minimal artifact draft when structured output only includes improvedPrompt", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [{ type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "# Prompt\nDo it." } }],
    });

    expect(result.output?.improvedPrompt).toBe("# Prompt\nDo it.");
    expect(result.output?.artifactDraft?.schemaVersion).toBe("prompt.artifactDraft.v1");
    expect(result.output?.artifactDraft?.finalPromptCandidate).toBe("# Prompt\nDo it.");
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "artifact-draft-synthesized")).toBe(true);
  });
});
