import { createHash } from "node:crypto";
import type { AgentRecord, AgentSessionRef, ArtifactLink, EffectivePolicy, ExecutionPolicy, InvocationExecutionResult, Json, MeshTask, StructuredOutputConfig, StructuredOutputResult } from "../../types";
import { MeshStore } from "../../store";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { finalizeStructuredOutput } from "../../structuredOutput";
import { recordSemanticPiEvents } from "../../piJsonEvents";
import { dispatchTaskWithSdk, type SdkDispatchProgressEvent } from "../../sdkDispatch";
import { availableToolsForEffectivePolicy, compileFilesystemPolicy } from "../policy/compiler";
import { evaluateToolPolicy, recordPolicyDecision } from "../policy/runtimeGate";

export interface PiDispatchOptions { timeoutMs?: number; retryCount?: number; dryRun?: boolean; executionPolicy?: ExecutionPolicy; effectivePolicy?: EffectivePolicy; structuredOutput?: StructuredOutputConfig; invocationId?: string; onDispatchEvent?: (event: SdkDispatchProgressEvent) => void }
export interface PiDispatchResult { taskId: string; agentId: string; sessionId?: string; sessionPath?: string; sessionRoot?: string; bindingStatus?: AgentSessionRef["bindingStatus"]; sessionIndex?: Json; command: string[]; stdout: string; stderr: string; exitCode: number | null; dryRun: boolean; attempt: number; backend: "sdk"; timedOut?: boolean; outputRef?: string; stdoutSha256?: string; stderrSha256?: string; stdoutExcerpt?: string; stderrExcerpt?: string; finalResponse?: string; usage?: any; activities?: any[]; structuredOutput?: StructuredOutputResult }

function hash(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function excerpt(value: string): string { return value.slice(0, 1000); }
function normalizePolicy(policy: ExecutionPolicy): ExecutionPolicy { if (!policy.readOnly) return { ...policy, dispatchBackend: "sdk", environment: { ...(policy.environment ?? {}) } }; const tools = policy.tools === "normal" || !policy.tools ? "allowlist" : policy.tools; const toolAllowlist = tools === "allowlist" && !policy.toolAllowlist?.length ? ["read", "grep", "find", "ls"] : policy.toolAllowlist; const extensions = policy.extensions === "normal" || !policy.extensions ? "none" : policy.extensions; return { ...policy, dispatchBackend: "sdk", tools, toolAllowlist, extensions, environment: { ...(policy.environment ?? {}), PAM_READ_ONLY: "1" } }; }
function redactedDispatchResult(result: PiDispatchResult): Omit<PiDispatchResult, "stdout" | "stderr" | "stdoutExcerpt" | "stderrExcerpt"> & { redactionNote: string } {
  const { stdout: _stdout, stderr: _stderr, stdoutExcerpt: _stdoutExcerpt, stderrExcerpt: _stderrExcerpt, ...safe } = result;
  return { ...safe, redactionNote: "PAM dispatch events store stdout/stderr hashes and outputRef only; raw Pi output remains in memory for semantic parsing and is not persisted in mesh event outputs" };
}

export function toInvocationExecutionResult(result: PiDispatchResult): InvocationExecutionResult {
  return { status: result.exitCode === 0 ? "succeeded" : result.timedOut ? "failed" : "failed", finalResponse: result.finalResponse, usage: result.usage, activities: result.activities, session: { sessionId: result.sessionId ?? result.agentId, sessionPath: result.sessionPath, sessionRoot: result.sessionRoot, bindingStatus: result.bindingStatus ?? (result.sessionPath ? "sdk-bound" : "missing"), interactable: Boolean(result.sessionPath || result.sessionId), index: result.sessionIndex }, structuredOutput: result.structuredOutput, error: result.exitCode === 0 ? undefined : result.stderrExcerpt ?? result.stderr };
}

export async function runModelExecutor(store: MeshStore, task: MeshTask, agent: AgentRecord, options: PiDispatchOptions = {}): Promise<PiDispatchResult> {
  const repo = new RuntimeRepo(store);
  const effectiveExecutionPolicy: ExecutionPolicy = normalizePolicy({ extensions: "normal", tools: "normal", ...(agent.executionPolicy ?? {}), ...(options.effectivePolicy?.executionPolicy ?? options.executionPolicy ?? {}) });
  const effectivePolicy: EffectivePolicy = options.effectivePolicy ?? { policyId: effectiveExecutionPolicy.policyId ?? (effectiveExecutionPolicy.readOnly ? "read-only" : "default"), policyHash: "runtime", executionPolicy: effectiveExecutionPolicy, declared: { agentPolicy: agent.executionPolicy }, enforcedTools: { mode: effectiveExecutionPolicy.tools ?? "normal", allowlist: effectiveExecutionPolicy.toolAllowlist ?? [], availableTools: availableToolsForEffectivePolicy(effectiveExecutionPolicy), readOnly: Boolean(effectiveExecutionPolicy.readOnly) }, runtimeGuards: [], limits: {}, filesystem: compileFilesystemPolicy(undefined, agent.cwd, effectiveExecutionPolicy.filesystem), manifestSnapshot: effectiveExecutionPolicy as any, availableTools: availableToolsForEffectivePolicy(effectiveExecutionPolicy), dispatchBackend: "sdk", environment: effectiveExecutionPolicy.environment };
  const state = await store.load();
  const attachmentLinks = (task.attachmentIds ?? []).map(id => state.attachments[id] ?? state.artifacts[id]).filter(Boolean) as ArtifactLink[];
  const attachmentPrompt = attachmentLinks.length ? `\n\nAttachments available to this task:\n${attachmentLinks.map(a => `- ${a.artifactId}: ${a.path} (${a.mimeType ?? "unknown"}, sha256=${a.sha256 ?? "unknown"}, transport=${"transportRef" in a ? (a as any).transportRef : a.path}, policy=${a.policyDecision ?? "allowed"})`).join("\n")}` : "";
  await repo.markTaskRunning(task.taskId, effectiveExecutionPolicy);
  const backend = "sdk" as const;
  await store.record("pi.dispatch.started", [{ taskId: task.taskId, agentId: agent.agentId, command: ["sdk", "AgentSession.prompt"], backend, dryRun: !!options.dryRun, maxAttempts: 1, attachmentIds: task.attachmentIds, attachmentCount: attachmentLinks.length, executionPolicy: effectiveExecutionPolicy, promptLayering: { mode: "agent-session", promptChecksum: agent.systemPrompt ? hash(agent.systemPrompt) : undefined }, environment: { PAM_RUN_ID: task.runId, PAM_AGENT_ID: agent.agentId, PAM_TASK_ID: task.taskId, PAM_MESH_STORE: store.dir, ...(effectiveExecutionPolicy.environment ?? {}) } }], { runId: task.runId, inputs: [{ taskId: task.taskId, agentId: agent.agentId, backend, prompt: task.prompt, attachmentIds: task.attachmentIds, executionPolicy: effectiveExecutionPolicy }], artifactLinks: attachmentLinks, causality: { runId: task.runId, taskId: task.taskId, depth: task.depth, remainingDepth: task.remainingDepth } });
  let result: PiDispatchResult | undefined;
  await store.record("pi.dispatch.attempt.started", [{ taskId: task.taskId, agentId: agent.agentId, attempt: 1, maxAttempts: 1, command: ["sdk", "AgentSession.prompt"], dryRun: !!options.dryRun }], { runId: task.runId, inputs: [{ taskId: task.taskId, attempt: 1 }], causality: { runId: task.runId, taskId: task.taskId } });
  const prompt = `${task.prompt}${attachmentPrompt}`;
  if (options.dryRun) result = { taskId: task.taskId, agentId: agent.agentId, sessionId: agent.session.sessionId, sessionPath: agent.session.sessionPath, sessionRoot: agent.session.sessionRoot, bindingStatus: agent.session.bindingStatus, sessionIndex: agent.session.index, command: ["sdk", "AgentSession.prompt"], stdout: "", stderr: "", exitCode: 0, dryRun: true, attempt: 1, backend, outputRef: `dry-run:${backend}:${task.taskId}` };
  else {
    const sdk = await dispatchTaskWithSdk({ task, agent, prompt, invocationId: options.invocationId, attachmentLinks, effectivePolicy, timeoutMs: options.timeoutMs, attempt: 1, structuredOutput: options.structuredOutput, onPolicyDecision: (decision, event) => recordPolicyDecision(store, decision, event, agent.session.sessionPath), onEvent: event => {
      options.onDispatchEvent?.(event);
      const raw = event.raw as any;
      const normalized = event.normalized as any;
      const toolName = raw?.toolName ?? normalized?.toolName;
      if (toolName) {
        const decision = evaluateToolPolicy({ ...raw, toolName, input: raw?.input ?? raw?.args ?? raw?.params, runId: task.runId, taskId: task.taskId }, effectivePolicy);
        void recordPolicyDecision(store, decision, { ...raw, toolName, runId: task.runId, taskId: task.taskId }, agent.session.sessionPath).catch(() => undefined);
      }
    } });
    const structuredOutput = finalizeStructuredOutput(options.structuredOutput, sdk.structuredOutput);
    const exitCode = structuredOutput?.status === "output_invalid" ? 1 : sdk.exitCode;
    const stderr = structuredOutput?.status === "output_invalid"
      ? [`Structured output invalid: ${structuredOutput.failureKind}`, sdk.stderr?.trim() ? `SDK stderr: ${sdk.stderr.trim()}` : undefined].filter(Boolean).join("\n")
      : sdk.stderr;
    result = { taskId: task.taskId, agentId: agent.agentId, sessionId: sdk.sessionId ?? agent.session.sessionId, sessionPath: sdk.sessionPath ?? agent.session.sessionPath, sessionRoot: sdk.sessionRoot ?? agent.session.sessionRoot, bindingStatus: sdk.bindingStatus, sessionIndex: sdk.sessionIndex, command: ["sdk", "AgentSession.prompt"], stdout: sdk.stdout, stderr, exitCode, dryRun: false, attempt: 1, backend, timedOut: sdk.timedOut, outputRef: `sha256:${hash(sdk.stdout)}:${hash(stderr)}`, stdoutSha256: hash(sdk.stdout), stderrSha256: hash(stderr), stdoutExcerpt: excerpt(sdk.stdout), stderrExcerpt: excerpt(stderr), finalResponse: sdk.finalResponse, usage: sdk.usage, activities: sdk.activities, structuredOutput };
    if (sdk.sessionId || sdk.sessionPath || sdk.bindingStatus || sdk.sessionIndex) await repo.updateAgentSessionBinding(agent.agentId, { sessionId: sdk.sessionId, sessionPath: sdk.sessionPath, sessionRoot: sdk.sessionRoot, bindingStatus: sdk.bindingStatus, interactable: Boolean(sdk.sessionId || sdk.sessionPath || agent.session.interactable), index: sdk.sessionIndex });
  }
  await store.record(result.timedOut ? "pi.dispatch.timeout" : result.exitCode === 0 ? "pi.dispatch.attempt.succeeded" : "pi.dispatch.attempt.failed", [redactedDispatchResult(result)], { runId: task.runId, inputs: [{ taskId: task.taskId, attempt: 1 }], causality: { runId: task.runId, taskId: task.taskId } });
  await repo.finalizeTask(task.taskId, result.exitCode === 0 ? "succeeded" : "failed", { outputRef: result.outputRef, structuredOutput: result.structuredOutput as any });
  await recordSemanticPiEvents(store, { stdout: result.stdout, runId: task.runId, taskId: task.taskId, agentId: agent.agentId });
  await store.record(result.exitCode === 0 ? "pi.dispatch.completed" : result.timedOut ? "pi.dispatch.timeout" : "pi.dispatch.failed", [redactedDispatchResult(result)], { runId: task.runId, inputs: [{ taskId: task.taskId }], causality: { runId: task.runId, taskId: task.taskId } });
  return result;
}
