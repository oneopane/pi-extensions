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

  test("preserves observed Codex artifact fields while dropping malformed context usage claims", () => {
    const improvedPrompt = "You are helping summarize a software repository for a technical audience.";
    const result = extractPromptWorkbenchStructuredOutput({
      content: [
        {
          type: "toolCall",
          name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME,
          arguments: {
            artifactDraft: {
              schemaVersion: "prompt.artifactDraft.v1",
              intent: { type: "repository_summary_prompt", target: "Pi" },
              objective: "Create a clear prompt that asks Pi to summarize a software repository, covering architecture, key files, risks, and suggested next steps.",
              deliverable: { kind: "prompt", format: "markdown", description: "A direct prompt for repository summarization." },
              acceptanceCriteria: [
                { text: "The summary includes architecture, key files, risks, and suggested next steps." },
                "The prompt tells the downstream model not to invent missing repository details.",
              ],
              verification: ["Check that each requested summary section is present."],
              assumptions: ["The user will provide repository context separately."],
              ambiguities: [{ text: "No target audience was specified.", blocking: false }],
              openQuestions: [{ question: "Who is the intended audience for the repository summary?", blocking: false }],
              contextUsageClaims: [
                "Used raw capture as the sole source of task intent.",
                "No external context was used.",
              ],
              finalPromptCandidate: improvedPrompt,
            },
            improvedPrompt,
          },
        },
      ],
    });

    expect(result.output?.improvedPrompt).toBe(improvedPrompt);
    expect(result.output?.artifactDraft?.objective).toContain("summarize a software repository");
    expect(result.output?.artifactDraft?.deliverable).toMatchObject({ kind: "prompt" });
    expect(result.output?.artifactDraft?.acceptanceCriteria).toHaveLength(2);
    expect(result.output?.artifactDraft?.verification).toHaveLength(1);
    expect(result.output?.artifactDraft?.assumptions).toHaveLength(1);
    expect(result.output?.artifactDraft?.ambiguities).toHaveLength(1);
    expect(result.output?.artifactDraft?.openQuestions).toHaveLength(1);
    expect(result.output?.artifactDraft?.contextUsageClaims).toBeUndefined();
    expect(result.output?.artifactDraft?.finalPromptCandidate).toBe(improvedPrompt);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "artifact-draft-synthesized")).toBe(false);
  });

  test("synthesizes improvedPrompt from artifactDraft when top-level improvedPrompt is omitted", () => {
    const { extractPromptWorkbenchStructuredOutput } = require("../model") as typeof import("../model");
    const result = extractPromptWorkbenchStructuredOutput({
      content: [{
        type: "toolCall",
        name: "prompt_workbench_output",
        arguments: { artifactDraft: { schemaVersion: "prompt.artifactDraft.v1", finalPromptCandidate: "Final from draft" } },
      }],
    });

    expect(result.output?.improvedPrompt).toBe("Final from draft");
    expect(result.output?.artifactDraft?.finalPromptCandidate).toBe("Final from draft");
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "improved-prompt-synthesized")).toBe(true);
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

  test("drops malformed optional artifact fields without minimal synthesis", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [{ type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "ok", artifactDraft: { acceptanceCriteria: "bad" } } }],
    });

    expect(result.output?.improvedPrompt).toBe("ok");
    expect(result.output?.artifactDraft).toEqual({});
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "artifact-field-dropped" && diagnostic.path === "$.acceptanceCriteria")).toBe(true);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "artifact-draft-synthesized")).toBe(false);
  });

  test("synthesizes a minimal draft when artifactDraft root is unusable but improvedPrompt is valid", () => {
    const result = extractPromptWorkbenchStructuredOutput({
      content: [{ type: "toolCall", name: PROMPT_WORKBENCH_OUTPUT_TOOL_NAME, arguments: { improvedPrompt: "ok", artifactDraft: "bad" } }],
    });

    expect(result.output?.improvedPrompt).toBe("ok");
    expect(result.output?.artifactDraft?.finalPromptCandidate).toBe("ok");
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-artifact-draft")).toBe(true);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "artifact-draft-synthesized")).toBe(true);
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
