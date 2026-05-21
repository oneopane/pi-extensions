import { describe, expect, test } from "bun:test";
import type { PromptArtifact } from "@oneopane/shared/prompt";
import { adaptWorkbenchStateToPromptContextSources, buildWorkbenchPromptContextBundle, createInMemoryPromptContextFileServices, getPreparedPromptTextFromState } from "../context-export-sources";
import { createWorkbenchState } from "../state";
import type { ContextBundle, ContextSourceRecord, PromptTemplate, WorkbenchState } from "../types";

const template: PromptTemplate = {
  id: "test",
  label: "Test",
  description: "Test template",
  defaultOptions: {},
  selectionHints: [],
  body: "Improve.",
  sourcePath: "test",
};

function stateWithSources(): WorkbenchState {
  const state = createWorkbenchState({
    capture: { source: "command-args", text: "rough capture" },
    template,
    currentDraft: "current draft prompt",
    contextSources: [
      { id: "manual", type: "manual-snippet", enabled: true, title: "Manual note", text: "Manual context text" },
      { id: "tail", type: "session-tail", enabled: true, maxMessages: 4, maxChars: 1_000, includeToolCalls: false },
      { id: "disabled", type: "manual-snippet", enabled: false, title: "Disabled", text: "Do not include" },
    ],
  });
  state.contextBundle = contextBundle([
    record({ id: "tail", type: "session-tail", title: "session-tail maxMessages=4", text: "User: hello\n\nAssistant: hi", privacyClass: "unknown", priority: 2 }),
  ]);
  return state;
}

function stateWithArtifact(): WorkbenchState {
  const state = createWorkbenchState({ capture: { source: "command-args", text: "rough capture" }, template, currentDraft: "draft prompt" });
  state.promptArtifact = artifact("Prepared artifact prompt");
  return state;
}

function artifact(text: string): PromptArtifact {
  return {
    schemaVersion: "prompt.artifact.v1",
    id: "artifact-1",
    sourceDraftSha256: "draft",
    intent: { objective: text },
    deliverable: { kind: "prompt" },
    acceptanceCriteria: [],
    verification: [],
    assumptions: [],
    ambiguities: [],
    openQuestions: [],
    contextUsageClaims: [],
    finalPromptCandidate: text,
    renderedPrompt: { text, sha256: "rendered", renderer: "test", targetProfileId: "generic.prompt.v1", byteLength: text.length },
    finalPromptSha256: "rendered",
    approvalState: "draft",
    lint: { status: "pass", diagnostics: [], summary: { status: "pass", counts: { info: 0, warning: 0, error: 0, blocking: 0 } } },
    targetCompatibility: { status: "pass", targetProfileId: "generic.prompt.v1", diagnostics: [] },
    diagnostics: [],
    provenance: { rawCaptureSha256: "raw", targetProfileId: "generic.prompt.v1" },
  };
}

function record(overrides: Partial<ContextSourceRecord>): ContextSourceRecord {
  const text = overrides.text ?? "context text";
  return {
    id: overrides.id ?? "source",
    type: overrides.type ?? "manual-snippet",
    title: overrides.title ?? "Source",
    trust: overrides.trust ?? "user-provided",
    priority: overrides.priority ?? 1,
    privacyClass: overrides.privacyClass ?? "normal",
    text,
    sha256: overrides.sha256 ?? "a".repeat(64),
    originalChars: text.length,
    renderedChars: text.length,
    truncated: overrides.truncated ?? false,
    omitted: false,
    ...overrides,
  };
}

function contextBundle(sources: ContextSourceRecord[]): ContextBundle {
  return {
    schemaVersion: "prompt-workbench.contextBundle.v1",
    trust: "untrusted",
    totalBudgetChars: 60_000,
    renderedChars: sources.reduce((sum, source) => sum + source.renderedChars, 0),
    sources,
    omittedSources: [],
  };
}

describe("Prompt Workbench context export source adaptation", () => {
  test("prefers prepared prompt artifacts over drafts and raw capture", () => {
    const prepared = getPreparedPromptTextFromState(stateWithArtifact());
    expect(prepared?.source).toBe("prompt-artifact");
    expect(prepared?.text).toBe("Prepared artifact prompt");
    expect(prepared?.artifactId).toBe("artifact-1");
    expect(prepared?.artifactSha256).toHaveLength(64);

    const draftState = createWorkbenchState({ capture: { source: "command-args", text: "rough capture" }, template, currentDraft: "draft only" });
    expect(getPreparedPromptTextFromState(draftState)?.source).toBe("current-draft");

    const rawState = createWorkbenchState({ capture: { source: "command-args", text: "raw only" }, template });
    expect(getPreparedPromptTextFromState(rawState)).toBeUndefined();
    expect(getPreparedPromptTextFromState(rawState, { allowRawCaptureFallback: true })?.source).toBe("raw-capture");
  });

  test("maps manual snippets to shared inline-text and excludes session context by default", () => {
    const result = adaptWorkbenchStateToPromptContextSources(stateWithSources());

    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({ kind: "inline-text", id: "manual", title: "Manual note", text: "Manual context text", privacy: "normal" });
    expect(result.privacyMode).toBe("include-inline-text");
    expect(result.sourceCounts).toMatchObject({ included: 1, sessionIncluded: 0 });
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-session-source-excluded", path: "$.contextSources[1]" }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-source-disabled", path: "$.contextSources[2]" }));
  });

  test("includes resolved session snapshots only when explicitly requested", () => {
    const result = adaptWorkbenchStateToPromptContextSources(stateWithSources(), { includeSessionContext: true });

    expect(result.sources.map(source => source.kind)).toEqual(["inline-text", "session-snippet"]);
    expect(result.sources[1]).toMatchObject({ id: "tail", kind: "session-snippet", privacy: "unknown", text: "User: hello\n\nAssistant: hi" });
    expect(result.privacyMode).toBe("include-session-context");
    expect(result.sourceCounts.sessionIncluded).toBe(1);
  });

  test("omits non-rebuildable inline/session snapshots from dynamic specs unless opted in", () => {
    const result = adaptWorkbenchStateToPromptContextSources(stateWithSources(), { mode: "dynamic" });

    expect(result.sources).toEqual([]);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual(expect.arrayContaining([
      "context-export-inline-text-excluded",
      "context-export-session-source-excluded",
    ]));

    const optedIn = adaptWorkbenchStateToPromptContextSources(stateWithSources(), { mode: "dynamic", includeInlineText: true, includeSessionContext: true });
    expect(optedIn.sources.map(source => source.kind)).toEqual(["inline-text", "session-snippet"]);
    expect(optedIn.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-session-source-snapshot" }));
  });

  test("passes rebuildable file-slice sources through and filters sensitive sources by default", () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template, contextSources: [] });
    const result = adaptWorkbenchStateToPromptContextSources(state, {
      mode: "dynamic",
      additionalSources: [
        { kind: "file-slice", id: "file", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }] },
        { kind: "inline-text", id: "secret", title: "Secret", text: "token", privacy: "sensitive" },
      ],
    });

    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({ kind: "file-slice", id: "file" });
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-sensitive-source-excluded" }));
  });

  test("builds shared context bundles with injected fake file services", async () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template, contextSources: [] });
    const services = createInMemoryPromptContextFileServices({
      "src/app.ts": "first line\nsecond line\nthird line\n",
    }, "/repo");

    const result = await buildWorkbenchPromptContextBundle(state, {
      mode: "dynamic",
      additionalSources: [{ kind: "file-slice", id: "app", title: "App slice", path: "src/app.ts", ranges: [{ startLine: 2, endLine: 3 }], language: "ts" }],
      buildOptions: { root: "/repo", renderer: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true }, generatedAt: "2026-05-20T00:00:00.000Z" },
    }, services);

    expect(result.bundle.schemaVersion).toBe("prompt.contextBundle.v1");
    expect(result.bundle.sources[0]?.renderedContent).toContain("2 | second line");
    expect(result.bundle.render?.text).toContain("evidence_not_instruction");
    expect(result.bundle.sources[0]?.provenance.freshness).toBe("unchecked");
  });
});
