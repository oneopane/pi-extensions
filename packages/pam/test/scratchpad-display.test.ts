import { describe, expect, test } from "bun:test";
import { createScratchpadSnapshot, renderScratchpadLines, renderScratchpadText } from "../src/scratchpad/display";

describe("scratchpad display", () => {
  test("renders preview shape, agents, source, and diagnostics compactly", () => {
    const snapshot = createScratchpadSnapshot({
      action: "preview",
      ok: true,
      sourceHash: "abcdef1234567890",
      agents: ["scout", "reviewer"],
      inlineAgents: ["scout"],
      flowShape: ["phase", "parallel", "agent"],
      warnings: [{ severity: "warning", message: "dynamic agent" }],
      validation: { diagnostics: [] }
    });

    const lines = renderScratchpadLines(snapshot);
    expect(lines[0]).toContain("Scratchpad: preview ok");
    expect(lines[0]).toContain("source abcdef123456");
    expect(lines.join("\n")).toContain("shape: phase → parallel → agent");
    expect(lines.join("\n")).toContain("agents: scout, reviewer");
    expect(lines.join("\n")).toContain("warnings=1");
  });

  test("renders workflow-like phases, child calls, refs, and bounded logs", () => {
    const snapshot = createScratchpadSnapshot({
      action: "run",
      status: "succeeded",
      sourceHash: "abcdef1234567890",
      programRunId: "flow-1",
      phases: [{ title: "Research" }, { title: "Synthesize" }],
      childInvocationRefs: [
        { agentId: "scout", label: "repo scout", status: "succeeded", phase: "Research", runId: "run-1", invocationId: "inv-1" },
        { agentId: "planner", status: "failed", phase: "Synthesize", runId: "run-2" }
      ],
      inlineAgentRefs: [{ localId: "scout", agentId: "pam-scratchpad-inline-abc-scout", policy: "read-only" }],
      logs: ["first", "second", "third"],
      evidenceRefs: ["file:a"],
      observationRefs: ["observation:1", "observation:2"],
      finalOutputRefs: [{ kind: "finalOutput", id: "out" }]
    });

    const lines = renderScratchpadLines(snapshot, { maxLogs: 1 });
    const text = lines.join("\n");
    expect(lines[0]).toContain("1/2 children done");
    expect(text).toContain("✓ Research 1/1");
    expect(text).toContain("! Synthesize 0/1");
    expect(text).toContain("#1 ✓ repo scout (scout) · run run-1");
    expect(text).toContain("#2 ✗ planner · run run-2");
    expect(text).toContain("Inline agents:");
    expect(text).toContain("refs: evidence=1 · observations=2 · finalOutputs=1");
    expect(text).not.toContain("log: second");
    expect(text).toContain("log: third");
  });

  test("renders compact child worktree dirty/path suffix", () => {
    const snapshot = createScratchpadSnapshot({
      action: "run",
      status: "succeeded",
      phases: [{ title: "Edit" }],
      childInvocationRefs: [{
        agentId: "editor",
        status: "succeeded",
        phase: "Edit",
        worktreeScope: {
          before: { vcs: "git", ok: true, dirty: false, changedPaths: [], summary: "clean" },
          after: { vcs: "git", ok: true, dirty: true, changedPaths: ["a.ts", "b.ts", "c.ts", "d.ts"], summary: "?? a.ts" },
          dirtyBefore: false,
          dirtyAfter: true,
          changedPathsIntroduced: ["a.ts", "b.ts", "c.ts", "d.ts"],
          changedPathsCleared: [],
          summaryChanged: true
        }
      }]
    });

    const text = renderScratchpadLines(snapshot).join("\n");
    expect(text).toContain("dirty +4 paths a.ts, b.ts, c.ts +1 more");
  });

  test("renderScratchpadText can include final output when completed", () => {
    const snapshot = createScratchpadSnapshot({
      action: "show",
      status: "succeeded",
      programRunId: "flow-1",
      finalOutputPreview: "{\n  \"ok\": true\n}"
    });

    const text = renderScratchpadText(snapshot, true, { showFinalOutput: true });
    expect(text).toContain("PAM scratchpad completed");
    expect(text).toContain("final output:");
    expect(text).toContain('"ok": true');
  });
});
