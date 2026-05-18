import { describe, expect, test } from "bun:test";
import {
  buildDurableExecutionIndex,
  createPamExecutionEvent,
  readPamExecutionEventsFromSession,
  type PamSessionEntryLike
} from "../src/kernel";

class FakeSession {
  constructor(public entries: PamSessionEntryLike[], public leafId: string | null) {}
  getEntries() { return [...this.entries]; }
  getLeafId() { return this.leafId; }
  getSessionId() { return "session-projection"; }
  getSessionFile() { return "/tmp/projection-session.jsonl"; }
  getBranch(fromId = this.leafId ?? undefined) {
    const byId = new Map(this.entries.filter(entry => entry.id).map(entry => [entry.id!, entry]));
    const branch: PamSessionEntryLike[] = [];
    let cursor = fromId ?? null;
    while (cursor) {
      const entry = byId.get(cursor);
      if (!entry) break;
      branch.push(entry);
      cursor = entry.parentId ?? null;
    }
    return branch.reverse();
  }
}

describe("durable execution projectors", () => {
  test("projects ProgramRun, NodeRun, checkpoints, budgets, contexts, observations, and session bindings", () => {
    const events = [
      createPamExecutionEvent("pam.program_run.started", { eventId: "evt-1", timestamp: "2026-01-01T00:00:00.000Z", payload: { programRunId: "pr-1", programId: "demo", input: { task: "go" } } }),
      createPamExecutionEvent("pam.flow.node_started", { eventId: "evt-2", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { nodeId: "call-worker", nodeType: "call", invocationId: "inv-1" } }),
      createPamExecutionEvent("pam.agent_session.selected", { eventId: "evt-3", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { bindingId: "bind-1", agentId: "worker", mode: "fresh", sessionId: "session-1", sessionFile: "/tmp/s.jsonl" } }),
      createPamExecutionEvent("pam.context_handle.created", { eventId: "evt-4", timestamp: "2026-01-01T00:00:03.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { handleId: "ctx-1", kind: "file", sourceRef: "README.md" } }),
      createPamExecutionEvent("pam.context_handle.searched", { eventId: "evt-5", timestamp: "2026-01-01T00:00:04.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { handleId: "ctx-1", query: "PAM", bytesRead: 128 } }),
      createPamExecutionEvent("pam.budget.consumed", { eventId: "evt-6", timestamp: "2026-01-01T00:00:05.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { ledgerId: "budget-1", delta: { usedCalls: 1, usedContextBytes: 128 }, max: { maxCalls: 5 } } }),
      createPamExecutionEvent("pam.observation.created", { eventId: "evt-7", timestamp: "2026-01-01T00:00:06.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { observationId: "obs-1", status: "ok", summary: "done", refs: ["artifact:a1"], rawOutputRefs: ["artifact:raw-a1"], childInvocationIds: ["inv-1"], omittedBytes: 9 } }),
      createPamExecutionEvent("pam.checkpoint.created", { eventId: "evt-8", timestamp: "2026-01-01T00:00:07.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { checkpointId: "cp-1", label: "after worker" } }),
      createPamExecutionEvent("pam.flow.node_completed", { eventId: "evt-9", timestamp: "2026-01-01T00:00:08.000Z", causality: { programRunId: "pr-1", nodeRunId: "nr-1" }, payload: { output: { ok: true }, manifestId: "inv-1" } }),
      createPamExecutionEvent("pam.program_run.completed", { eventId: "evt-10", timestamp: "2026-01-01T00:00:09.000Z", payload: { programRunId: "pr-1", output: { ok: true } } }),
      createPamExecutionEvent("pam.program_run.completed", { eventId: "evt-10", timestamp: "2026-01-01T00:00:09.000Z", payload: { programRunId: "pr-1", output: { duplicate: true } } })
    ];

    const index = buildDurableExecutionIndex(events);
    const run = index.programRunsById.get("pr-1")!;
    const node = index.nodeRunsById.get("nr-1")!;
    const budget = index.budgetLedgersById.get("budget-1")!;
    const context = index.objectsByRef.get("contextHandle:ctx-1") as any;
    const observation = index.observationsById.get("obs-1")!;

    expect(index.events).toHaveLength(10);
    expect(run.status).toBe("succeeded");
    expect(run.nodeRunIds).toEqual(["nr-1"]);
    expect(run.rootNodeRunIds).toEqual(["nr-1"]);
    expect(run.checkpointIds).toEqual(["cp-1"]);
    expect(run.contextHandleIds).toEqual(["ctx-1"]);
    expect(run.observationIds).toEqual(["obs-1"]);
    expect(run.sessionBindingIds).toEqual(["bind-1"]);
    expect(node.status).toBe("succeeded");
    expect(node.invocationId).toBe("inv-1");
    expect(node.manifestId).toBe("inv-1");
    expect(budget.used).toEqual({ usedCalls: 1, usedContextBytes: 128 });
    expect(context.operations).toHaveLength(1);
    expect(observation.summary).toBe("done");
    expect(observation.rawOutputRefs).toEqual(["artifact:raw-a1"]);
    expect(index.objectsByRef.has("programRun:pr-1")).toBe(true);
    expect(index.objectsByRef.has("nodeRun:nr-1")).toBe(true);
    expect(index.timelineByRef.get("programRun:pr-1")!.map(event => event.id)).toContain("evt-9");
  });

  test("rebuilds indexes from the active branch by default and can include all branches", () => {
    const root = createPamExecutionEvent("pam.program_run.started", { eventId: "evt-root", timestamp: "2026-01-01T00:00:00.000Z", payload: { programRunId: "pr-branch", programId: "branchy" } });
    const abandoned = createPamExecutionEvent("pam.flow.node_failed", { eventId: "evt-abandoned", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "pr-branch", nodeRunId: "nr-old" }, payload: { nodeId: "old", error: "abandoned path" } });
    const active = createPamExecutionEvent("pam.flow.node_completed", { eventId: "evt-active", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "pr-branch", nodeRunId: "nr-new" }, payload: { nodeId: "new" } });
    const session = new FakeSession([
      { type: "custom", id: "entry-root", parentId: null, customType: "pam.program_run.started", data: root },
      { type: "custom", id: "entry-old", parentId: "entry-root", customType: "pam.flow.node_failed", data: abandoned },
      { type: "custom", id: "entry-new", parentId: "entry-root", customType: "pam.flow.node_completed", data: active }
    ], "entry-new");

    const activeIndex = buildDurableExecutionIndex(readPamExecutionEventsFromSession(session));
    const allIndex = buildDurableExecutionIndex(readPamExecutionEventsFromSession(session, { branch: "all" }));

    expect([...activeIndex.nodeRunsById.keys()]).toEqual(["nr-new"]);
    expect([...allIndex.nodeRunsById.keys()].sort()).toEqual(["nr-new", "nr-old"]);
  });
});
