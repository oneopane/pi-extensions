import { describe, expect, test } from "bun:test";
import { extractPromptArtifactDraft, normalizePromptArtifactDraft } from "../artifact-flow";

describe("prompt workbench artifact flow", () => {
  test("prefers structured artifact drafts and normalizes to rendered artifact prompts", () => {
    const extraction = extractPromptArtifactDraft({
      structuredOutput: {
        improvedPrompt: "# Prompt\nDo the thing.",
        artifactDraft: {
          objective: "Implement the thing safely.",
          deliverable: { kind: "coding-agent-prompt", format: "markdown" },
          acceptanceCriteria: ["Tests pass"],
          verification: [{ text: "Run targeted tests" }],
          finalPromptCandidate: "# Prompt\nDo the thing.",
          provenance: { modelClaim: true },
        },
      },
      rawText: "",
    });

    expect(extraction.outputChannel).toBe("structuredOutputChannel");
    expect(extraction.draft?.provenance).toBeUndefined();
    expect(extraction.diagnostics.some(diagnostic => diagnostic.code === "model-provided-trusted-field-ignored")).toBe(true);

    const artifact = normalizePromptArtifactDraft({
      draft: extraction.draft!,
      rawCapture: "please implement the thing",
      extraction,
      options: { acceptanceCriteria: "required" } as any,
    });

    expect(artifact.schemaVersion).toBe("prompt.artifact.v1");
    expect(artifact.acceptanceCriteria[0]?.id).toBe("ac-1");
    expect(artifact.verification[0]?.id).toBe("verify-1");
    expect(artifact.renderedPrompt.text).toBe("# Prompt\nDo the thing.");
    expect(artifact.finalPromptSha256).toBe(artifact.renderedPrompt.sha256);
  });

  test("accepts sanitized structured drafts with malformed optional context usage claims", () => {
    const extraction = extractPromptArtifactDraft({
      structuredOutput: {
        improvedPrompt: "# Prompt\nSummarize the repo.",
        artifactDraft: {
          objective: "Create a repository summary prompt.",
          deliverable: { kind: "prompt" },
          acceptanceCriteria: ["Includes architecture and risks."],
          contextUsageClaims: ["Used raw capture as the sole source of task intent."] as any,
          finalPromptCandidate: "# Prompt\nSummarize the repo.",
        },
      },
      rawText: "raw fallback should not be used",
    });

    expect(extraction.outputChannel).toBe("structuredOutputChannel");
    expect(extraction.draft?.objective).toBe("Create a repository summary prompt.");
    expect(extraction.draft?.acceptanceCriteria).toEqual(["Includes architecture and risks."]);
    expect(extraction.draft?.contextUsageClaims).toBeUndefined();
    expect(extraction.diagnostics.some(diagnostic => diagnostic.code === "artifact-item-dropped" && diagnostic.path === "$.contextUsageClaims[0]")).toBe(true);
    expect(extraction.diagnostics.some(diagnostic => diagnostic.code === "structured-artifact-draft-invalid")).toBe(false);
  });

  test("parses prompt_artifact_json fallback before improved_prompt fallback", () => {
    const extraction = extractPromptArtifactDraft({
      rawText: `<prompt_artifact_json>{"objective":"Review safely","finalPromptCandidate":"# Review\\nRead only.","deliverable":{"kind":"review"}}</prompt_artifact_json><improved_prompt>legacy</improved_prompt>`,
    });

    expect(extraction.outputChannel).toBe("artifactJsonText");
    expect(extraction.draft?.objective).toBe("Review safely");
  });

  test("synthesizes a minimal draft from strict improved_prompt fallback", () => {
    const extraction = extractPromptArtifactDraft({ rawText: "<improved_prompt># Prompt\nDo it.</improved_prompt>" });

    expect(extraction.outputChannel).toBe("xmlImprovedPrompt");
    expect(extraction.draft?.finalPromptCandidate).toBe("# Prompt\nDo it.");
  });

  test("synthesizes structured artifact drafts defensively from structured improvedPrompt", () => {
    const extraction = extractPromptArtifactDraft({ structuredOutput: { improvedPrompt: "# Prompt\nDo it." }, rawText: "" });

    expect(extraction.outputChannel).toBe("structuredOutputChannel");
    expect(extraction.draft?.finalPromptCandidate).toBe("# Prompt\nDo it.");
    expect(extraction.diagnostics.some(diagnostic => diagnostic.code === "artifact-draft-synthesized")).toBe(true);
  });

  test("blocks raw fallback in normal generation", () => {
    const extraction = extractPromptArtifactDraft({ rawText: "raw answer only" });

    expect(extraction.draft).toBeUndefined();
    expect(extraction.outputChannel).toBe("legacyRawManual");
    expect(extraction.diagnostics.some(diagnostic => diagnostic.code === "raw-fallback-blocked")).toBe(true);
  });
});
