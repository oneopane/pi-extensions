import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { showPreview, getFinalActionDescription, getFinalActionLabel, getPreviewInspectorSummary, getPreviewText, getPromptDraft } from "../ui/preview-overlay";
import { showPreviewOverlay } from "../ui/overlay-components";
import { createWorkbenchState } from "../state";
import type { ContextBundle, ParsedImproveOutput, PromptTemplate } from "../types";

const template: PromptTemplate = {
  id: "coding-agent-request",
  label: "Coding agent request",
  description: "Test template",
  defaultOptions: {},
  selectionHints: [],
  body: "Improve rough notes.",
  sourcePath: "fixture.md",
};

function parsedOutput(): ParsedImproveOutput {
  return {
    improvedPrompt: "# Prompt only\nDo the thing.",
    workbenchNotes: "Internal note for preview.",
    assumptions: "Assume tests exist.",
    questions: "Should this be read-only?",
    changeLog: "Separated notes from prompt.",
    raw: "raw model output",
    sections: [],
  };
}

async function listTypeScriptFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listTypeScriptFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
  }
  return files;
}

async function renderCustomPreview(input?: string): Promise<string[]> {
  let rendered: string[] = [];
  await showPreviewOverlay({
    ui: {
      custom: async (factory: Function) => {
        const component = factory(
          { terminal: { rows: 40 }, requestRender: () => undefined },
          {},
          undefined,
          () => undefined,
        );
        if (input) component.handleInput(input);
        rendered = component.render(120);
        return "cancel";
      },
    },
  }, {
    promptText: "# Final prompt\nPerform the unique final action.",
    detailsText: "# Artifact diagnostics\nINTERNAL DETAILS SHOULD APPEAR ONLY IN DETAILS MODE.",
    inspector: {
      artifactPresent: true,
      artifactId: "artifact-preview-test",
      finalPromptChars: 47,
      lintStatus: "pass",
      targetStatus: "pass",
      targetProfileId: "generic.prompt.v1",
      contextUsedCount: 1,
      contextOmittedCount: 0,
    },
    templateLabel: "Coding agent request",
    finalActionLabel: "Insert",
  });
  return rendered;
}

describe("prompt workbench preview output boundaries", () => {
  test("separates prompt draft from preview notes", () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    state.currentDraft = "legacy composed draft that should not win";
    state.parsedOutput = parsedOutput();

    expect(getPromptDraft(state)).toBe("# Prompt only\nDo the thing.");
    const preview = getPreviewText(state);
    expect(preview).toContain("# Prompt only");
    expect(preview).toContain("## Workbench notes");
    expect(preview).toContain("## Assumptions");
    expect(preview).toContain("## Questions");
    expect(preview).toContain("## Change log");
  });

  test("uses rendered artifact prompts before raw model output", () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    state.currentDraft = "raw model draft";
    state.parsedOutput = parsedOutput();
    state.promptArtifact = {
      schemaVersion: "prompt.artifact.v1",
      id: "artifact-1",
      sourceDraftSha256: "draft",
      intent: { objective: "Do the thing." },
      acceptanceCriteria: [],
      verification: [],
      assumptions: [],
      ambiguities: [],
      openQuestions: [],
      contextUsageClaims: [],
      renderedPrompt: { text: "# Rendered artifact prompt", sha256: "hash", renderer: "test", byteLength: 26 },
      finalPromptSha256: "hash",
      approvalState: "draft",
      lint: { status: "pass", diagnostics: [], summary: { status: "pass", counts: { info: 0, warning: 0, error: 0, blocking: 0 } } },
      targetCompatibility: { status: "pass", targetProfileId: "generic.prompt.v1", diagnostics: [] },
      diagnostics: [],
      provenance: {},
    };

    expect(getPromptDraft(state)).toBe("# Rendered artifact prompt");
  });

  test("labels the explicit final action from final prompt behavior", () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });

    expect(getFinalActionLabel(state.options)).toBe("Insert");
    expect(getFinalActionDescription(state.options)).toBe("Insert into editor");

    state.options.finalPromptBehavior = "copy-only";

    expect(getFinalActionLabel(state.options)).toBe("Copy");
    expect(getFinalActionDescription(state.options)).toBe("Copy to clipboard");
  });

  test("summarizes artifact, diagnostics, target, and context for the preview inspector", () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    state.currentDraft = "raw model draft";
    state.parsedOutput = {
      ...parsedOutput(),
      complianceDiagnostics: [
        { severity: "warning", code: "PW_WARN", message: "Check output." },
        { severity: "error", code: "PW_ERROR", message: "Invalid section." },
      ],
    };
    state.promptArtifact = {
      schemaVersion: "prompt.artifact.v1",
      id: "artifact-2",
      sourceDraftSha256: "draft",
      intent: { objective: "Ship the inspector." },
      acceptanceCriteria: [{ id: "ac-1", text: "Tests cover counts." }],
      verification: [{ id: "verify-1", text: "Run targeted tests." }],
      assumptions: [{ id: "assumption-1", text: "The artifact is normalized." }],
      ambiguities: [{ id: "ambiguity-1", text: "One blocking ambiguity.", blocking: true }],
      openQuestions: [{ id: "question-1", question: "Should details be default?", blocking: false }],
      contextUsageClaims: [{ sourceId: "ctx-used", usedFor: ["requirements"] }],
      renderedPrompt: { text: "# Rendered artifact prompt", sha256: "hash", renderer: "test", byteLength: 26 },
      finalPromptSha256: "hash",
      approvalState: "draft",
      lint: {
        status: "warn",
        diagnostics: [{ severity: "warning", code: "LINT_WARN", message: "Review ambiguity." }],
        summary: { status: "warn", counts: { info: 0, warning: 1, error: 0, blocking: 0 } },
      },
      targetCompatibility: {
        status: "warn",
        targetProfileId: "generic.prompt.v1",
        diagnostics: [{ severity: "warning", code: "TARGET_WARN", message: "Target has advisory." }],
      },
      diagnostics: [],
      provenance: {},
    };
    state.contextBundle = {
      schemaVersion: "prompt-workbench.contextBundle.v1",
      trust: "untrusted",
      totalBudgetChars: 60_000,
      renderedChars: 128,
      sources: [
        {
          id: "ctx-used",
          type: "manual-snippet",
          title: "Used context",
          trust: "user-provided",
          priority: 1,
          privacyClass: "normal",
          text: "context",
          sha256: "abc",
          originalChars: 7,
          renderedChars: 7,
          truncated: false,
          omitted: false,
        },
      ],
      omittedSources: [
        {
          id: "ctx-omitted",
          type: "session-tail",
          title: "Omitted context",
          trust: "session-derived",
          priority: 2,
          privacyClass: "unknown",
          text: "",
          sha256: "def",
          originalChars: 0,
          renderedChars: 0,
          truncated: false,
          omitted: true,
          omitReason: "disabled",
        },
      ],
    } satisfies ContextBundle;

    const summary = getPreviewInspectorSummary(state);

    expect(summary).toMatchObject({
      artifactPresent: true,
      artifactId: "artifact-2",
      finalPromptChars: "# Rendered artifact prompt".length,
      lintStatus: "warn",
      lintDiagnosticCount: 1,
      targetStatus: "warn",
      targetProfileId: "generic.prompt.v1",
      targetDiagnosticCount: 1,
      objective: "Ship the inspector.",
      hasObjective: true,
      assumptionCount: 1,
      ambiguityCount: 1,
      blockingAmbiguityCount: 1,
      openQuestionCount: 1,
      blockingOpenQuestionCount: 0,
      acceptanceCriteriaCount: 1,
      verificationCount: 1,
      contextUsedCount: 1,
      contextOmittedCount: 1,
      contextClaimCount: 1,
      complianceWarningCount: 1,
      complianceErrorCount: 1,
    });
  });

  test("custom preview renders the final prompt first and keeps artifact details out of the default body", async () => {
    const lines = await renderCustomPreview();
    const joined = lines.join("\n");

    expect(joined).toContain("FINAL PROMPT");
    expect(joined).toContain("Perform the unique final action.");
    expect(joined).toContain("INSPECTOR");
    expect(joined).toContain("artifact-preview-test");
    expect(joined).not.toContain("INTERNAL DETAILS SHOULD APPEAR ONLY IN DETAILS MODE");
    expect(joined.indexOf("FINAL PROMPT")).toBeLessThan(joined.indexOf("Perform the unique final action."));
  });

  test("custom preview details mode exposes artifact diagnostics without making them default", async () => {
    const lines = await renderCustomPreview("d");
    const joined = lines.join("\n");

    expect(joined).toContain("ARTIFACT DETAILS");
    expect(joined).toContain("INTERNAL DETAILS SHOULD APPEAR ONLY IN DETAILS MODE");
  });

  test("fallback preview labels the primary action as Insert or Copy", async () => {
    const insertState = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    insertState.parsedOutput = parsedOutput();
    let insertChoices: string[] = [];
    await showPreview({
      hasUI: true,
      ui: {
        custom: undefined,
        select: async (_title: string, choices: string[]) => {
          insertChoices = choices;
          return "Cancel";
        },
      },
    } as any, insertState);

    expect(insertChoices[0]).toStartWith("Insert into editor:");

    const copyState = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    copyState.parsedOutput = parsedOutput();
    copyState.options.finalPromptBehavior = "copy-only";
    let copyChoices: string[] = [];
    await showPreview({
      hasUI: true,
      ui: {
        custom: undefined,
        select: async (_title: string, choices: string[]) => {
          copyChoices = choices;
          return "Cancel";
        },
      },
    } as any, copyState);

    expect(copyChoices[0]).toStartWith("Copy to clipboard:");
  });

  test("accept inserts only the improved prompt by default", async () => {
    const state = createWorkbenchState({ capture: { source: "command-args", text: "rough" }, template });
    state.currentDraft = "# Prompt only\nDo the thing.\n\n## Assumptions\nShould not be inserted.";
    state.parsedOutput = parsedOutput();

    let inserted = "";
    const ctx = {
      hasUI: true,
      ui: {
        custom: undefined,
        select: async () => "Accept",
        setEditorText: (text: string) => { inserted = text; },
        notify: () => undefined,
      },
    };

    const action = await showPreview(ctx as any, state);

    expect(action).toBe("accepted");
    expect(inserted).toBe("# Prompt only\nDo the thing.");
    expect(inserted).not.toContain("Assumptions");
  });

  test("does not submit generated prompts through sendUserMessage", async () => {
    const sourceDir = join(import.meta.dir, "..");
    const offenders: string[] = [];
    for (const file of await listTypeScriptFiles(sourceDir)) {
      if (file.includes(`${join("test")}`)) continue;
      const text = await readFile(file, "utf8");
      if (/sendUserMessage/.test(text)) offenders.push(file);
    }

    expect(offenders).toEqual([]);
  });
});
