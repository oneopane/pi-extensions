import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentInvocation, AgentRecord, EffectivePolicy, InvocationExecutionResult, Json, MeshTask, PamCallAgentRequest, PamCallAgentResult, PamInvocationProgressEvent, StructuredOutputConfig } from "../../types";
import type { AgentDefinition } from "../../sdk/types";
import { MeshStore, id } from "../../store";
import { enforcePromptLimit, resolveInvocationPolicy } from "../../executionPolicy";
import { RuntimeRepo } from "../storage/runtimeRepo";
import { createInvocationManifest } from "./manifest";
import { runCompositeExecutor } from "./compositeExecutor";
import { SdkSessionWorkerBackend } from "./sdkSessionWorkerBackend";

export interface InvocationRunnerRequest extends PamCallAgentRequest {
  prompt?: string;
  attachmentIds?: string[];
  systemPrompt?: string;
  compositeDefinition?: Extract<AgentDefinition, { __pamDefinition: "compositeAgent" }>;
  compositeInput?: unknown;
  createCompositeFlow?: (invocationId: string) => unknown;
  flowId?: string;
  structuredOutput?: StructuredOutputConfig;
  onProgress?: (event: PamInvocationProgressEvent) => void;
}

export interface PreparedInvocationRequest extends InvocationRunnerRequest {
  target: NonNullable<PamCallAgentRequest["target"]>;
  queuePolicy: NonNullable<PamCallAgentRequest["queuePolicy"]>;
}

export interface PreparedInvocation {
  request: PreparedInvocationRequest;
  task: MeshTask;
  agent: AgentRecord;
  unknown: boolean;
  invocationId: string;
  invocation: AgentInvocation;
  manifest: Awaited<ReturnType<typeof createInvocationManifest>>;
  resolvedPolicy: EffectivePolicy;
  limitError?: string;
}

export interface PreparedInvocationExecution {
  execution: InvocationExecutionResult;
  stdoutExcerpt?: string;
}

function isoNow(): string { return new Date().toISOString(); }

function emitInvocationProgress(request: PreparedInvocationRequest | InvocationRunnerRequest, event: PamInvocationProgressEvent): void {
  if (!request.onProgress) return;
  try {
    request.onProgress(event);
  } catch {
    // Progress updates are best-effort UI hints and must not affect durable execution.
  }
}

export class InvocationRunner {
  constructor(private readonly store: MeshStore) {}

  private async resolveAgent(request: InvocationRunnerRequest): Promise<{ agent: AgentRecord; unknown: boolean }> {
    const repo = new RuntimeRepo(this.store);
    if (request.systemPrompt || request.compositeDefinition) {
      const agent = await repo.ensureOrUpdateAgentRecord({ agentId: request.agent, role: request.agent, cwd: request.cwd ?? this.store.cwd, model: request.model ?? request.compositeDefinition?.defaults?.model, systemPrompt: request.systemPrompt, executionPolicy: { policyId: request.policy ?? request.compositeDefinition?.defaults?.policy, dispatchBackend: "sdk" } });
      return { agent, unknown: false };
    }
    const state = await this.store.load();
    const canonicalId = `pam-agent-${request.agent}`;
    const agent = state.agents[request.agent] ?? state.agents[canonicalId] ?? Object.values(state.agents).find(a => a.agentId === request.agent && !a.agentId.startsWith("pam-unknown-agent-"));
    if (agent) return { agent: { ...agent, cwd: request.cwd ?? agent.cwd, model: request.model ?? agent.model }, unknown: false };
    return { agent: await repo.ensureAgentRecord({ agentId: `pam-unknown-agent-${request.agent}`, role: request.agent, cwd: request.cwd ?? this.store.cwd, model: request.model, maxDepth: 0, executionPolicy: { dispatchBackend: "sdk" } }), unknown: true };
  }

  async prepareInvocation(request: InvocationRunnerRequest): Promise<PreparedInvocation> {
    const normalized: PreparedInvocationRequest = { ...request, target: request.target ?? "new", queuePolicy: request.queuePolicy ?? "immediate" };
    const repo = new RuntimeRepo(this.store);
    if (normalized.target === "new") {
      const state = await this.store.load();
      const canonicalId = `pam-agent-${normalized.agent}`;
      const existing = state.agents[normalized.agent] ?? state.agents[canonicalId];
      if (existing) await repo.updateAgentSessionBinding(existing.agentId, { sessionId: existing.agentId, sessionPath: undefined, sessionRoot: undefined, bindingStatus: "missing", interactable: false });
    }
    let { agent, unknown } = await this.resolveAgent(normalized);
    if (normalized.target === "fork") {
      if (!normalized.parentInvocationId) throw new Error("pam target=fork requires parentInvocationId as the fork source invocation");
      const source = await repo.getInvocation(normalized.parentInvocationId);
      if (!source) throw new Error(`pam target=fork source invocation not found: ${normalized.parentInvocationId}`);
      const sourceSession = source.session;
      const forkSession = {
        sessionId: id("fork-session"),
        sessionRoot: sourceSession.sessionRoot,
        leafEntryId: sourceSession.leafEntryId,
        lastEntryId: sourceSession.lastEntryId,
        bindingStatus: "sdk-created" as const,
        interactable: true
      };
      agent = { ...agent, session: forkSession };
      await this.store.record("pam.invocation.fork_prepared", [{ sourceInvocationId: normalized.parentInvocationId, sourceSessionId: sourceSession.sessionId, sourceSessionPath: sourceSession.sessionPath, sourceLeafEntryId: sourceSession.leafEntryId, forkSessionId: forkSession.sessionId, targetAgentId: agent.agentId }], { runId: source.runId, inputs: [{ sourceInvocationId: normalized.parentInvocationId, targetAgentId: agent.agentId }] });
    }
    const resolvedPolicy = await resolveInvocationPolicy(this.store, normalized, agent);
    const allowedAgents = (resolvedPolicy.policyDefinition as any)?.orchestration?.allowedAgents as string[] | undefined;
    if (allowedAgents && !allowedAgents.includes(normalized.agent) && !allowedAgents.includes(agent.agentId)) {
      throw new Error(`Policy ${resolvedPolicy.policyId} does not allow invoking agent ${normalized.agent}`);
    }
    const prompt = normalized.prompt ?? [normalized.context && `Context:\n${normalized.context}`, normalized.task].filter(Boolean).join("\n\n");
    const attachmentIds = [...(normalized.attachmentIds ?? [])];
    for (const path of normalized.artifacts ?? []) attachmentIds.push((await repo.addAttachment({ path })).attachmentId);
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt, attachmentIds, executionPolicy: resolvedPolicy.executionPolicy });
    const limitError = enforcePromptLimit(prompt, resolvedPolicy);
    const invocationId = id("invocation");
    const invocation = await repo.createInvocation({ invocationId, runId: task.runId, callerAgentId: normalized.callerAgentId, targetAgentId: agent.agentId, parentInvocationId: normalized.parentInvocationId, taskId: task.taskId, session: agent.session, cwd: agent.cwd, model: agent.model });
    await mkdir(this.store.invocationsDir, { recursive: true });
    await writeFile(join(this.store.invocationsDir, `${invocationId}.json`), `${JSON.stringify(invocation, null, 2)}\n`);
    const manifest = await createInvocationManifest(this.store, { invocationId, request: normalized, task, agent, executionPolicy: resolvedPolicy.executionPolicy, resolvedPolicy, includeFinalOutputTool: !normalized.compositeDefinition || Boolean(normalized.structuredOutput) });
    return { request: normalized, task, agent, unknown, invocationId, invocation, manifest, resolvedPolicy, limitError };
  }

  async executePreparedInvocation(prepared: PreparedInvocation): Promise<PreparedInvocationExecution> {
    const { request, task, agent, unknown, invocationId, manifest, resolvedPolicy, limitError } = prepared;
    const repo = new RuntimeRepo(this.store);
    let execution: InvocationExecutionResult;
    let stdoutExcerpt: string | undefined;
    if (unknown) {
      const error = `Unknown agent: ${request.agent}`;
      await repo.finalizeTask(task.taskId, "failed", { error });
      await this.store.record("pam.run_agent.unknown_agent", [{ taskId: task.taskId, agent: request.agent, status: "failed", message: error }], { runId: task.runId, inputs: [{ agent: request.agent }], causality: { runId: task.runId, taskId: task.taskId } });
      execution = { status: "failed", error };
    } else if (limitError) {
      await repo.finalizeTask(task.taskId, "blocked", { error: limitError });
      await this.store.record("pam.policy.blocked", [{ taskId: task.taskId, agentId: agent.agentId, policyId: resolvedPolicy.policyId, reason: limitError }], { runId: task.runId, inputs: [{ policyId: resolvedPolicy.policyId }], causality: { runId: task.runId, taskId: task.taskId } });
      execution = { status: "blocked", error: limitError };
    } else if (request.compositeDefinition) {
      await repo.markTaskRunning(task.taskId, resolvedPolicy.executionPolicy);
      await this.store.record("pam.composite.started", [{ invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, revisionId: manifest.revisionId, manifestRef: manifest.manifestRef }], { runId: task.runId, inputs: [{ agentId: agent.agentId, invocationId }], causality: { runId: task.runId, taskId: task.taskId } });
      const flow = request.createCompositeFlow?.(invocationId);
      execution = await runCompositeExecutor({ definition: request.compositeDefinition, input: request.compositeInput, flow, invocationId, agentId: agent.agentId });
      if (request.flowId) {
        const childInvocationIds = await repo.listChildInvocationIds(invocationId);
        const flowGraphRefs = await repo.listFlowGraphRefs(request.flowId);
        execution = { ...execution, error: execution.error, output: execution.output, structuredOutput: execution.structuredOutput, activities: [{ childInvocationIds, flowGraphRefs } as Json, ...(execution.activities ?? [])] };
      }
    } else {
      const result = await new SdkSessionWorkerBackend(this.store).execute({
        task,
        agent,
        agentLookupId: request.agent,
        invocationId,
        mode: request.mode,
        timeout: request.timeout,
        timeoutMs: request.timeoutMs,
        resolvedPolicy,
        structuredOutput: request.structuredOutput,
        onDispatchEvent: event => emitInvocationProgress(request, {
          phase: "sdk-event",
          status: "running",
          agent: request.agent,
          agentId: agent.agentId,
          target: request.target,
          queuePolicy: request.queuePolicy,
          runId: task.runId,
          taskId: task.taskId,
          invocationId,
          manifestRef: manifest.manifestRef,
          session: agent.session,
          event: event.normalized,
          eventCount: event.eventCount,
          textLength: event.textLength,
          updatedAt: event.timestamp
        })
      });
      stdoutExcerpt = result.stdoutExcerpt;
      execution = result.execution;
    }
    return { execution, stdoutExcerpt };
  }

  async finalizePreparedInvocation(prepared: PreparedInvocation, outcome: PreparedInvocationExecution): Promise<PamCallAgentResult> {
    const { request, task, agent, unknown, invocationId, manifest, limitError } = prepared;
    const { execution, stdoutExcerpt } = outcome;
    const repo = new RuntimeRepo(this.store);
    const durableStatus = execution.status === "succeeded" ? "succeeded" : execution.status === "blocked" ? "blocked" : execution.status === "cancelled" ? "cancelled" : "failed";
    if (request.compositeDefinition && !unknown && !limitError) await repo.finalizeTask(task.taskId, durableStatus as MeshTask["status"], { structuredOutput: execution.structuredOutput, error: execution.error });
    const compositeActivity = request.compositeDefinition ? execution.activities?.[0] as any : undefined;
    const finalInvocation = await repo.finalizeInvocation(invocationId, durableStatus, { usage: execution.usage, activities: execution.activities, manifestRef: manifest.manifestRef, structuredOutput: execution.structuredOutput, error: execution.error, result: { finalResponse: execution.finalResponse, output: execution.output, manifestRef: manifest.manifestRef, structuredOutput: execution.structuredOutput, compositeAgentRevision: request.compositeDefinition ? manifest.revisionId : undefined, childInvocationIds: compositeActivity?.childInvocationIds, flowId: request.flowId, flowGraphRefs: compositeActivity?.flowGraphRefs } as any });
    await mkdir(this.store.invocationsDir, { recursive: true });
    await writeFile(join(this.store.invocationsDir, `${invocationId}.json`), `${JSON.stringify(finalInvocation, null, 2)}\n`);
    if (request.compositeDefinition && !unknown && !limitError) await this.store.record(execution.status === "succeeded" ? "pam.composite.completed" : "pam.composite.failed", [{ invocationId, runId: task.runId, taskId: task.taskId, agentId: agent.agentId, status: execution.structuredOutput?.status === "output_invalid" ? "output_invalid" : durableStatus, childInvocationIds: compositeActivity?.childInvocationIds, flowGraphRefs: compositeActivity?.flowGraphRefs, structuredOutput: execution.structuredOutput, error: execution.error, manifestRef: manifest.manifestRef }], { runId: task.runId, inputs: [{ agentId: agent.agentId, invocationId }], causality: { runId: task.runId, taskId: task.taskId } });
    const verb = request.compositeDefinition ? "composite" : "runAgent";
    return { runId: task.runId, taskId: task.taskId, agent: request.agent, status: durableStatus as MeshTask["status"], summary: execution.status === "succeeded" ? `PAM ${verb} ${request.agent} completed via sdk` : `PAM ${verb} ${request.agent} failed via sdk`, finalResponse: execution.finalResponse, invocationId, session: finalInvocation.session, usage: execution.usage, activities: execution.activities, manifestRef: manifest.manifestRef, structuredOutput: execution.structuredOutput, evidenceRefs: [`event:task.enqueued:${task.taskId}`, ...(unknown ? [`event:pam.run_agent.unknown_agent:${task.taskId}`] : limitError ? [`event:pam.policy.blocked:${task.taskId}`] : request.compositeDefinition ? [`event:pam.composite.started:${task.taskId}`, `event:pam.composite.${execution.status === "succeeded" ? "completed" : "failed"}:${task.taskId}`] : [`event:pi.dispatch.started:${task.taskId}`])], redactedLogs: { stdoutExcerpt, stderrExcerpt: execution.error }, backend: "sdk", target: request.target, queuePolicy: request.queuePolicy };
  }

  async runBlocking(request: InvocationRunnerRequest): Promise<PamCallAgentResult> {
    const prepared = await this.prepareInvocation(request);
    emitInvocationProgress(prepared.request, {
      phase: "prepared",
      status: "running",
      agent: prepared.request.agent,
      agentId: prepared.agent.agentId,
      target: prepared.request.target,
      queuePolicy: prepared.request.queuePolicy,
      runId: prepared.task.runId,
      taskId: prepared.task.taskId,
      invocationId: prepared.invocationId,
      manifestRef: prepared.manifest.manifestRef,
      session: prepared.agent.session,
      updatedAt: isoNow()
    });
    const outcome = await this.executePreparedInvocation(prepared);
    return this.finalizePreparedInvocation(prepared, outcome);
  }

  async run(request: InvocationRunnerRequest): Promise<PamCallAgentResult> {
    return this.runBlocking(request);
  }
}
