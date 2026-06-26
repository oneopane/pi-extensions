import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { createFlow } from "./flow";
import { ackMessageService, agentStatusService, approveAgentRevisionService, awaitAgentService, callAgentService, chainAgentsService, createAgentRevisionService, dispatchService, editAgentRevisionService, interruptAgentService, listAgentsService, listTypedRegistryAgentsService, listTypedRegistryPoliciesService, listTypedRegistryPromptsService, queueListService, readMessageService, reloadTypedRegistryService, resumeAgentService, runAgentService, runParallelService, sendMessageService, serviceContext, showAgentService, showRunService, showTypedRegistryAgentService, showTypedRegistryPolicyService, showTypedRegistryPromptService, spawnAgentService, statusService, tailEventsService, validateTypedRegistryDefinitionService } from "./services";
import { AgentStatusParams, ApproveRevisionParams, AwaitAgentParams, CallAgentParams, ChainParams, CreateAgentParams, EditAgentParams, InterruptAgentParams, ParallelParams, RegistryActionParams, ResumeAgentParams, RunAgentParams, SendMessageParams, SpawnAgentParams, TypedRunParams, store, withPamToolServiceContext } from "./registerSupport";
import { pamToolRenderers } from "./ui/renderers";
import { refreshPamCompletionCache } from "./ui/completions";
import type { PamInvocationProgressEvent } from "./types";

const COMPLETION_REFRESH_TOOLS = new Set([
  "pam_reload_registry",
  "pam_registry",
  "pam_create_agent",
  "pam_edit_agent",
  "pam_approve_agent_revision",
  "pam_run_typed",
  "pam_run_composite",
  "pam_call_agent",
  "pam_spawn_agent",
  "pam_await_agent",
  "pam_interrupt_agent",
  "pam_resume_agent",
  "pam_run_agent",
  "pam_run_parallel",
  "pam_chain_agents",
  "pam_dispatch_task"
]);

function conciseAgentResponse(result: { summary?: string; finalResponse?: string; invocationId?: string; runId?: string; taskId?: string; status?: string; agent?: string }): string {
  const refs = [`status=${result.status}`, result.runId && `run=${result.runId}`, result.invocationId && `invocation=${result.invocationId}`].filter(Boolean).join(" · ");
  const fallback = `${result.summary ?? "PAM agent call completed"}${refs ? `\n${refs}` : ""}`;
  const raw = result.finalResponse?.trim();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, any>;
      const lines = [record.summary ?? record.status ?? result.summary].filter(Boolean).map(String);
      for (const key of ["changes", "importantFiles", "architectureNotes", "risks", "recommendedNextSteps"]) {
        const value = record[key];
        if (Array.isArray(value) && value.length) lines.push(`${key}:`, ...value.slice(0, 6).map(item => `- ${typeof item === "string" ? item : JSON.stringify(item)}`));
      }
      if (refs) lines.push(refs);
      return lines.length ? lines.join("\n") : fallback;
    }
  } catch {}
  return raw.length > 4000 ? `${raw.slice(0, 4000)}…` : raw;
}

function progressEventLabel(event: unknown): string | undefined {
  if (!event || typeof event !== "object" || Array.isArray(event)) return undefined;
  const record = event as Record<string, any>;
  const type = record.messageType ? `${record.type ?? "event"}.${record.messageType}` : String(record.type ?? record.eventType ?? "event");
  return [type, record.toolName && `tool=${record.toolName}`, record.status && `status=${record.status}`].filter(Boolean).join(" · ");
}

function isSignificantProgressEvent(event: unknown): boolean {
  const label = progressEventLabel(event);
  if (!label) return true;
  if (/message_update\.(?:text_delta|thinking_delta)$/i.test(label)) return false;
  return /tool|message_end|turn|agent|dispatch|error|fail|timeout|structured|done|stop/i.test(label);
}

function conciseAgentProgress(details: Record<string, any>): string {
  const refs = [details.runId && `run=${details.runId}`, details.invocationId && `invocation=${details.invocationId}`].filter(Boolean).join(" · ");
  const latest = details.progress?.latestEvent ? ` · ${details.progress.latestEvent}` : "";
  const status = details.status ?? "running";
  return `PAM agent ${details.agent ?? "agent"} ${status}${refs ? ` · ${refs}` : ""}${latest}`;
}

function createAgentCallProgressUpdater(params: any, onUpdate?: (result: any) => void): ((event: PamInvocationProgressEvent) => void) | undefined {
  if (!onUpdate) return undefined;
  const startedAt = new Date().toISOString();
  const activities: any[] = [];
  let lastEmitAt = 0;
  let snapshot: Record<string, any> = { agent: params.agent, status: "running", target: params.target ?? "new", queuePolicy: params.queuePolicy ?? "immediate", startedAt, updatedAt: startedAt };
  const emit = () => {
    lastEmitAt = Date.now();
    const details = { ...snapshot, activities: [...activities] };
    try { onUpdate({ content: [{ type: "text", text: conciseAgentProgress(details) }], details }); } catch {}
  };
  return progress => {
    if (progress.phase !== "prepared" && progress.phase !== "queued" && progress.phase !== "started" && progress.phase !== "sdk-event") return;
    const latestEvent = progressEventLabel(progress.event);
    if (progress.event) {
      activities.push(progress.event);
      while (activities.length > 40) activities.shift();
    }
    snapshot = {
      ...snapshot,
      agent: progress.agent ?? snapshot.agent,
      status: progress.status ?? "running",
      target: progress.target ?? snapshot.target,
      queuePolicy: progress.queuePolicy ?? snapshot.queuePolicy,
      runId: progress.runId ?? snapshot.runId,
      taskId: progress.taskId ?? snapshot.taskId,
      invocationId: progress.invocationId ?? snapshot.invocationId,
      manifestRef: progress.manifestRef ?? snapshot.manifestRef,
      session: progress.session ?? snapshot.session,
      updatedAt: progress.updatedAt,
      progress: {
        phase: progress.phase,
        eventCount: progress.eventCount,
        textLength: progress.textLength,
        latestEvent: latestEvent ?? snapshot.progress?.latestEvent,
        lastActivityAt: progress.updatedAt
      }
    };
    const nowMs = Date.now();
    const force = progress.phase === "prepared" || progress.phase === "queued" || isSignificantProgressEvent(progress.event);
    if (force || nowMs - lastEmitAt >= 500) emit();
  };
}

export function registerCoreTools(pi: ExtensionAPI) {
  const registerPamTool = (tool: any) => {
    const execute = typeof tool.execute === "function"
      ? async (...args: any[]) => withPamToolServiceContext(args[4], async () => {
        const result = await tool.execute(...args);
        if (COMPLETION_REFRESH_TOOLS.has(tool.name)) await refreshPamCompletionCache(serviceContext(store())).catch(() => undefined);
        return result;
      })
      : tool.execute;
    pi.registerTool({ ...pamToolRenderers({ name: tool.name, label: tool.label ?? tool.name }), ...tool, execute });
  };
  registerPamTool({ name: "pam_agents", label: "PAM Agent Sessions", description: "List durable PAM agent session bindings/instances, not typed agent definitions.", parameters: Type.Object({}), async execute() { const agents = await listAgentsService(serviceContext(store())); return { content: [{ type: "text", text: agents.length ? agents.map((a: any) => `${a.agentId} role=${a.role} status=${a.status} session=${a.session?.sessionPath ?? a.session?.bindingStatus ?? "none"}`).join("\n") : "No PAM agent sessions." }], details: { agents } }; }, promptSnippet: "List durable PAM agent sessions/instances and their normal Pi session bindings. Do not use this to browse available typed agent definitions." });
  registerPamTool({ name: "pam_agent_show", label: "PAM Agent Show", description: "Show a durable PAM agent record.", parameters: Type.Object({ agentId: Type.String() }), async execute(_toolCallId, params) { const agent = await showAgentService(serviceContext(store()), (params as any).agentId); return { content: [{ type: "text", text: JSON.stringify(agent, null, 2) }], details: agent as any }; }, promptSnippet: "Show a PAM agent record by agentId." });
  registerPamTool({ name: "pam_reload_registry", label: "PAM Reload Registry", description: "Reload trusted-local typed TypeScript PAM agents, prompts, and policies.", parameters: Type.Object({ cwd: Type.Optional(Type.String()), globalRoot: Type.Optional(Type.String()), projectRoot: Type.Optional(Type.String()) }), async execute(_toolCallId, params) { const snapshot = await reloadTypedRegistryService(serviceContext(store()), params as any); return { content: [{ type: "text", text: `Registry reloaded: agents=${snapshot.agents.length} prompts=${snapshot.prompts.length} policies=${snapshot.policies.length} errors=${snapshot.errors.length}` }], details: snapshot as any }; }, promptSnippet: "Reload typed PAM TypeScript registry definitions." });
  registerPamTool({ name: "pam_list_agents", label: "PAM List Agent Definitions", description: "List role-neutral typed PAM agent definitions from the registry. Use only for explicit browsing, selection, or debugging; do not call before running a known agent.", parameters: Type.Object({}), async execute() { const agents = await listTypedRegistryAgentsService(serviceContext(store())); return { content: [{ type: "text", text: agents.length ? agents.map((a: any) => `${a.id} kind=${a.kind} status=${a.status}${a.metadata?.category ? ` category=${a.metadata.category}` : ""}${a.metadata?.cost ? ` cost=${a.metadata.cost}` : ""} revision=${a.currentRevisionId}`).join("\n") : "No typed PAM agent definitions." }], details: { agents } }; }, promptSnippet: "List typed PAM agent definitions from the registry only when browsing/selecting/debugging." });
  registerPamTool({ name: "pam_show_agent", label: "PAM Show Agent Definition", description: "Show a typed PAM agent definition summary by id.", parameters: Type.Object({ agentId: Type.String() }), async execute(_toolCallId, params) { const agent = await showTypedRegistryAgentService(serviceContext(store()), (params as any).agentId); return { content: [{ type: "text", text: JSON.stringify(agent, null, 2) }], details: agent as any }; }, promptSnippet: "Show a typed PAM agent definition by id when schema/default details are needed." });
  registerPamTool({ name: "pam_route_agents", label: "PAM Route Agents", description: "Return a compact cost/category/useWhen routing table for typed PAM agent selection.", parameters: Type.Object({}), async execute() { const agents = (await listTypedRegistryAgentsService(serviceContext(store()))).map((a: any) => ({ id: a.id, description: a.description, category: a.metadata?.category ?? "other", cost: a.metadata?.cost ?? "CHEAP", useWhen: a.metadata?.useWhen ?? [], avoidWhen: a.metadata?.avoidWhen ?? [], triggers: a.metadata?.triggers ?? [], defaults: a.defaults })); return { content: [{ type: "text", text: agents.length ? agents.map((a: any) => `${a.id} category=${a.category} cost=${a.cost} — ${a.description}`).join("\n") : "No typed PAM agent definitions." }], details: { agents } }; }, promptSnippet: "Use pam_route_agents to choose among typed PAM agents by cost, category, triggers, useWhen, and avoidWhen." });
  registerPamTool({ name: "pam_list_prompts", label: "PAM List Prompts", description: "List typed PAM prompt definitions from the registry.", parameters: Type.Object({}), async execute() { const prompts = await listTypedRegistryPromptsService(serviceContext(store())); return { content: [{ type: "text", text: prompts.length ? prompts.map((p: any) => `${p.id} tags=${p.tags?.join(",") ?? ""}`).join("\n") : "No typed PAM prompts." }], details: { prompts } }; }, promptSnippet: "List typed PAM prompts from the registry." });
  registerPamTool({ name: "pam_show_prompt", label: "PAM Show Prompt", description: "Show a typed PAM prompt registry record by id.", parameters: Type.Object({ promptId: Type.String() }), async execute(_toolCallId, params) { const prompt = await showTypedRegistryPromptService(serviceContext(store()), (params as any).promptId); return { content: [{ type: "text", text: JSON.stringify(prompt, null, 2) }], details: prompt as any }; }, promptSnippet: "Show a typed PAM prompt by id." });
  registerPamTool({ name: "pam_list_policies", label: "PAM List Policies", description: "List typed PAM policy definitions from the registry.", parameters: Type.Object({}), async execute() { const policies = await listTypedRegistryPoliciesService(serviceContext(store())); return { content: [{ type: "text", text: policies.length ? policies.map((p: any) => `${p.id} source=${p.sourcePath}`).join("\n") : "No typed PAM policies." }], details: { policies } }; }, promptSnippet: "List typed PAM policies from the registry." });
  registerPamTool({ name: "pam_show_policy", label: "PAM Show Policy", description: "Show a typed PAM policy definition by id.", parameters: Type.Object({ policyId: Type.String() }), async execute(_toolCallId, params) { const policy = await showTypedRegistryPolicyService(serviceContext(store()), (params as any).policyId); return { content: [{ type: "text", text: JSON.stringify(policy, null, 2) }], details: policy as any }; }, promptSnippet: "Show a typed PAM policy by id." });
  registerPamTool({ name: "pam_registry", label: "PAM Registry", description: "Role-neutral typed registry helper: reload/list/show/validate agents, prompts, and policies.", parameters: RegistryActionParams, async execute(_toolCallId, params: any) { const svc = serviceContext(store()); const action = params.action; const result = action === "reload" ? await reloadTypedRegistryService(svc, params) : action === "list-agents" ? await listTypedRegistryAgentsService(svc) : action === "route-agents" ? { agents: (await listTypedRegistryAgentsService(svc)).map((a: any) => ({ id: a.id, description: a.description, category: a.metadata?.category ?? "other", cost: a.metadata?.cost ?? "CHEAP", useWhen: a.metadata?.useWhen ?? [], avoidWhen: a.metadata?.avoidWhen ?? [], triggers: a.metadata?.triggers ?? [], defaults: a.defaults })) } : action === "show-agent" ? await showTypedRegistryAgentService(svc, params.id) : action === "list-prompts" ? await listTypedRegistryPromptsService(svc) : action === "show-prompt" ? await showTypedRegistryPromptService(svc, params.id) : action === "list-policies" ? await listTypedRegistryPoliciesService(svc) : action === "show-policy" ? await showTypedRegistryPolicyService(svc, params.id) : await validateTypedRegistryDefinitionService(svc, params.sourcePath); return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result as any }; }, promptSnippet: "Operate on the typed PAM registry without semantic roles. Use action=route-agents for a cost/category/useWhen routing table." });
  registerPamTool({ name: "pam_create_agent", label: "PAM Create Agent", description: "Create a draft typed TypeScript PAM agent revision. Drafts require approval before execution.", parameters: CreateAgentParams, async execute(_toolCallId, params) { const revision = await createAgentRevisionService(serviceContext(store()), params as any); return { content: [{ type: "text", text: `Draft agent revision created: ${revision.revisionId} agent=${revision.agentId}` }], details: revision as any }; }, promptSnippet: "Create explicit typed PAM agent definitions instead of generated prompt fragments." });
  registerPamTool({ name: "pam_edit_agent", label: "PAM Edit Agent", description: "Create a draft revision for an existing typed PAM agent. Drafts require approval before execution.", parameters: EditAgentParams, async execute(_toolCallId, params) { const revision = await editAgentRevisionService(serviceContext(store()), params as any); return { content: [{ type: "text", text: `Draft agent revision created: ${revision.revisionId} agent=${revision.agentId} mode=${revision.mode}` }], details: revision as any }; }, promptSnippet: "Edit explicit typed PAM agent definitions through revision drafts." });
  registerPamTool({ name: "pam_approve_agent_revision", label: "PAM Approve Agent Revision", description: "Approve and activate a typed PAM agent draft revision.", parameters: ApproveRevisionParams, async execute(_toolCallId, params) { const revision = await approveAgentRevisionService(serviceContext(store()), (params as any).revisionId); return { content: [{ type: "text", text: `Agent revision active: ${revision.revisionId} agent=${revision.agentId}` }], details: revision as any }; }, promptSnippet: "Approve typed PAM agent revisions before execution." });
  registerPamTool({
    name: "pam_run_typed",
    label: "PAM Run Typed Agent",
    description: "Run a typed PAM agent or composite with schema-validated structured input and schema-validated structured output.",
    parameters: TypedRunParams,
    async execute(_toolCallId, params: any) {
      const typedAgent = await showTypedRegistryAgentService(serviceContext(store()), params.agent);
      if (!typedAgent) throw new Error(`Unknown typed PAM agent definition: ${params.agent}. Run pam_reload_registry; use pam_list_agents only if you need to browse available definitions.`);
      let builder = createFlow({ store: store() }).call(params.agent, params.input, { context: params.context, artifacts: params.artifacts, timeoutMs: params.timeoutMs, model: params.model, mode: params.mode, policy: params.policy });
      if (params.timeoutMs) builder = builder.timeout(params.timeoutMs);
      if (params.policy) builder = builder.withPolicy(params.policy);
      const result = await builder.run();
      const output = result.output ?? result.raw.structuredOutput?.output;
      return { content: [{ type: "text", text: JSON.stringify({ agent: params.agent, status: result.status, output, invocationId: result.invocationId, runId: result.runId, taskId: result.taskId, error: result.error }, null, 2) }], details: { ...result, output } as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_run for normal structured single-target execution; use pam_run_typed only when you specifically need the granular typed path.",
    promptGuidelines: ["Input is validated against the agent input schema before dispatch.", "Model-backed agents must terminate via pam_final_output; missing or invalid structured output returns output_invalid instead of unstructured prose.", "Composite outputs are validated against the composite output schema."]
  });
  registerPamTool({ name: "pam_run_composite", label: "PAM Run Composite", description: "Run a first-class typed composite PAM agent through the flow runtime.", parameters: Type.Object({ agent: Type.String(), input: Type.Any(), policy: Type.Optional(Type.String()), timeoutMs: Type.Optional(Type.Number()) }), async execute(_toolCallId, params: any) { const builder = createFlow({ store: store() }).call(params.agent, params.input).timeout(params.timeoutMs ?? 600000); const result = params.policy ? await builder.withPolicy(params.policy).run() : await builder.run(); return { content: [{ type: "text", text: `Composite ${params.agent}: ${result.status} invocationId=${result.invocationId}` }], details: result as any }; }, promptSnippet: "Run first-class composite PAM agents with typed input/output." });
  registerPamTool({
    name: "pam_call_agent",
    label: "PAM Call Agent",
    description: "Call a durable PAM agent through SDK-backed normal Pi sessions. Records invocation/session/call-graph metadata and returns the final agent response directly.",
    parameters: CallAgentParams,
    prepareArguments(args: any) { return args?.timeout && !args.timeoutMs ? { ...args, timeoutMs: args.timeout } : args; },
    async execute(_toolCallId, params, _signal, onUpdate) {
      const result = await callAgentService(serviceContext(store()), params as any, { onProgress: createAgentCallProgressUpdater(params, onUpdate) });
      return { content: [{ type: "text", text: conciseAgentResponse(result) }], details: result };
    },
    promptSnippet: "Use pam_call_agent to call durable PAM agents and receive the final response directly with invocation/session metadata.",
    promptGuidelines: ["Prefer compact pam_run for normal single-target calls; use pam_call_agent only when granular durable normal-session behavior is required.", "Default behavior is a fresh invocation/session (target=new); set target=reuse only when the user explicitly wants continuity with an existing durable session.", "For scout/fan-out/investigation workflows, keep target=new.", "target=fork and queuePolicy=enqueue are explicitly deferred; use pam_send_message for asynchronous communication."]
  });
  registerPamTool({
    name: "pam_spawn_agent",
    label: "PAM Spawn Agent",
    description: "Start a PAM agent invocation through the PAM executor and return a durable background handle immediately.",
    parameters: SpawnAgentParams,
    prepareArguments(args: any) { return args?.timeout && !args.timeoutMs ? { ...args, timeoutMs: args.timeout } : args; },
    async execute(_toolCallId, params) {
      const result = await spawnAgentService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: `${result.summary}\nbackgroundId=${result.backgroundId} invocationId=${result.invocationId} runId=${result.runId} taskId=${result.taskId} status=${result.status}` }], details: result as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_run execution=background for normal background starts; use pam_spawn_agent when you need the granular spawn path.",
    promptGuidelines: ["pam_spawn_agent returns after the background invocation is accepted; use pam_agent_status or pam_await_agent for the final output.", "Use pam_call_agent when the caller needs the child final response directly.", "target=fork remains explicitly deferred."]
  });
  registerPamTool({
    name: "pam_agent_status",
    label: "PAM Agent Status",
    description: "Inspect a spawned PAM background invocation by backgroundId, invocationId, or runId.",
    parameters: AgentStatusParams,
    async execute(_toolCallId, params) {
      const result = await agentStatusService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: `${result.summary}\nbackgroundId=${result.backgroundId} invocationId=${result.invocationId} runId=${result.runId} taskId=${result.taskId}${result.finalResponse ? `\n${result.finalResponse}` : ""}` }], details: result as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs for normal background status; use this granular status tool by backgroundId, invocationId, or runId when needed.",
    promptGuidelines: ["Use pam_agent_status after pam_spawn_agent when you need durable state without blocking until completion."]
  });
  registerPamTool({
    name: "pam_await_agent",
    label: "PAM Await Agent",
    description: "Wait for a spawned PAM background invocation to reach a terminal status and return its final result when available.",
    parameters: AwaitAgentParams,
    async execute(_toolCallId, params) {
      const result = await awaitAgentService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: result.result?.finalResponse || `${result.summary}\nbackgroundId=${result.backgroundId} invocationId=${result.invocationId} runId=${result.runId} taskId=${result.taskId} status=${result.status}` }], details: result as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs action=await for normal background waits; use this granular await tool when needed.",
    promptGuidelines: ["Use pam_await_agent to synchronize after pam_spawn_agent.", "On timeout, the background invocation is not mutated; inspect or await again later."]
  });
  registerPamTool({
    name: "pam_interrupt_agent",
    label: "PAM Interrupt Agent",
    description: "Interrupt or cancel an active PAM background invocation.",
    parameters: InterruptAgentParams,
    async execute(_toolCallId, params) {
      const result = await interruptAgentService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: `${result.summary}\nbackgroundId=${result.backgroundId} invocationId=${result.invocationId} runId=${result.runId} taskId=${result.taskId} status=${result.status}` }], details: result as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs action=interrupt for normal background interruption; use this granular interrupt tool when needed.",
    promptGuidelines: ["Daemon-backed live workers route soft interrupts to the active session worker when available; detached fallback records interrupt intent.", "Hard interrupt cancels durable records and, for detached fallback runners, sends SIGTERM when a runner pid is available."]
  });
  registerPamTool({
    name: "pam_resume_agent",
    label: "PAM Resume Agent",
    description: "Resume a previous PAM child session by reopening its stored normal Pi session path and sending a blocking follow-up.",
    parameters: ResumeAgentParams,
    async execute(_toolCallId, params) {
      const result = await resumeAgentService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: result.finalResponse || `${result.summary}\ninvocationId=${result.invocationId} resumedFrom=${result.resumedFromInvocationId}` }], details: result as any };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs action=resume for normal follow-up; use this granular resume tool when needed.",
    promptGuidelines: ["Daemon-backed live workers can route followUp/steer to the active session worker when available.", "Detached fallback resume is blocking and requires a stored sessionPath; mode=new-invocation remains available for a fresh linked call."]
  });
  registerPamTool({
    name: "pam_run_agent",
    label: "PAM Run Agent",
    description: "PAM-native SDK-backed delegated agent dispatch. Records durable run/task/status/evidence/report data through normal Pi sessions.",
    parameters: RunAgentParams,
    prepareArguments(args: any) { return args?.timeout && !args.timeoutMs ? { ...args, timeoutMs: args.timeout } : args; },
    async execute(_toolCallId, params) {
      const result = await runAgentService(serviceContext(store()), params as any);
      return { content: [{ type: "text", text: `${result.summary}\nrunId=${result.runId} taskId=${result.taskId} status=${result.status}` }], details: result };
    },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_run for normal single-target delegated dispatch; this exposes the PAM-native run/task-shaped path.",
    promptGuidelines: ["Use pam_run for normal single-call work; pam_run_agent remains a granular PAM-native run/task-shaped convenience wrapper."]
  });
  registerPamTool({
    name: "pam_send_message",
    label: "PAM Send Message",
    description: "Send a durable message to a PAM agent inbox.",
    parameters: SendMessageParams,
    async execute(_toolCallId, params) { const result = await sendMessageService(serviceContext(store()), params as any); return { content: [{ type: "text", text: `Message sent: ${result.messageId} -> ${result.toAgentId}` }], details: result as any }; },
    promptSnippet: "Send durable messages between PAM agents.",
    promptGuidelines: ["Use pam_send_message for asynchronous agent communication; use pam_call_agent for immediate response calls."]
  });
  registerPamTool({ name: "pam_read_message", label: "PAM Read Message", description: "Read and mark a PAM message as read.", parameters: Type.Object({ messageId: Type.String() }), async execute(_toolCallId, params) { const result = await readMessageService(serviceContext(store()), (params as any).messageId); return { content: [{ type: "text", text: result.body ?? `Message read: ${result.messageId}` }], details: result as any }; }, promptSnippet: "Read a durable PAM message by id." });
  registerPamTool({ name: "pam_ack_message", label: "PAM Ack Message", description: "Acknowledge a PAM message.", parameters: Type.Object({ messageId: Type.String() }), async execute(_toolCallId, params) { const result = await ackMessageService(serviceContext(store()), (params as any).messageId); return { content: [{ type: "text", text: `Message acknowledged: ${result.messageId}` }], details: result as any }; }, promptSnippet: "Acknowledge a durable PAM message by id." });
  registerPamTool({
    name: "pam_run_parallel",
    label: "PAM Run Parallel",
    description: "Run multiple PAM-native agent tasks with bounded concurrency, durable evidence refs, and artifact-safe report links.",
    parameters: ParallelParams,
    async execute(_toolCallId, params) { const result = await runParallelService(serviceContext(store()), params as any); return { content: [{ type: "text", text: result.summary }], details: result }; },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_scratchpad for ad hoc multi-agent fan-out; prefer compact pam_flow for reusable/generated orchestration; this runs multiple PAM agents in parallel with durable evidence and report artifacts.",
    promptGuidelines: ["Use pam_scratchpad for one-off parallel orchestration and pam_flow when the flow should be generated or promoted; use pam_run_parallel only for granular independent PAM agent fan-out control."]
  });
  registerPamTool({
    name: "pam_chain_agents",
    label: "PAM Chain Agents",
    description: "Run an ordered PAM-native agent chain with bounded context handoff, max-iteration policy, evidence refs, and artifact-safe reports.",
    parameters: ChainParams,
    async execute(_toolCallId, params) { const result = await chainAgentsService(serviceContext(store()), params as any); return { content: [{ type: "text", text: result.summary }], details: result }; },
    promptSnippet: "Advanced/exact-control tool: prefer compact pam_scratchpad for ad hoc ordered multi-step orchestration; prefer compact pam_flow for reusable/generated workflows; this chains PAM agents with bounded context and durable evidence refs.",
    promptGuidelines: ["Use pam_scratchpad for one-off scout→worker→validator or planner→worker chains and pam_flow when generating/promoting a workflow; use pam_chain_agents only when granular chain controls are required."]
  });
  registerPamTool({ name: "pam_status", label: "PAM Status", description: "Return native PAM status, queue, and run counts.", parameters: Type.Object({ includeEvents: Type.Optional(Type.Boolean()) }), async execute(_id, params) { const svc = serviceContext(store()); const result = { status: await statusService(svc), recentEvents: params.includeEvents ? await tailEventsService(svc, 10) : undefined }; return { content: [{ type: "text", text: `PAM status: agents=${result.status.agents} runs=${result.status.runs} queued=${result.status.queued} running=${result.status.running}` }], details: result }; }, promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs for normal background/job status and /pam status for human global status; this returns native status counts.", promptGuidelines: ["Use pam_jobs action=list/status for normal LLM job inspection; use pam_status only for low-level native state counts."] });
  registerPamTool({ name: "pam_queue", label: "PAM Queue", description: "List queued PAM tasks.", parameters: Type.Object({}), async execute() { const result = await queueListService(serviceContext(store())); return { content: [{ type: "text", text: result.length ? result.map((t: any) => `${t.taskId} ${t.agentId} ${t.status}`).join("\n") : "PAM queue is empty." }], details: { tasks: result } }; }, promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs action=list for normal queue/background inspection; this lists raw queued PAM tasks.", promptGuidelines: ["Use pam_jobs for normal queue and background state; use pam_queue only for raw pending task debugging."] });
  registerPamTool({ name: "pam_run_show", label: "PAM Run Show", description: "Show a PAM run projection by runId.", parameters: Type.Object({ runId: Type.String(), live: Type.Optional(Type.Boolean()) }), async execute(_id, params) { const result = await showRunService(serviceContext(store()), params.runId, params.live); return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result as any }; }, promptSnippet: "Advanced/exact-control tool: prefer compact pam_jobs status or /pam inspect for normal run status; this shows a durable PAM run projection by runId.", promptGuidelines: ["Use /pam inspect run:<id> for human debugging and pam_jobs for compact job status; use pam_run_show only when raw projection details are required."] });
  registerPamTool({ name: "pam_dispatch_task", label: "PAM Dispatch Task", description: "Dispatch one queued PAM task through the SDK backend.", parameters: Type.Object({ taskId: Type.Optional(Type.String()), dryRun: Type.Optional(Type.Boolean()), timeoutMs: Type.Optional(Type.Number()) }), async execute(_id, params) { const result = await dispatchService(serviceContext(store()), params as any); const summary = result as any; return { content: [{ type: "text", text: `Dispatch ${summary.status ?? summary.exitCode ?? "complete"}: ${summary.summary ?? summary.outputRef ?? "complete"}` }], details: result as any }; }, promptSnippet: "Advanced queue-control tool: prefer pam_run/pam_flow for normal work; use pam_dispatch_task only to dispatch an already queued PAM task through the SDK backend.", promptGuidelines: ["Use pam_dispatch_task for explicit queue-backed SDK dispatch, not for normal agent execution."] });
}
