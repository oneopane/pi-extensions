import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { formatLoopPickerText, PamLoopPickerModal } from "../src/ui/loopPickerView";
import type { LoopRunSummary } from "../src/ui/loopWatchModel";

const theme = {
  fg: (_color: string, text: string) => text,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  underline: (text: string) => text,
  italic: (text: string) => text,
  strikethrough: (text: string) => text
};

function loops(): LoopRunSummary[] {
  return [
    { programRunId: "loop-running", ref: "programRun:loop-running", status: "running", iterationCount: 3, currentIteration: 2, maxIterations: 5, summary: "repair tests", updatedAt: "2026-01-01T00:00:03.000Z" },
    { programRunId: "loop-done", ref: "programRun:loop-done", status: "succeeded", iterationCount: 1, currentIteration: 0, maxIterations: 1, summary: "docs", updatedAt: "2026-01-01T00:00:01.000Z" }
  ];
}

function expectWithinWidth(lines: string[], width: number) {
  for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("PAM loop picker modal", () => {
  test("renders active/recent loops within width", () => {
    const component = new PamLoopPickerModal(loops(), { requestRender() {} }, theme, () => {}, async () => loops());
    expectWithinWidth(component.render(80), 80);
    expectWithinWidth(component.render(28), 28);
    const text = component.render(100).join("\n");
    expect(text).toContain("Active PAM Loops");
    expect(text).toContain("programRun:loop-running");
    expect(text).toContain("running · 3/5 · repair tests");
  });

  test("returns watch, inspect, and timeline actions", () => {
    for (const [key, kind] of [["\r", "watch"], ["I", "inspect"], ["T", "timeline"]] as const) {
      let action: any;
      const component = new PamLoopPickerModal(loops(), { requestRender() {} }, theme, next => { action = next; }, async () => loops());
      component.handleInput(key);
      expect(action).toEqual({ kind, ref: { type: "programRun", id: "loop-running" } });
    }
  });

  test("moves selection and refreshes without overlap", async () => {
    let action: any;
    let refreshes = 0;
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    const component = new PamLoopPickerModal(loops(), { requestRender() {} }, theme, next => { action = next; }, async () => { refreshes += 1; await slow; return loops().slice().reverse(); });
    component.handleInput("\u001b[B");
    component.handleInput("\r");
    expect(action.ref.id).toBe("loop-done");

    component.handleInput("R");
    component.handleInput("R");
    expect(refreshes).toBe(1);
    release();
    await sleep(0);
  });

  test("headless text fallback is useful for empty and populated lists", () => {
    expect(formatLoopPickerText([])).toContain("No active or recent PAM loops");
    const text = formatLoopPickerText(loops());
    expect(text).toContain("Active/recent PAM loops");
    expect(text).toContain("/pam loop watch programRun:<id>");
  });
});
