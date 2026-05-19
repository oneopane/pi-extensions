import { describe, expect, test } from "bun:test";
import { lintPromptArtifact, renderPromptArtifact, validatePromptArtifactDraft, type PromptArtifactDraft } from "../src/prompt";

describe("shared prompt artifact types and helpers", () => {
  test("validates partial drafts and strips model-provided trusted fields", () => {
    const draft: PromptArtifactDraft = {
      schemaVersion: "prompt.artifactDraft.v1",
      objective: "Prepare a coding task prompt.",
      finalPromptCandidate: "# Do it\nImplement safely.",
      id: "model-claimed-id",
      provenance: { unsafe: true },
    };

    const result = validatePromptArtifactDraft(draft);

    expect(result.ok).toBe(true);
    expect(result.sanitizedDraft?.objective).toBe("Prepare a coding task prompt.");
    expect(result.sanitizedDraft?.id).toBeUndefined();
    expect(result.sanitizedDraft?.provenance).toBeUndefined();
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "model-provided-trusted-field-ignored")).toBe(true);
  });

  test("blocks malformed draft shapes", () => {
    const result = validatePromptArtifactDraft({ objective: ["bad"], acceptanceCriteria: "not-array" });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "invalid-artifact-draft-field")).toBe(true);
  });

  test("renders deterministic prompt views from artifact fields", () => {
    const rendered = renderPromptArtifact({
      intent: { objective: "Review the API design.", background: "The API is in beta.", constraints: ["Do not implement changes."] },
      deliverable: { kind: "review", format: "markdown", outputExpectations: ["Findings with evidence"] },
      acceptanceCriteria: [{ id: "ac-1", text: "Major risks are identified." }],
      verification: [{ id: "verify-1", text: "Cite relevant files." }],
    });

    expect(rendered.text).toContain("# Objective");
    expect(rendered.text).toContain("## Deliverable");
    expect(rendered.sha256).toHaveLength(64);
    expect(renderPromptArtifact({
      intent: { objective: "Review the API design.", background: "The API is in beta.", constraints: ["Do not implement changes."] },
      deliverable: { kind: "review", format: "markdown", outputExpectations: ["Findings with evidence"] },
      acceptanceCriteria: [{ id: "ac-1", text: "Major risks are identified." }],
      verification: [{ id: "verify-1", text: "Cite relevant files." }],
    }).sha256).toBe(rendered.sha256);
  });

  test("lints pass, warn, and fail states", () => {
    const pass = lintPromptArtifact({
      intent: { objective: "Do a focused review." },
      deliverable: { kind: "review" },
      acceptanceCriteria: [],
      verification: [],
      ambiguities: [],
      openQuestions: [],
      contextUsageClaims: [],
      renderedPrompt: { text: "Do a focused review.", sha256: "x", renderer: "test", byteLength: 20 },
      provenance: { rawCaptureSha256: "raw", generationManifestSha256: "gen" },
    });
    expect(pass.status).toBe("pass");

    const warn = lintPromptArtifact({
      intent: { objective: "Do a focused review." },
      acceptanceCriteria: [],
      verification: [],
      ambiguities: [],
      openQuestions: [],
      contextUsageClaims: [],
      renderedPrompt: { text: "Do a focused review.", sha256: "x", renderer: "test", byteLength: 20 },
      provenance: { rawCaptureSha256: "raw", generationManifestSha256: "gen" },
    });
    expect(warn.status).toBe("warn");

    const fail = lintPromptArtifact({
      intent: { objective: "" },
      acceptanceCriteria: [],
      verification: [],
      ambiguities: [{ id: "amb-1", text: "Need scope", blocking: true }],
      openQuestions: [],
      contextUsageClaims: [],
      renderedPrompt: { text: "", sha256: "x", renderer: "test", byteLength: 0 },
      provenance: {},
    });
    expect(fail.status).toBe("fail");
  });
});
