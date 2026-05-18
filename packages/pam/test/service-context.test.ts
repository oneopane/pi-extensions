import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { createFlow } from "../src/flow";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { refreshPamCompletionCache, getPamCompletionCache } from "../src/ui/completions";
import { InMemoryPamExecutionLog, type PamSessionEntryLike } from "../src/kernel";
import { serviceContext, withServiceContextOptions } from "../src/services";
import { withPamToolServiceContext } from "../src/registerSupport";
import { MeshStore } from "../src/store";

class FakeSession {
  entries: PamSessionEntryLike[] = [];
  leafId: string | null = null;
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

async function tempStore(): Promise<MeshStore> {
  const root = await mkdtemp(join(tmpdir(), "pam-service-context-"));
  return new MeshStore(root, root);
}

describe("ambient service execution logs", () => {
  test("serviceContext inherits ambient execution log unless explicitly overridden", async () => {
    const store = await tempStore();
    const log = new InMemoryPamExecutionLog();

    await withServiceContextOptions({ executionLog: log, branch: "active" }, async () => {
      const ctx = serviceContext(store);
      expect(ctx.executionLog).toBe(log);
      expect(ctx.branch).toBe("active");
      await ctx.executionLog!.append("pam.checkpoint.created", { checkpointId: "ambient-checkpoint" });
    });

    expect((await log.read()).map(event => event.eventType)).toEqual(["pam.checkpoint.created"]);
  });

  test("createFlow uses ambient Pi/session execution log in tool scopes", async () => {
    const store = await tempStore();
    const session = new FakeSession();
    const piCtx = { sessionManager: session };

    await withPamToolServiceContext(piCtx, async () => {
      const flow = createFlow({ store });
      await flow.checkpoint("tool-checkpoint");
    });

    expect(session.entries.map(entry => entry.customType)).toContain("pam.program_run.started");
    expect(session.entries.map(entry => entry.customType)).toContain("pam.checkpoint.created");
  });

  test("relation repo and completion cache inherit ambient execution logs", async () => {
    const store = await tempStore();
    const log = new InMemoryPamExecutionLog();

    await withServiceContextOptions({ executionLog: log, branch: "active" }, async () => {
      const repo = new RuntimeRepo(store);
      await repo.recordRelation({ edgeId: "edge-ambient", from: { type: "run", id: "run-a" }, to: { type: "run", id: "run-b" }, relation: "rerun-of", createdAt: new Date(0).toISOString() });
      await store.update("test.clear-relation-cache", state => { state.relations = {}; });
      expect((await repo.listRelations({ type: "run", id: "run-a" })).map(edge => edge.edgeId)).toEqual(["edge-ambient"]);

      await log.append("pam.program_run.started", { programRunId: "ambient-program", programId: "test" }, { causality: { programRunId: "ambient-program" } });
      await refreshPamCompletionCache(serviceContext(store));
    });

    expect((await log.read({ eventTypes: ["pam.relation.recorded"] })).map(event => (event.payload as any).edgeId)).toEqual(["edge-ambient"]);
    expect(getPamCompletionCache().refs.some(entry => entry.value === "programRun:ambient-program")).toBe(true);
  });
});
