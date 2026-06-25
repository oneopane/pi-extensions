import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { GovernanceRepo } from "../src/core/storage/governanceRepo";
import { pamArtifactsFacadeService } from "../src/facade/artifactsFacade";
import { runEvidenceService, serviceContext } from "../src/services";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";

async function setupEvidenceStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-evidence-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const repo = new RuntimeRepo(store);
  const agent = await repo.ensureAgentRecord({ agentId: "agent-evidence", role: "evidence", cwd: root });
  const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "collect evidence" });
  const artifactPath = join(root, "artifact.txt");
  await writeFile(artifactPath, "evidence\n");
  const artifact = await repo.linkArtifact({ artifactId: "artifact-evidence", path: "artifact.txt", artifactType: "text" });
  await store.update("test.attachArtifact", state => { state.tasks[task.taskId].attachmentIds = [artifact.artifactId]; });
  const invocation = await repo.createInvocation({
    invocationId: "invocation-evidence",
    runId: task.runId,
    targetAgentId: agent.agentId,
    taskId: task.taskId,
    session: { sessionId: "session-evidence", sessionPath: join(root, "session.jsonl"), bindingStatus: "sdk-created", interactable: true },
    manifestRef: { path: join(root, "manifest.json"), sha256: "manifest-sha" },
  });
  await repo.createBackgroundInvocation({
    backgroundId: "background-evidence",
    invocationId: invocation.invocationId,
    runId: task.runId,
    taskId: task.taskId,
    agentId: agent.agentId,
    status: "succeeded",
    session: invocation.session,
    manifestRef: invocation.manifestRef,
    processJobRef: { kind: "process-axi", jobId: "job-evidence", stateDir: join(root, "process"), logPath: join(root, "process", "job.log"), displayLogPath: "job.log", state: "stopped" },
    resultRef: join(root, "result.json"),
  });
  await new GovernanceRepo(store).recordGateDecision({ decisionId: "policy-evidence", gateId: "PAM-DEFAULT-ALLOW", status: "pass", severity: "info", reason: "allowed", runId: task.runId, taskId: task.taskId, evidenceRefs: ["toolCall:1"], createdAt: "2026-01-01T00:00:00.000Z" });
  return { ctx: serviceContext(store), runId: task.runId, invocationId: invocation.invocationId, taskId: task.taskId };
}

describe("run evidence artifacts", () => {
  test("returns bounded categorized refs without copying artifacts", async () => {
    const { ctx, runId, invocationId, taskId } = await setupEvidenceStore();
    const evidence = await runEvidenceService(ctx, { runId });
    expect(evidence.ok).toBe(true);
    expect(evidence.resolved.runId).toBe(runId);
    expect(evidence.manifestRefs[0]).toMatchObject({ kind: "manifest", sha256: "manifest-sha" });
    expect(evidence.sessionRefs[0]).toMatchObject({ kind: "session", id: "session-evidence" });
    expect(evidence.processLogRefs[0]).toMatchObject({ kind: "processLog", jobId: "job-evidence" });
    expect(evidence.policyRefs[0]).toMatchObject({ kind: "policyDecision", id: "policy-evidence" });
    expect(evidence.finalOutputRefs[0]).toMatchObject({ kind: "finalOutput" });
    expect(evidence.artifactRefs[0]).toMatchObject({ kind: "artifact", id: "artifact-evidence" });

    const byInvocation = await pamArtifactsFacadeService(ctx, { action: "run-evidence", invocationId });
    expect((byInvocation.details as any).manifestRefs.length).toBeGreaterThan(0);
    expect((byInvocation.details as any).processLogRefs[0].jobId).toBe("job-evidence");
    expect((byInvocation.details as any).policyRefs[0].decisionId).toBe("policy-evidence");

    const byTask = await pamArtifactsFacadeService(ctx, { action: "run-evidence", taskId });
    expect((byTask.details as any).payload.counts.tasks).toBe(1);
  });

  test("reports missing evidence target as issues", async () => {
    const { ctx } = await setupEvidenceStore();
    const missing = await pamArtifactsFacadeService(ctx, { action: "run-evidence", runId: "missing-run" });
    expect((missing.details as any).status).toBe("issues");
    expect((missing.details as any).issues.some((issue: any) => issue.code === "target-not-found")).toBe(true);
  });
});
