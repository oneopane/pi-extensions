import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, SqliteMeshStoreBackend } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-sqlite-storage-test-"));
  const backend = new SqliteMeshStoreBackend(join(root, "store"), root, join(root, "pam.sqlite"));
  return { root, store: new MeshStore(join(root, "store"), root, backend), backend };
}

describe("SQLite metadata/projection backend", () => {
  test("persists runtime records transactionally and projects status counts", async () => {
    const { store, backend } = await tempStore();
    const repo = new RuntimeRepo(store);
    const agent = await repo.ensureAgentRecord({ agentId: "sqlite-agent", role: "test" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "sqlite task" });
    const invocation = await repo.createInvocation({ invocationId: "inv-sqlite", runId: task.runId, taskId: task.taskId, targetAgentId: agent.agentId, session: agent.session });
    const background = await repo.createBackgroundInvocation({ invocationId: invocation.invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, status: "queued", session: agent.session });

    const counts = await backend.getIndexedCounts();
    expect(counts.runs).toBe(1);
    expect(counts.tasks).toBe(1);
    expect(counts.invocations).toBe(1);
    expect(counts.backgroundInvocations).toBe(1);

    const status = await store.getStatusSnapshot();
    expect(status.runs.open).toBe(1);
    expect(status.tasks.queued).toBe(1);
    expect(status.invocations.running).toBe(1);
    expect(status.backgroundInvocations.queued).toBe(1);
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.invocationId).toBe(invocation.invocationId);
  });
});
