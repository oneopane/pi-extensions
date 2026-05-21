import { describe, expect, test } from "bun:test";
import { lintPromptArtifact, renderPromptArtifact, sanitizePromptArtifactDraft, validatePromptArtifactDraft, type PromptArtifactDraft } from "../src/prompt";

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

  test("permissively sanitizes malformed optional artifact fields while preserving valid siblings", () => {
    const strict = validatePromptArtifactDraft({
      objective: "Prepare a repository summary prompt.",
      deliverable: { kind: "prompt" },
      acceptanceCriteria: [{ text: "Include architecture." }],
      contextUsageClaims: ["Used raw capture as the sole source of task intent."],
      finalPromptCandidate: "Summarize the repository.",
    });
    expect(strict.ok).toBe(false);
    expect(strict.diagnostics.some(diagnostic => diagnostic.code === "invalid-context-usage-claim")).toBe(true);

    const sanitized = sanitizePromptArtifactDraft({
      objective: "Prepare a repository summary prompt.",
      deliverable: { kind: "prompt" },
      acceptanceCriteria: [{ text: "Include architecture." }, 42, "List key files."],
      verification: "not-array",
      assumptions: ["Repository context will be provided.", { nope: true }],
      ambiguities: [{ text: "Audience is unspecified.", blocking: false }],
      openQuestions: [{ question: "Who is the audience?", blocking: false }, { nope: true }],
      contextUsageClaims: [
        "Used raw capture as the sole source of task intent.",
        { sourceId: "raw-capture", usedFor: ["task intent"], note: "valid" },
      ],
      finalPromptCandidate: "Summarize the repository.",
    });

    expect(sanitized.ok).toBe(true);
    expect(sanitized.sanitizedDraft?.objective).toBe("Prepare a repository summary prompt.");
    expect(sanitized.sanitizedDraft?.deliverable).toMatchObject({ kind: "prompt" });
    expect(sanitized.sanitizedDraft?.acceptanceCriteria).toEqual([{ text: "Include architecture." }, "List key files."]);
    expect(sanitized.sanitizedDraft?.verification).toBeUndefined();
    expect(sanitized.sanitizedDraft?.assumptions).toEqual(["Repository context will be provided."]);
    expect(sanitized.sanitizedDraft?.ambiguities).toEqual([{ text: "Audience is unspecified.", blocking: false }]);
    expect(sanitized.sanitizedDraft?.openQuestions).toEqual([{ question: "Who is the audience?", blocking: false }]);
    expect(sanitized.sanitizedDraft?.contextUsageClaims).toEqual([{ sourceId: "raw-capture", usedFor: ["task intent"], note: "valid" }]);
    expect(sanitized.sanitizedDraft?.finalPromptCandidate).toBe("Summarize the repository.");
    expect(sanitized.diagnostics.some(diagnostic => diagnostic.code === "artifact-item-dropped" && diagnostic.path === "$.contextUsageClaims[0]")).toBe(true);
    expect(sanitized.diagnostics.some(diagnostic => diagnostic.code === "artifact-field-dropped" && diagnostic.path === "$.verification")).toBe(true);
  });

  test("keeps root non-object drafts invalid even in sanitizer mode", () => {
    const result = sanitizePromptArtifactDraft("not an object");

    expect(result.ok).toBe(false);
    expect(result.sanitizedDraft).toBeUndefined();
    expect(result.diagnostics[0]).toMatchObject({ severity: "error", code: "invalid-artifact-draft", path: "$" });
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
