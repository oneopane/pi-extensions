import { agentStatusService, awaitAgentService, interruptAgentService, queueListService, statusSnapshotService, type ServiceContext } from "../services";
import { readPamProcessLogTail } from "../core/executor/processAxiLifecycle";
import { compactIssue, compactJobText, normalizeJobContract, normalizeJobsListContract } from "./contracts";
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

function resultEnvelope(action: string, result: unknown, overrides: Parameters<typeof normalizeJobContract>[2] = {}): PamFacadeToolResult {
  const details = normalizeJobContract(action, result, overrides);
  return { content: [{ type: "text", text: compactJobText(details) }], details };
}

function missingIdEnvelope(action: string): PamFacadeToolResult {
  return resultEnvelope(action, { status: "blocked" }, {
    status: "issues",
    issues: [compactIssue("error", "missing-id", `pam_jobs action '${action}' requires id.`)]
  });
}

export async function pamJobsFacadeService(ctx: ServiceContext, params: PamJobsParams): Promise<PamFacadeToolResult> {
  const action = params.action;
  if (action === "list") {
    const [snapshot, queue] = await Promise.all([statusSnapshotService(ctx), queueListService(ctx)]);
    const details = normalizeJobsListContract(snapshot, queue);
    return { content: [{ type: "text", text: compactJobText(details) }], details };
  }

  if (!params.id) return missingIdEnvelope(action);

  if (action === "show" || action === "reconcile") {
    const result = await agentStatusService(ctx, { ...idFields(params), includeResult: params.includeResult, maxResultBytes: params.maxResultBytes } as any);
    return resultEnvelope(action, result);
  }

  if (action === "await") {
    const result = await awaitAgentService(ctx, { ...idFields(params), includeResult: params.includeResult, maxResultBytes: params.maxResultBytes, timeoutMs: params.timeoutMs, pollIntervalMs: params.pollIntervalMs } as any);
    return resultEnvelope(action, result);
  }

  if (action === "logs") {
    const result: any = await agentStatusService(ctx, { ...idFields(params), includeResult: false, maxResultBytes: params.maxResultBytes } as any);
    const issues = [] as any[];
    if (result.processJobRef) {
      try {
        const tail = readPamProcessLogTail(result.processJobRef, { maxChars: params.maxResultBytes });
        result.logPreview = tail.text;
        result.logTail = { jobId: tail.jobId, path: tail.path, displayPath: tail.displayPath, lines: tail.lines, bytesRead: tail.bytesRead, size: tail.size, truncated: tail.truncated };
      } catch (error) {
        issues.push({ severity: "warning", code: "process-log-read-failed", message: error instanceof Error ? error.message : String(error) });
      }
    }
    const refs = [result.processJobRef?.logPath, result.statusPath, result.eventsPath, result.resultRef].filter(Boolean);
    return resultEnvelope(action, result, refs.length ? { issues } : {
      status: "not_available",
      issues: [...issues, { severity: "info", code: "logs-not-available", message: "No process-axi log, statusPath, eventsPath, or resultRef is available yet." }]
    });
  }

  if (action === "cancel") {
    const result = await interruptAgentService(ctx, { ...idFields(params), mode: params.mode ?? "soft", reason: params.reason ?? "Cancelled through pam_jobs cancel (best effort; no rollback)." } as any);
    return resultEnvelope(action, result, {
      issues: [{ severity: "info", code: "best-effort-cancel", message: "Cancellation is best-effort. PAM marks durable records and may signal a runner, but completed tool/file side effects are not rolled back." }]
    });
  }

  throw new Error(`Unsupported pam_jobs action: ${action}`);
}
