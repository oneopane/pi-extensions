import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PamArtifactsParams, PamDoctorParams, PamFlowParams, PamJobsParams, PamRunParams } from "../src/facade/schemas";
import { pamJobsFacadeService } from "../src/facade/jobsFacade";
import { MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { startPamBackgroundProcessJob } from "../src/core/executor/processAxiLifecycle";

async function tempContext() {
  const root = await mkdtemp(join(tmpdir(), "pam-facade-jobs-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return serviceContext(store);
}

function hasAction(schema: any, action: string): boolean {
  return (schema.anyOf ?? schema.oneOf ?? []).some((variant: any) => variant.properties?.action?.const === action);
}

describe("compact facade schemas", () => {
  test("exports compact tool schemas", () => {
    expect((PamRunParams as any).anyOf?.some((variant: any) => variant.properties?.target)).toBe(true);
    expect(hasAction(PamFlowParams, "preview")).toBe(true);
    expect(hasAction(PamJobsParams, "show")).toBe(true);
    expect(PamDoctorParams.properties.scope).toBeTruthy();
    expect(hasAction(PamArtifactsParams, "run-evidence")).toBe(true);
  });
});

describe("pam_jobs facade", () => {
  test("lists queue and active run state compactly", async () => {
    const ctx = await tempContext();
    const result = await pamJobsFacadeService(ctx, { action: "list" });
    expect(result.content[0].text).toContain("PAM jobs:");
    expect((result.details as any).contractVersion).toBe("pam.compact.v1");
    expect((result.details as any).tool).toBe("pam_jobs");
    expect((result.details as any).action).toBe("list");
    expect((result.details as any).issues).toEqual([]);
    expect((result.details as any).next.length).toBeLessThanOrEqual(3);
    expect((result.details as any).jobs).toBeArray();
    expect(result.content[0].text).toContain("queue: empty");
  });

  test("returns compact issue envelopes for missing ids", async () => {
    const ctx = await tempContext();
    for (const action of ["await", "logs", "cancel"] as const) {
      const result = await pamJobsFacadeService(ctx, { action } as any);
      expect((result.details as any).status).toBe("issues");
      expect((result.details as any).issues[0].code).toBe("missing-id");
      expect((result.details as any).next).toEqual([]);
    }
  });

  test("status supports taskId lookup", async () => {
    const ctx = await tempContext();
    const repo = new RuntimeRepo(ctx.store);
    const agent = await repo.ensureAgentRecord({ agentId: "agent-task-lookup", role: "agent-task-lookup" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "background task" });
    const invocation = await repo.createInvocation({ runId: task.runId, taskId: task.taskId, targetAgentId: agent.agentId, session: agent.session });
    const background = await repo.createBackgroundInvocation({ invocationId: invocation.invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, status: "running", session: agent.session });

    const status = await pamJobsFacadeService(ctx, { action: "show", id: task.taskId, idKind: "taskId" });
    expect((status.details as any).contractVersion).toBe("pam.compact.v1");
    expect((status.details as any).action).toBe("show");
    expect((status.details as any).backgroundId).toBe(background.backgroundId);
    expect((status.details as any).lifecycleStatus).toBe("running");
    expect(status.content[0].text).toContain(`task=${task.taskId}`);

    const auto = await pamJobsFacadeService(ctx, { action: "show", id: task.taskId });
    expect((auto.details as any).backgroundId).toBe(background.backgroundId);

    const reconcile = await pamJobsFacadeService(ctx, { action: "reconcile", id: task.taskId, idKind: "taskId" });
    expect((reconcile.details as any).action).toBe("reconcile");
    expect((reconcile.details as any)).toHaveProperty("reconciled");

    const logs = await pamJobsFacadeService(ctx, { action: "logs", id: task.taskId, idKind: "taskId" });
    expect((logs.details as any).action).toBe("logs");
    expect(["ok", "not_available"]).toContain((logs.details as any).status);
  });

  test("logs tails process-axi managed output when a processJobRef is present", async () => {
    const ctx = await tempContext();
    const repo = new RuntimeRepo(ctx.store);
    const agent = await repo.ensureAgentRecord({ agentId: "agent-process-logs", role: "agent-process-logs" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "background logs" });
    const invocation = await repo.createInvocation({ runId: task.runId, taskId: task.taskId, targetAgentId: agent.agentId, session: agent.session });
    const background = await repo.createBackgroundInvocation({ invocationId: invocation.invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, status: "running", runnerStartedAt: new Date().toISOString(), lastHeartbeatAt: new Date().toISOString(), session: agent.session });
    const processJobRef = await startPamBackgroundProcessJob(ctx.store, background.backgroundId, [process.execPath, "-e", "console.log('pam process log line')"]);
    await repo.updateBackgroundInvocation(background.backgroundId, { processJobRef, pid: processJobRef.pid, runnerPid: processJobRef.pid });

    const logs = await pamJobsFacadeService(ctx, { action: "logs", id: background.backgroundId, idKind: "backgroundId" });

    expect((logs.details as any).status).toBe("ok");
    expect((logs.details as any).processJobRef.id).toBe(processJobRef.jobId);
    expect((logs.details as any).logRefs.some((ref: any) => ref.kind === "processLog" && ref.jobId === processJobRef.jobId)).toBe(true);
    expect((logs.details as any).logPreview).toContain("process_axi start");
  });
});
