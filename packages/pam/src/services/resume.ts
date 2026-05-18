import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import { buildDurableExecutionIndex, type AgentSessionBindingProjection } from "../kernel";
import { callAgentService } from "./dispatch";
import type { ServiceContext } from "./context";
import { executionLogForContext } from "./context";

export interface ResumableSessionResolution {
  ref: PamObjectRef;
  binding?: AgentSessionBindingProjection;
  invocationId?: string;
  agentId?: string;
  sessionPath?: string;
  candidates?: AgentSessionBindingProjection[];
  reason?: string;
}

const TERMINAL = new Set(["succeeded", "failed", "blocked", "cancelled"]);

export async function resolveResumableSessionForRef(ctx: ServiceContext, ref: PamObjectRef): Promise<ResumableSessionResolution> {
  const repo = new RuntimeRepo(ctx.store);
  if (ref.type === "invocation") {
    const invocation = await repo.getInvocation(ref.id);
    if (!invocation) return { ref, reason: `Unknown invocation: ${ref.id}` };
    if (!TERMINAL.has(invocation.status)) return { ref, reason: `Invocation ${ref.id} is ${invocation.status}; active steering/follow-up is deferred.` };
    if (!invocation.session?.sessionPath) return { ref, reason: `Invocation ${ref.id} has no stored normal Pi session path.` };
    return { ref, invocationId: invocation.invocationId, agentId: invocation.targetAgentId, sessionPath: invocation.session.sessionPath };
  }

  const index = buildDurableExecutionIndex(await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." }));
  if (ref.type === "agentSessionBinding") {
    const binding = index.objectsByRef.get(formatPamObjectRef(ref)) as AgentSessionBindingProjection | undefined;
    if (!binding) return { ref, reason: `Unknown agentSessionBinding: ${ref.id}` };
    if (!binding.agentId) return { ref, binding, reason: `AgentSessionBinding ${ref.id} has no agent id.` };
    if (!binding.sessionFile) return { ref, binding, reason: `AgentSessionBinding ${ref.id} has no session file.` };
    return { ref, binding, agentId: binding.agentId, sessionPath: binding.sessionFile };
  }

  if (ref.type === "programRun") {
    const run = index.programRunsById.get(ref.id);
    if (!run) return { ref, reason: `Unknown ProgramRun: ${ref.id}` };
    if (!TERMINAL.has(run.status)) return { ref, reason: `ProgramRun ${ref.id} is ${run.status}; active steering is deferred. Resume is available after child sessions are terminal/safe.` };
    const candidates = (index.sessionBindingsByRun.get(ref.id) ?? []).filter(binding => binding.agentId && binding.sessionFile).sort((a, b) => b.selectedAt.localeCompare(a.selectedAt));
    if (!candidates.length) return { ref, candidates, reason: `ProgramRun ${ref.id} has no resumable child session binding.` };
    if (candidates.length > 1) return { ref, candidates, reason: `ProgramRun ${ref.id} has multiple resumable child sessions.` };
    const binding = candidates[0];
    return { ref, binding, agentId: binding.agentId, sessionPath: binding.sessionFile };
  }

  return { ref, reason: `Unsupported resume ref type: ${ref.type}. Supported: invocation, agentSessionBinding, programRun.` };
}

export async function resumePamRefService(ctx: ServiceContext, ref: PamObjectRef, message: string, options: { timeoutMs?: number; selectedBindingId?: string } = {}) {
  const repo = new RuntimeRepo(ctx.store);
  let resolution = await resolveResumableSessionForRef(ctx, ref);
  if (resolution.candidates?.length && options.selectedBindingId) {
    const selected = resolution.candidates.find(binding => binding.bindingId === options.selectedBindingId);
    if (selected) resolution = { ref, binding: selected, agentId: selected.agentId, sessionPath: selected.sessionFile };
  }
  if (resolution.reason && !resolution.agentId) throw new Error(resolution.reason);
  if (!resolution.agentId || !resolution.sessionPath) throw new Error(resolution.reason ?? `No resumable session for ${formatPamObjectRef(ref)}`);
  await repo.ensureOrUpdateAgentRecord({ agentId: resolution.agentId, role: resolution.agentId, sessionPath: resolution.sessionPath, cwd: ctx.store.cwd });
  await repo.updateAgentSessionBinding(resolution.agentId, { sessionPath: resolution.sessionPath, bindingStatus: "sdk-bound", interactable: true });
  const result = await callAgentService(ctx, { agent: resolution.agentId, task: message, target: "reuse", queuePolicy: "immediate", parentInvocationId: resolution.invocationId, timeoutMs: options.timeoutMs });
  return { ...result, resumedFromRef: formatPamObjectRef(ref), resumedSessionPath: resolution.sessionPath, resumedBindingId: resolution.binding?.bindingId };
}
