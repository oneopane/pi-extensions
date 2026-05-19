import { describe, expect, test } from "bun:test";
import { checkPromptTargetCompatibility, listPromptTargetProfiles, validatePromptTargetProfile } from "../src/prompt";

describe("prompt target profiles", () => {
  test("ships inert built-in target profiles including PAM placeholder", () => {
    const profiles = listPromptTargetProfiles();
    expect(profiles.map(profile => profile.id)).toContain("generic.prompt.v1");
    expect(profiles.map(profile => profile.id)).toContain("pi.prompt.v1");
    expect(profiles.map(profile => profile.id)).toContain("coding-agent.generic.v1");
    expect(profiles.map(profile => profile.id)).toContain("chatgpt.prompt.v1");
    expect(profiles.map(profile => profile.id)).toContain("pam.placeholder.v1");
    expect(profiles.every(profile => profile.inert)).toBe(true);
    expect(profiles.every(profile => (profile.renderHints?.sectionOrder?.length ?? 0) > 0)).toBe(true);
    expect(profiles.every(profile => validatePromptTargetProfile(profile).ok)).toBe(true);
    expect(profiles.find(profile => profile.id === "pam.placeholder.v1")?.description).toContain("not an adapter");
  });

  test("rejects target profiles with execution surfaces", () => {
    const result = validatePromptTargetProfile({
      schemaVersion: "prompt.targetProfile.v1",
      id: "bad.v1",
      label: "Bad",
      description: "Has an adapter",
      kind: "generic",
      preferredStructure: "markdown",
      supportsMarkdown: true,
      supportsXml: false,
      inert: true,
      executionAdapter: "run-this",
    });
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(diagnostic => diagnostic.code === "target-profile-execution-surface")).toBe(true);
  });

  test("checks required sections and byte budgets", () => {
    const report = checkPromptTargetCompatibility({
      profileId: "coding-agent.generic.v1",
      artifact: {
        intent: { objective: "Implement safely." },
        acceptanceCriteria: [],
        verification: [],
        renderedPrompt: { text: "x".repeat(20), sha256: "hash", renderer: "test", byteLength: 20 },
        provenance: {},
      },
      recipeMaxPromptBytes: 10,
    });
    expect(report.status).toBe("fail");
    expect(report.diagnostics.map(diagnostic => diagnostic.code)).toContain("target-byte-budget-exceeded");
    expect(report.diagnostics.map(diagnostic => diagnostic.code)).toContain("target-required-section-missing");
  });
});
