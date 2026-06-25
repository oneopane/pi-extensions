import type { ServiceContext } from "./context";
import type { AgentInvocation, BackgroundInvocation, MeshState, MeshTask } from "../types";

export interface RunEvidenceRequest {
  runId?: string;
  invocationId?: string;
  taskId?: string;
  backgroundId?: string;
  limit?: number;
}

export interface RunEvidenceResult {
  ok: boolean;
  resolved: {
    runId?: string;
    invocationId?: string;
    taskId?: string;
    backgroundId?: string;
  };
  counts: Record<string, number>;
  manifestRefs: Array<Record<string, unknown>>;
  invocationRefs: Array<Record<string, unknown>>;
  childInvocationRefs: Array<Record<string, unknown>>;
  sessionRefs: Array<Record<string, unknown>>;
  processLogRefs: Array<Record<string, unknown>>;
  policyRefs: Array<Record<string, unknown>>;
  finalOutputRefs: Array<Record<string, unknown>>;
  artifactRefs: Array<Record<string, unknown>>;
  issues: Array<{ severity: "info" | "warning" | "error"; code: string; message: string }>;
}

function uniqueBy<T>(values: T[], key: (value: T) => string | undefined): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const value of values) {
    const k = key(value);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(value);
  }
  return out;
}

function bounded<T>(values: T[], limit: number): T[] { return values.slice(0, limit); }
function durablePathRef(path: unknown): string | undefined {
  if (typeof path !== "string" || !path) return undefined;
  if (path.startsWith("sha256:") || path.startsWith("dry-run:")) return undefined;
  return path;
}

function resolveEvidenceTarget(state: MeshState, request: RunEvidenceRequest): RunEvidenceResult["resolved"] {
  const background = request.backgroundId ? state.backgroundInvocations?.[request.backgroundId] : undefined;
  const invocation = request.invocationId ? state.invocations?.[request.invocationId] : background?.invocationId ? state.invocations?.[background.invocationId] : undefined;
  const task = request.taskId ? state.tasks[request.taskId] : background?.taskId ? state.tasks[background.taskId] : invocation?.taskId ? state.tasks[invocation.taskId] : undefined;
  const runId = request.runId ?? background?.runId ?? invocation?.runId ?? task?.runId;
  return { runId, invocationId: request.invocationId ?? background?.invocationId ?? invocation?.invocationId, taskId: request.taskId ?? background?.taskId ?? invocation?.taskId ?? task?.taskId, backgroundId: request.backgroundId ?? background?.backgroundId };
}

function processLogRef(background: BackgroundInvocation): Record<string, unknown> | undefined {
  const ref = background.processJobRef;
  if (!ref?.jobId) return undefined;
  return { kind: "processLog", id: ref.jobId, jobId: ref.jobId, path: ref.logPath, displayPath: ref.displayLogPath, stateDir: ref.stateDir, status: ref.state, alive: ref.alive, source: "background.processJobRef", backgroundId: background.backgroundId };
}

function sessionRef(invocation: AgentInvocation | BackgroundInvocation): Record<string, unknown> | undefined {
  const session = invocation.session;
  if (!session?.sessionId && !session?.sessionPath) return undefined;
  return { kind: "session", id: session.sessionId, path: session.sessionPath, sessionRoot: session.sessionRoot, status: session.bindingStatus, interactable: session.interactable, source: "invocation.session", invocationId: invocation.invocationId, runId: invocation.runId, taskId: invocation.taskId };
}

export async function runEvidenceService(ctx: ServiceContext, request: RunEvidenceRequest): Promise<RunEvidenceResult> {
  const state = await ctx.store.load();
  const limit = Math.max(1, Math.min(request.limit ?? 50, 100));
  const resolved = resolveEvidenceTarget(state, request);
  const issues: RunEvidenceResult["issues"] = [];
  if (!resolved.runId && !resolved.invocationId && !resolved.taskId && !resolved.backgroundId) {
    issues.push({ severity: "error", code: "target-not-found", message: "run-evidence requires an existing runId, invocationId, taskId, or backgroundId." });
  }

  const tasks = Object.values(state.tasks ?? {}).filter(task => (resolved.runId && task.runId === resolved.runId) || (resolved.taskId && task.taskId === resolved.taskId));
  const invocations = Object.values(state.invocations ?? {}).filter(invocation =>
    (resolved.runId && invocation.runId === resolved.runId) ||
    (resolved.invocationId && invocation.invocationId === resolved.invocationId) ||
    (resolved.taskId && invocation.taskId === resolved.taskId)
  );
  const backgrounds = Object.values(state.backgroundInvocations ?? {}).filter(background =>
    (resolved.backgroundId && background.backgroundId === resolved.backgroundId) ||
    (resolved.runId && background.runId === resolved.runId) ||
    (resolved.invocationId && background.invocationId === resolved.invocationId) ||
    (resolved.taskId && background.taskId === resolved.taskId)
  );
  const taskIds = new Set(tasks.map(task => task.taskId));
  const invocationIds = new Set(invocations.map(invocation => invocation.invocationId));
  const childInvocations = Object.values(state.invocations ?? {}).filter(invocation => invocation.parentInvocationId && invocationIds.has(invocation.parentInvocationId));
  for (const child of childInvocations) invocationIds.add(child.invocationId);

  if ((request.runId || request.invocationId || request.taskId || request.backgroundId) && !tasks.length && !invocations.length && !backgrounds.length && !(request.runId && state.runs[request.runId])) {
    issues.push({ severity: "error", code: "target-not-found", message: "No durable PAM run/task/invocation/background records matched the requested evidence target." });
  }

  const relatedTaskIds = new Set([...taskIds, ...invocations.map(invocation => invocation.taskId).filter(Boolean) as string[], ...backgrounds.map(background => background.taskId)]);
  const relatedRunIds = new Set([resolved.runId, ...tasks.map(task => task.runId), ...invocations.map(invocation => invocation.runId), ...backgrounds.map(background => background.runId)].filter(Boolean) as string[]);

  const manifestRefs = uniqueBy([
    ...invocations.map(invocation => invocation.manifestRef && ({ kind: "manifest", id: invocation.invocationId, path: invocation.manifestRef.path, sha256: invocation.manifestRef.sha256, source: "invocation.manifestRef", invocationId: invocation.invocationId })),
    ...backgrounds.map(background => background.manifestRef && ({ kind: "manifest", id: background.invocationId, path: background.manifestRef.path, sha256: background.manifestRef.sha256, source: "background.manifestRef", invocationId: background.invocationId, backgroundId: background.backgroundId })),
  ].filter(Boolean) as Array<Record<string, unknown>>, ref => `${ref.path ?? ref.id}`);

  const invocationRefs = invocations.map(invocation => ({ kind: "invocation", id: invocation.invocationId, status: invocation.status, runId: invocation.runId, taskId: invocation.taskId, agentId: invocation.targetAgentId, parentInvocationId: invocation.parentInvocationId }));
  const childInvocationRefs = childInvocations.map(invocation => ({ kind: "invocation", id: invocation.invocationId, status: invocation.status, runId: invocation.runId, taskId: invocation.taskId, agentId: invocation.targetAgentId, parentInvocationId: invocation.parentInvocationId, source: "childInvocation" }));
  const sessionRefs = uniqueBy([...invocations, ...backgrounds].map(sessionRef).filter(Boolean) as Array<Record<string, unknown>>, ref => `${ref.id ?? ""}:${ref.path ?? ""}:${ref.invocationId ?? ""}`);
  const processLogRefs = uniqueBy(backgrounds.map(processLogRef).filter(Boolean) as Array<Record<string, unknown>>, ref => String(ref.jobId ?? ref.id));

  const policyRefs = Object.values(state.gateDecisions ?? {}).filter(decision =>
    (decision.runId && relatedRunIds.has(decision.runId)) ||
    (decision.taskId && relatedTaskIds.has(decision.taskId)) ||
    (decision.invocationId && invocationIds.has(decision.invocationId))
  ).map(decision => ({ kind: "policyDecision", id: decision.decisionId, decisionId: decision.decisionId, gateId: decision.gateId, status: decision.status, severity: decision.severity, reason: decision.reason, runId: decision.runId, taskId: decision.taskId, invocationId: decision.invocationId, evidenceRefs: decision.evidenceRefs, source: "gateDecision" }));

  const finalOutputRefs = uniqueBy([
    ...backgrounds.map(background => durablePathRef(background.resultRef) && ({ kind: "finalOutput", id: background.backgroundId, path: background.resultRef, source: "background.resultRef", backgroundId: background.backgroundId })),
    ...tasks.map(task => durablePathRef(task.outputRef) && ({ kind: "finalOutput", id: task.taskId, path: task.outputRef, source: "task.outputRef", taskId: task.taskId })),
    ...invocations.map(invocation => durablePathRef((invocation.result as any)?.resultRef) && ({ kind: "finalOutput", id: invocation.invocationId, path: (invocation.result as any).resultRef, source: "invocation.result.resultRef", invocationId: invocation.invocationId })),
  ].filter(Boolean) as Array<Record<string, unknown>>, ref => String(ref.path ?? ref.id));

  const artifactIds = new Set<string>();
  for (const task of tasks) for (const id of task.attachmentIds ?? []) artifactIds.add(id);
  const artifactRefs = [...artifactIds].map(id => state.artifacts[id] ?? state.attachments[id]).filter(Boolean).map((artifact: any) => ({ kind: "artifact", id: artifact.artifactId ?? artifact.attachmentId, path: artifact.path, sha256: artifact.sha256, mimeType: artifact.mimeType, sizeBytes: artifact.sizeBytes, policyDecision: artifact.policyDecision, source: "task.attachmentIds" }));

  if (!manifestRefs.length) issues.push({ severity: "info", code: "no-manifest-refs", message: "No invocation manifest refs are recorded for this target yet." });
  if (!processLogRefs.length) issues.push({ severity: "info", code: "no-process-log-refs", message: "No process-axi log refs are recorded for this target." });

  return {
    ok: issues.every(issue => issue.severity !== "error"),
    resolved,
    counts: {
      tasks: tasks.length,
      invocations: invocations.length,
      childInvocations: childInvocations.length,
      backgrounds: backgrounds.length,
      manifests: manifestRefs.length,
      sessions: sessionRefs.length,
      processLogs: processLogRefs.length,
      policyDecisions: policyRefs.length,
      finalOutputs: finalOutputRefs.length,
      artifacts: artifactRefs.length,
      issues: issues.length,
    },
    manifestRefs: bounded(manifestRefs, limit),
    invocationRefs: bounded(invocationRefs, limit),
    childInvocationRefs: bounded(childInvocationRefs, limit),
    sessionRefs: bounded(sessionRefs, limit),
    processLogRefs: bounded(processLogRefs, limit),
    policyRefs: bounded(policyRefs, limit),
    finalOutputRefs: bounded(finalOutputRefs, limit),
    artifactRefs: bounded(artifactRefs, limit),
    issues,
  };
}
