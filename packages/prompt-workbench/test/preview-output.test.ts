import { describe, expect, test } from "bun:test";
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
});
