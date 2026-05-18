import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { ActiveSessionRegistry, readActiveSessionRegistry } from "../src/core/executor/activeSessionRegistry";
import { recoverPamDaemonState } from "../src/core/executor/daemonRecovery";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import type { PamCallAgentResult } from "../src/types";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-daemon-recovery-test-")); return new MeshStore(join(root, "store"), root); }

describe("PAM daemon restart recovery", () => {
  test("releases stale active claims and reconciles recoverable backgrounds", async () => {
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    const agent = await repo.ensureAgentRecord({ agentId: "recover-agent", role: "test", model: "anthropic/test" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "recover" });
    const invocation = await repo.createInvocation({ runId: task.runId, targetAgentId: agent.agentId, taskId: task.taskId, session: agent.session });
    const background = await repo.createBackgroundInvocation({ invocationId: invocation.invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, status: "running", session: agent.session });
    const resultRef = join(store.dir, "recovered-result.json");
    const result: PamCallAgentResult = { runId: task.runId, taskId: task.taskId, agent: agent.agentId, status: "succeeded", summary: "ok", invocationId: invocation.invocationId, session: agent.session, evidenceRefs: [], redactedLogs: {}, backend: "sdk", target: "reuse", queuePolicy: "immediate" };
    await writeFile(resultRef, `${JSON.stringify(result)}\n`);
    await repo.updateBackgroundInvocation(background.backgroundId, { resultRef });
    await new ActiveSessionRegistry(store).claim({ workerId: "old-daemon", backgroundId: background.backgroundId, invocationId: invocation.invocationId, sessionPath: "/tmp/old-session.jsonl" });

    const recovery = await recoverPamDaemonState(store, "new-daemon");

    expect(recovery.releasedClaims).toEqual([{ backgroundId: background.backgroundId, previousWorkerId: "old-daemon" }]);
    expect(recovery.reconciled).toEqual([{ backgroundId: background.backgroundId, status: "succeeded", reason: "resultRef-terminal" }]);
    expect((await readActiveSessionRegistry(store)).byBackgroundId[background.backgroundId]).toBeUndefined();
    expect((await repo.getBackgroundInvocation(background.backgroundId))?.status).toBe("succeeded");
    const events = await store.readEvents({ eventType: "pam.daemon.recovery" });
    expect(events.at(-1)?.outputs?.[0]).toMatchObject({ daemonId: "new-daemon" });
  });
});
