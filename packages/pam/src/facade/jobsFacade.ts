import { agentStatusService, awaitAgentService, interruptAgentService, queueListService, resumeAgentService, statusSnapshotService, type ServiceContext } from "../services";
import type { PamFacadeToolResult, PamJobsParams } from "./types";

function idFields(params: PamJobsParams): Record<string, unknown> {
  if (!params.id) return {};
  switch (params.idKind ?? "auto") {
    case "backgroundId": return { backgroundId: params.id };
    case "invocationId": return { invocationId: params.id };
    case "runId": return { runId: params.id };
    case "taskId": return { taskId: params.id };
    case "auto":
    default:
      return { backgroundId: params.id, invocationId: params.id, runId: params.id, taskId: params.id };
  }
}

function compactJobText(result: any): string {
  if (!result) return "PAM job action completed.";
  if (typeof result.summary === "string" && result.summary.trim()) {
    const refs = [result.backgroundId && `background=${result.backgroundId}`, result.invocationId && `invocation=${result.invocationId}`, result.runId && `run=${result.runId}`, result.taskId && `task=${result.taskId}`, result.status && `status=${result.status}`].filter(Boolean).join(" · ");
    return refs ? `${result.summary}\n${refs}` : result.summary;
  }
  if (result.finalResponse) return String(result.finalResponse);
  if (result.result?.finalResponse) return String(result.result.finalResponse);
  return JSON.stringify(result, null, 2);
}

export async function pamJobsFacadeService(ctx: ServiceContext, params: PamJobsParams): Promise<PamFacadeToolResult> {
  const action = params.action;
  if (action === "list") {
    const [snapshot, queue] = await Promise.all([statusSnapshotService(ctx), queueListService(ctx)]);
    const lines = [
      `PAM jobs: queued=${snapshot.queue?.inbox ?? queue.length} running=${snapshot.queue?.outbox ?? 0}`,
      snapshot.activeRun ? `active run=${snapshot.activeRun.runId} status=${snapshot.activeRun.status}` : "active: none",
      ...(queue.length ? queue.slice(0, 10).map((task: any) => `queued task=${task.taskId} agent=${task.agentId} status=${task.status}`) : ["queue: empty"])
    ];
    return { content: [{ type: "text", text: lines.join("\n") }], details: { snapshot, queue } };
  }

  if (action !== "status" && !params.id) throw new Error(`pam_jobs action '${action}' requires id`);

  if (action === "status") {
    if (!params.id) return pamJobsFacadeService(ctx, { action: "list" });
    const result = await agentStatusService(ctx, { ...idFields(params), includeResult: params.includeResult, maxResultBytes: params.maxResultBytes } as any);
    return { content: [{ type: "text", text: compactJobText(result) }], details: result };
  }

  if (action === "await") {
    const result = await awaitAgentService(ctx, { ...idFields(params), includeResult: params.includeResult, maxResultBytes: params.maxResultBytes, timeoutMs: params.timeoutMs, pollIntervalMs: params.pollIntervalMs } as any);
    return { content: [{ type: "text", text: compactJobText(result) }], details: result };
  }

  if (action === "interrupt") {
    const result = await interruptAgentService(ctx, { ...idFields(params), mode: params.mode ?? "soft" } as any);
    return { content: [{ type: "text", text: compactJobText(result) }], details: result };
  }

  if (action === "resume") {
    if (!params.message) throw new Error("pam_jobs action 'resume' requires message");
    const result = await resumeAgentService(ctx, { ...idFields(params), message: params.message, mode: "followUp", timeoutMs: params.timeoutMs } as any);
    return { content: [{ type: "text", text: compactJobText(result) }], details: result };
  }

  throw new Error(`Unsupported pam_jobs action: ${action}`);
}
