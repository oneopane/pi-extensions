import { describe, expect, test } from "bun:test";
import {
  InMemoryPamExecutionLog,
  PAM_EXECUTION_EVENT_SCHEMA_VERSION,
  PAM_EXECUTION_EVENT_TYPES,
  PiSessionExecutionLog,
  createPamExecutionEvent,
  readPamExecutionEventsFromSession,
  type PamSessionEntryLike
} from "../src/kernel";

class FakeSession {
  entries: PamSessionEntryLike[] = [];
  leafId: string | null = null;
  constructor(initial: PamSessionEntryLike[] = [], leafId?: string) {
    this.entries = [...initial];
    this.leafId = leafId ?? (initial.at(-1)?.id ?? null);
  }
  appendCustomEntry(customType: string, data?: unknown): string {
    const id = `entry-${this.entries.length + 1}`;
    this.entries.push({ type: "custom", id, parentId: this.leafId, timestamp: new Date(1700000000000 + this.entries.length).toISOString(), customType, data });
    this.leafId = id;
    return id;
  }
  getEntries() { return [...this.entries]; }
  getLeafId() { return this.leafId; }
  getSessionId() { return "session-test"; }
  getSessionFile() { return "/tmp/session.jsonl"; }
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

describe("PAM execution event log foundation", () => {
  test("defines stable schema version and required event families", () => {
    expect(PAM_EXECUTION_EVENT_SCHEMA_VERSION).toBe("pam.execution.event.v1");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.program_run.started");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.flow.node_completed");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.checkpoint.created");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.budget.consumed");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.context_handle.created");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.observation.created");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.agent_session.selected");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.attention.created");
    expect(PAM_EXECUTION_EVENT_TYPES).toContain("pam.action.completed");
  });

  test("in-memory log appends, reads, filters, and deduplicates by event id", async () => {
    const log = new InMemoryPamExecutionLog();
    await log.append("pam.program_run.started", { programId: "demo" }, { eventId: "evt-1", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "program-run-1" } });
    await log.append("pam.program_run.started", { programId: "demo-duplicate" }, { eventId: "evt-1", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "program-run-1" } });
    await log.append("pam.flow.node_started", { nodeId: "n1" }, { eventId: "evt-2", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "program-run-1", nodeRunId: "node-run-1" } });

    expect(await log.read()).toHaveLength(2);
    expect(await log.read({ eventTypePrefix: "pam.program_run." })).toHaveLength(1);
    expect(await log.read({ programRunId: "program-run-1", nodeRunId: "node-run-1" })).toHaveLength(1);
  });

  test("session projection defaults to the active branch and can read all branches", () => {
    const rootEvent = createPamExecutionEvent("pam.program_run.started", { eventId: "evt-root", timestamp: "2026-01-01T00:00:00.000Z", payload: { programRunId: "pr" } });
    const abandonedEvent = createPamExecutionEvent("pam.flow.node_completed", { eventId: "evt-abandoned", timestamp: "2026-01-01T00:00:01.000Z", payload: { nodeRunId: "old" } });
    const activeEvent = createPamExecutionEvent("pam.flow.node_completed", { eventId: "evt-active", timestamp: "2026-01-01T00:00:02.000Z", payload: { nodeRunId: "new" } });
    const session = new FakeSession([
      { type: "custom", id: "entry-root", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", customType: "pam.program_run.started", data: rootEvent },
      { type: "custom", id: "entry-abandoned", parentId: "entry-root", timestamp: "2026-01-01T00:00:01.000Z", customType: "pam.flow.node_completed", data: abandonedEvent },
      { type: "custom", id: "entry-active", parentId: "entry-root", timestamp: "2026-01-01T00:00:02.000Z", customType: "pam.flow.node_completed", data: activeEvent }
    ], "entry-active");

    expect(readPamExecutionEventsFromSession(session).map(event => event.eventId)).toEqual(["evt-root", "evt-active"]);
    expect(readPamExecutionEventsFromSession(session, { branch: "all" }).map(event => event.eventId)).toEqual(["evt-root", "evt-abandoned", "evt-active"]);
  });

  test("Pi session log writes custom entries and replays active-branch events idempotently", async () => {
    const session = new FakeSession();
    const log = new PiSessionExecutionLog({
      appendHost: session,
      session
    });

    const ref = await log.append("pam.checkpoint.created", { checkpointId: "checkpoint-1" }, { eventId: "evt-checkpoint", timestamp: "2026-01-01T00:00:00.000Z" });
    const duplicateRef = await log.append("pam.checkpoint.created", { checkpointId: "checkpoint-duplicate" }, { eventId: "evt-checkpoint", timestamp: "2026-01-01T00:00:01.000Z" });
    const events = await log.read();

    expect(ref.entryId).toBe("entry-1");
    expect(duplicateRef.entryId).toBe("entry-1");
    expect(session.entries).toHaveLength(1);
    expect(session.entries[0].customType).toBe("pam.checkpoint.created");
    expect(events).toHaveLength(1);
    expect(events[0].eventId).toBe("evt-checkpoint");
    expect(events[0].entryRef?.entryId).toBe("entry-1");
  });

  test("Pi session log remains compatible with legacy appendEntry adapters", async () => {
    const session = new FakeSession();
    const log = new PiSessionExecutionLog({
      appendHost: { appendEntry: (customType, data) => session.appendCustomEntry(customType, data) },
      session
    });

    await log.append("pam.checkpoint.created", { checkpointId: "checkpoint-legacy" }, { eventId: "evt-legacy" });

    expect(session.entries).toHaveLength(1);
    expect(session.entries[0].customType).toBe("pam.checkpoint.created");
    expect((await log.read()).map(event => event.eventId)).toEqual(["evt-legacy"]);
  });
});
