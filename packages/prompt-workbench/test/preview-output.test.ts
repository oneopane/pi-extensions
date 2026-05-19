import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { showPreview, getPreviewText, getPromptDraft } from "../ui/preview-overlay";
import { createWorkbenchState } from "../state";
import type { ParsedImproveOutput, PromptTemplate } from "../types";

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
