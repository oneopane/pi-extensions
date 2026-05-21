import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createWorkbenchState } from "../state";
import type { PromptTemplate, WorkbenchState } from "../types";
import { showWorkbenchOverlay, type WorkbenchOverlayAction } from "../ui/overlay-components";

const template: PromptTemplate = {
  id: "coding-agent-request",
  label: "Coding agent request",
  description: "Test template",
  defaultOptions: {},
  selectionHints: [],
  body: "Improve rough notes.",
  sourcePath: "fixture.md",
};

function state(): WorkbenchState {
  return createWorkbenchState({ capture: { source: "command-args", text: "rough implementation notes" }, template });
}

async function renderWorkbench(inputs: string[] = [], width = 120): Promise<{ lines: string[]; result: WorkbenchOverlayAction | undefined; state: WorkbenchState }> {
  let lines: string[] = [];
  let doneResult: WorkbenchOverlayAction | undefined;
  const workbenchState = state();
  await showWorkbenchOverlay({
    ui: {
      custom: async (factory: Function) => {
        const component = factory(
          { terminal: { rows: 42 }, requestRender: () => undefined },
          {},
          undefined,
          (result: WorkbenchOverlayAction) => { doneResult = result; },
        );
        for (const input of inputs) component.handleInput(input);
        lines = component.render(width);
        return doneResult ?? "cancel";
      },
    },
  }, workbenchState, new Map());
  return { lines, result: doneResult, state: workbenchState };
}

describe("prompt workbench multi-panel overlay model", () => {
  test("renders prepare row models with source active by default", async () => {
    const { lines } = await renderWorkbench();
    const text = lines.join("\n");

    expect(text).toContain("▶ Source  active");
    expect(text).toContain("Output settings");
    expect(text).toContain("› Edit source");
  });

  test("Tab and arrows move active panel and selected row", async () => {
    const { lines } = await renderWorkbench(["\t", "\x1b[B"]);
    const text = lines.join("\n");

    expect(text).toContain("▶ Output settings  active");
    expect(text).toContain("› Verbosity");
  });

  test("wide and medium layouts keep all prepare panels visible", async () => {
    for (const width of [120, 96]) {
      const { lines } = await renderWorkbench([], width);
      const text = lines.join("\n");

      expect(text).toContain("Source");
      expect(text).toContain("Output settings");
      expect(text).toContain("Context");
      expect(text).toContain("Revision notes");
    }
  });

  test("single-column layout focuses the active panel and keeps panel tabs", async () => {
    const { lines } = await renderWorkbench([], 76);
    const text = lines.join("\n");

    expect(text).toContain("Single-column focus");
    expect(text).toContain("[Source]");
    expect(text).toContain("Panels:");
    expect(text).toContain("› Edit source");
  });

  test("prepare overlay rendered lines stay within requested widths", async () => {
    for (const width of [76, 96, 120]) {
      const { lines } = await renderWorkbench([], width);
      expect(Math.max(...lines.map((line) => visibleWidth(line)))).toBeLessThanOrEqual(width);
    }
  });

  test("enum settings open a direct picker with explicit choices", async () => {
    const { lines } = await renderWorkbench(["\t", "\r"]);
    const text = lines.join("\n");

    expect(text).toContain("Choose Output structure");
    expect(text).toContain("Current value: structured-sections");
    expect(text).toContain("▶ ✓ structured-sections");
    expect(text).toContain("  checklist");
    expect(text).not.toContain("Enter cycles");
  });

  test("enum picker applies the chosen value", async () => {
    const { lines, state: finalState } = await renderWorkbench(["\t", "\r", "\x1b[B", "\x1b[B", "\r"]);
    const text = lines.join("\n");

    expect(finalState.options.outputStructure).toBe("checklist");
    expect(text).toContain("Output structure checklist");
    expect(text).not.toContain("Choose Output structure");
  });

  test("enum picker cancel leaves the setting unchanged", async () => {
    const { lines, state: finalState } = await renderWorkbench(["\t", "\r", "\x1b[B", "\x1b"]);
    const text = lines.join("\n");

    expect(finalState.options.outputStructure).toBe("structured-sections");
    expect(text).toContain("▶ Output settings  active");
    expect(text).not.toContain("Choose Output structure");
  });

  test("boolean settings still toggle directly", async () => {
    const inputs = ["\t", ...Array.from({ length: 8 }, () => "\x1b[B"), "\r"];
    const { state: finalState } = await renderWorkbench(inputs);

    expect(finalState.options.preserveUserVoice).toBe(true);
  });

  test("context panel surfaces presets before advanced controls", async () => {
    const { lines } = await renderWorkbench(["\t", "\t"], 160);
    const text = lines.join("\n");

    expect(text).toContain("▶ Context  active");
    expect(text).toContain("Context mode Raw notes + recent conversation");
    expect(text).toContain("✓ Raw notes + recent conversation");
    expect(text.indexOf("Raw notes only")).toBeLessThan(text.indexOf("Advanced summary"));
  });

  test("context preset row applies raw-only without removing sources", async () => {
    const { state: finalState } = await renderWorkbench(["\t", "\t", "\x1b[B", "\r"], 120);

    expect(finalState.options.contextPolicy).toBe("raw-only");
    expect(finalState.contextSources.some((source) => source.type === "session-tail")).toBe(true);
  });

  test("power-user generate shortcut still returns generate", async () => {
    const { result } = await renderWorkbench(["g"]);

    expect(result).toBe("generate");
  });
});
