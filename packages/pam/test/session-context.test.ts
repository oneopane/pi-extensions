import { describe, expect, test } from "bun:test";
import { DurableSessionContextService, InMemoryPamExecutionLog, buildDurableExecutionIndex, defaultRlmChildSessionSelection } from "../src/kernel";

describe("durable session binding and context handles", () => {
  test("records fresh/continue/fork/auto session selections with metadata", async () => {
    const log = new InMemoryPamExecutionLog();
    const svc = new DurableSessionContextService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-session", programId: "demo" }, { eventId: "evt-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-session" } });

    await svc.selectAgentSession("pr-session", { bindingId: "bind-fresh", nodeRunId: "node-1", agentId: "worker", mode: "fresh", sessionId: "sess-fresh", sessionPath: "/tmp/fresh.jsonl", timestamp: "2026-01-01T00:00:01.000Z" });
    await svc.selectAgentSession("pr-session", { bindingId: "bind-continue", agentId: "worker", mode: "continue", sessionId: "sess-existing", sessionFile: "/tmp/existing.jsonl", timestamp: "2026-01-01T00:00:02.000Z" });
    await svc.selectAgentSession("pr-session", { bindingId: "bind-fork", agentId: "worker", mode: "fork", sessionId: "sess-fork", forkedFromSessionId: "sess-existing", metadata: { reason: "branch" }, timestamp: "2026-01-01T00:00:03.000Z" });
    await svc.selectAgentSession("pr-session", { bindingId: "bind-auto", agentId: "worker", sessionId: "sess-auto", timestamp: "2026-01-01T00:00:04.000Z" });
    expect(defaultRlmChildSessionSelection("child").mode).toBe("fresh");

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const bindings = index.sessionBindingsByRun.get("pr-session")!;
    expect(bindings.map(binding => binding.mode)).toEqual(["fresh", "continue", "fork", "auto"]);
    expect(bindings[0].sessionFile).toBe("/tmp/fresh.jsonl");
    expect(bindings[2].forkedFromSessionId).toBe("sess-existing");
    expect(index.programRunsById.get("pr-session")?.sessionBindingIds).toEqual(["bind-fresh", "bind-continue", "bind-fork", "bind-auto"]);
    expect(index.objectsByRef.has("agentSessionBinding:bind-fork")).toBe(true);
  });

  test("records context create/search/slice/chunk/peek operations and budget usage", async () => {
    const log = new InMemoryPamExecutionLog();
    const svc = new DurableSessionContextService(log);
    await log.append("pam.program_run.started", { programRunId: "pr-context", programId: "demo" }, { eventId: "evt-start", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "pr-context" } });
    await svc.createContextHandle("pr-context", { handleId: "ctx-1", nodeRunId: "node-ctx", kind: "session", sourceRef: "session:/tmp/s.jsonl", metadata: { mode: "read-only" }, timestamp: "2026-01-01T00:00:01.000Z" });
    await svc.searchContext("pr-context", "ctx-1", { query: "budget", bytesRead: 40, resultRefs: ["line:1"], timestamp: "2026-01-01T00:00:02.000Z" });
    await svc.sliceContext("pr-context", "ctx-1", { range: { start: 1, end: 3 }, bytesRead: 20, resultRef: "slice:1-3", timestamp: "2026-01-01T00:00:03.000Z" });
    await svc.chunkContext("pr-context", "ctx-1", { chunkId: "chunk-1", bytesRead: 30, timestamp: "2026-01-01T00:00:04.000Z" });
    await svc.peekContext("pr-context", "ctx-1", { bytesRead: 10, as: "summary", timestamp: "2026-01-01T00:00:05.000Z" });

    const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
    const handle = index.objectsByRef.get("contextHandle:ctx-1") as any;
    const budget = index.budgetLedgersById.get("budget:pr-context")!;
    expect(handle.operations.map((op: any) => op.eventType)).toEqual(["pam.context_handle.searched", "pam.context_handle.sliced", "pam.context_handle.chunked", "pam.context_handle.peeked"]);
    expect(handle.operations[0].query).toBe("budget");
    expect(handle.operations[1].range).toEqual({ start: 1, end: 3 });
    expect(handle.operations[2].chunkId).toBe("chunk-1");
    expect(handle.operations[3].as).toBe("summary");
    expect(budget.used).toEqual({ contextReads: 4, contextBytes: 100 });
    expect(index.programRunsById.get("pr-context")?.contextHandleIds).toEqual(["ctx-1"]);
  });
});
