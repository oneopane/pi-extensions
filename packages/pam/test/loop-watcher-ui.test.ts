import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { PamLoopWatcherModal, type LoopWatcherData } from "../src/ui/loopWatcherView";

const theme = {
  fg: (_color: string, text: string) => text,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  underline: (text: string) => text,
  italic: (text: string) => text,
  strikethrough: (text: string) => text
};

function expectWithinWidth(lines: string[], width: number) {
  for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
}

function data(iterations = 2): LoopWatcherData {
  const rows = Array.from({ length: iterations }, (_, index) => ({
    iteration: index,
    iterationNodeRunId: `iter-${index}`,
    nodeId: `loop:${index}`,
    status: index === iterations - 1 ? "running" : "succeeded",
    itemId: `item-${index}`,
    itemSummary: `work ${index}`,
    done: false,
    checkpointIds: index === 0 ? ["cp-0"] : [],
    observationIds: index === 0 ? ["obs-0"] : [],
    sessions: [{ bindingId: `binding-${index}`, agentId: `agent-${index}`, sessionId: `session-${index}`, selectedAt: `2026-01-01T00:00:0${index}.000Z`, role: "primary" as const, grouping: "explicit" as const, sessionFile: `/tmp/session-${index}.jsonl` }]
  }));
  return {
    model: {
      programRunId: "loop-run",
      programId: "test.loop",
      status: iterations > 2 ? "running" : "succeeded",
      startedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: `2026-01-01T00:00:0${iterations}.000Z`,
      maxIterations: 5,
      currentIteration: iterations - 1,
      iterations: rows,
      checkpoints: [{ checkpointId: "cp-0", programRunId: "loop-run", nodeRunId: "iter-0", createdAt: "2026-01-01T00:00:00.000Z", eventId: "event-cp" }],
      observations: [{ observationId: "obs-0", programRunId: "loop-run", nodeRunId: "iter-0", status: "ok", summary: "observed", refs: [], artifactRefs: [], contextRefs: [], rawOutputRefs: [], childInvocationIds: [], omittedBytes: 0, createdAt: "2026-01-01T00:00:00.000Z", eventId: "event-obs" }],
      sessions: rows.flatMap(row => row.sessions as any),
      unmatchedSessions: []
    },
    transcript: { sessionFile: "/tmp/session.jsonl", truncated: false, warnings: [], lines: [{ kind: "message", role: "assistant", text: "assistant: hello from transcript" }] }
  };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("PAM loop watcher modal", () => {
  test("renders transcript-first within narrow and wide widths", () => {
    const component = new PamLoopWatcherModal(data(), { requestRender() {} }, theme, () => {}, { refreshData: async () => data() });
    expectWithinWidth(component.render(80), 80);
    expectWithinWidth(component.render(32), 32);
    const text = component.render(100).join("\n");
    expect(text).toContain("PAM Loop loop-run");
    expect(text).toContain("Transcript · iteration 1");
    expect(text).toContain("assistant: hello from transcript");
  });

  test("state toggle renders durable loop state", () => {
    const component = new PamLoopWatcherModal(data(), { requestRender() {} }, theme, () => {}, { refreshData: async () => data() });
    component.handleInput("S");
    const text = component.render(100).join("\n");
    expect(text).toContain("Loop State · loop-run");
    expect(text).toContain("checkpoints: cp-0");
    expect(text).toContain("observations: obs-0");
  });

  test("iteration navigation disables follow, and follow refresh selects newest iteration", async () => {
    let next = data(3);
    const component = new PamLoopWatcherModal(data(2), { requestRender() {} }, theme, () => {}, { refreshData: async () => next });
    expect(component.render(100).join("\n")).toContain("Transcript · iteration 1");
    component.handleInput("K");
    expect(component.render(100).join("\n")).toContain("Transcript · iteration 0");
    component.handleInput("F");
    component.handleInput("R");
    await sleep(0);
    expect(component.render(100).join("\n")).toContain("Transcript · iteration 2");
  });

  test("refresh does not overlap and dispose clears live timer", async () => {
    let refreshes = 0;
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    const component = new PamLoopWatcherModal(data(), { requestRender() {} }, theme, () => {}, { refreshData: async () => { refreshes += 1; await slow; return data(3); } });
    component.handleInput("R");
    component.handleInput("R");
    expect(refreshes).toBe(1);
    release();
    await sleep(0);

    let liveRefreshes = 0;
    const live = new PamLoopWatcherModal(data(), { requestRender() {} }, theme, () => {}, { refreshData: async () => { liveRefreshes += 1; return data(3); } });
    (live as any).liveIntervalMs = 10;
    live.handleInput("K");
    live.handleInput("F");
    await sleep(25);
    expect(liveRefreshes).toBeGreaterThanOrEqual(1);
    live.dispose();
    const afterDispose = liveRefreshes;
    await sleep(35);
    expect(liveRefreshes).toBe(afterDispose);
  });

  test("shortcuts return inspect and timeline actions", () => {
    for (const [key, kind] of [["O", "inspect"], ["T", "timeline"]] as const) {
      let action: any;
      const component = new PamLoopWatcherModal(data(), { requestRender() {} }, theme, next => { action = next; }, { refreshData: async () => data() });
      component.handleInput(key);
      expect(action).toEqual({ kind, ref: { type: "programRun", id: "loop-run" } });
    }
  });
});
