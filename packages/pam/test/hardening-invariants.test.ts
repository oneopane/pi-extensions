import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  buildDurableExecutionIndex,
  createPamExecutionEvent,
  readPamExecutionEventsFromSession,
  type PamSessionEntryLike
} from "../src/kernel";

class FakeBranchSession {
  constructor(private readonly entries: PamSessionEntryLike[], private readonly leafId: string | null) {}
  getEntries() { return [...this.entries]; }
  getLeafId() { return this.leafId; }
  getSessionId() { return "session-hardening"; }
  getSessionFile() { return "/tmp/session-hardening.jsonl"; }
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

function durableEntry(id: string, parentId: string | null, eventType: string, data: unknown): PamSessionEntryLike {
  return { type: "custom", id, parentId, timestamp: `2026-01-01T00:00:0${id.at(-1) ?? "0"}.000Z`, customType: eventType, data };
}

function durableEvent(eventType: Parameters<typeof createPamExecutionEvent>[0], eventId: string, payload: Record<string, unknown>, timestamp: string) {
  return createPamExecutionEvent(eventType, {
    eventId,
    timestamp,
    payload,
    causality: {
      programRunId: typeof payload.programRunId === "string" ? payload.programRunId : undefined,
      nodeRunId: typeof payload.nodeRunId === "string" ? payload.nodeRunId : undefined
    }
  });
}

describe("Phase 11 durable-flow invariants", () => {
  test("active-branch projection excludes abandoned durable runtime events", () => {
    const entries: PamSessionEntryLike[] = [
      durableEntry("e1", null, "pam.program_run.started", durableEvent("pam.program_run.started", "evt-pr-start", { programRunId: "pr-hardening", programId: "demo" }, "2026-01-01T00:00:00.000Z")),
      durableEntry("e2", "e1", "pam.flow.node_started", durableEvent("pam.flow.node_started", "evt-old-start", { programRunId: "pr-hardening", nodeRunId: "nr-abandoned", nodeId: "old", nodeType: "call" }, "2026-01-01T00:00:01.000Z")),
      durableEntry("e3", "e2", "pam.flow.node_failed", durableEvent("pam.flow.node_failed", "evt-old-fail", { programRunId: "pr-hardening", nodeRunId: "nr-abandoned", error: "abandoned branch failure" }, "2026-01-01T00:00:02.000Z")),
      durableEntry("e4", "e1", "pam.flow.node_started", durableEvent("pam.flow.node_started", "evt-active-start", { programRunId: "pr-hardening", nodeRunId: "nr-active", nodeId: "new", nodeType: "call" }, "2026-01-01T00:00:03.000Z")),
      durableEntry("e5", "e4", "pam.flow.node_completed", durableEvent("pam.flow.node_completed", "evt-active-complete", { programRunId: "pr-hardening", nodeRunId: "nr-active", output: { ok: true } }, "2026-01-01T00:00:04.000Z"))
    ];
    const session = new FakeBranchSession(entries, "e5");

    const activeIndex = buildDurableExecutionIndex(readPamExecutionEventsFromSession(session, { eventTypePrefix: "pam." }));
    const allIndex = buildDurableExecutionIndex(readPamExecutionEventsFromSession(session, { branch: "all", eventTypePrefix: "pam." }));

    expect([...activeIndex.nodeRunsById.keys()]).toEqual(["nr-active"]);
    expect(activeIndex.programRunsById.get("pr-hardening")?.rootNodeRunIds).toEqual(["nr-active"]);
    expect(activeIndex.nodeRunsById.get("nr-active")?.status).toBe("succeeded");
    expect(allIndex.nodeRunsById.get("nr-abandoned")?.status).toBe("failed");
  });

  test("durable replay uses custom entries and ignores custom messages", () => {
    const realEvent = durableEvent("pam.observation.created", "evt-observation", { programRunId: "pr-hardening", observationId: "obs-entry", summary: "entry observation" }, "2026-01-01T00:00:00.000Z");
    const messageLikeEvent = durableEvent("pam.flow.node_started", "evt-message", { programRunId: "pr-hardening", nodeRunId: "nr-message" }, "2026-01-01T00:00:01.000Z");
    const session = new FakeBranchSession([
      durableEntry("e1", null, "pam.observation.created", realEvent),
      { type: "custom_message", id: "e2", parentId: "e1", timestamp: "2026-01-01T00:00:01.000Z", customType: "pam.observation.summary", data: messageLikeEvent },
      { type: "custom", id: "e3", parentId: "e1", timestamp: "2026-01-01T00:00:02.000Z", customType: "note", data: messageLikeEvent }
    ], "e2");

    const events = readPamExecutionEventsFromSession(session, { branch: "all", eventTypePrefix: "pam." });
    expect(events.map(event => event.eventId)).toEqual(["evt-observation"]);
    expect(buildDurableExecutionIndex(events).observationsById.get("obs-entry")?.summary).toBe("entry observation");
  });

  test("durable object mutations are funneled through runtime control services", async () => {
    const source = await readFile("src/services/actions.ts", "utf8");
    const durableActionBlock = source.slice(source.indexOf("if (action.kind === \"checkpoint-program-run\""), source.indexOf("if (action.kind === \"explain-policy\")"));

    expect(durableActionBlock).toContain("executionLogForContext(ctx)");
    expect(durableActionBlock).toContain("new DurableRuntimeControlService(log)");
    expect(durableActionBlock).toContain("control.checkpoint");
    expect(durableActionBlock).toContain("control.pauseProgramRun");
    expect(durableActionBlock).toContain("control.resumeProgramRunFromCheckpoint");
    expect(durableActionBlock).toContain("control.cancelProgramRun");
    expect(durableActionBlock).toContain("control.cancelNodeRun");
    expect(durableActionBlock).not.toContain("ctx.store.update");
  });

  test("standard behaviors remain typed callbacks without arbitrary generated-code execution", async () => {
    const files = ["src/std/autonomousLoop.ts", "src/std/recursiveLoop.ts", "src/std/rlmWorkspace.ts"];
    const sources = await Promise.all(files.map(path => readFile(path, "utf8")));
    const combined = sources.join("\n");

    expect(combined).toContain("step(input");
    expect(combined).not.toMatch(/\beval\s*\(/);
    expect(combined).not.toContain("new Function");
    expect(combined).not.toContain("node:vm");
    expect(combined).not.toContain("child_process");
    expect(combined).not.toContain("executePamObjectAction");
    expect(combined).not.toContain("ctx.store.update");
  });
});
