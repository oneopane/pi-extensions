import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EffectivePolicy } from "../../types";
import { PAM_FINAL_OUTPUT_TOOL } from "../../structuredOutput";
import type { AgentRecord, ExecutionPolicy, InvocationManifest, InvocationManifestRef, MeshTask, PamRunAgentRequest, ReplayInputSnapshot, StructuredOutputConfig, TypedDefinitionSummary } from "../../types";
import { MeshStore, now, sha256Text } from "../../store";

function stableStringify(value: unknown): string {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`).join(",")}}`;
}
function hashJson(value: unknown): string { return sha256Text(stableStringify(value)); }
function modelParts(model?: string): { modelProvider?: string; modelId?: string } {
  if (!model) return {};
  const [provider, ...rest] = model.split("/");
  return rest.length ? { modelProvider: provider, modelId: rest.join("/") } : { modelId: model };
}
function renderedPolicy(policy: ExecutionPolicy): ExecutionPolicy { return { dispatchBackend: "sdk", extensions: "normal", tools: "normal", ...(policy ?? {}) }; }
function definitionFor(agent: AgentRecord | undefined, typed?: TypedDefinitionSummary): { revisionId: string; agentDefinitionHash: string } {
  if (typed) return { revisionId: typed.currentRevisionId, agentDefinitionHash: typed.sourceHash };
  if (!agent || agent.agentId.startsWith("pam-unknown-agent-")) throw new Error(`No typed agent definition is registered for ${agent?.agentId ?? "unknown"}`);
  return {
    revisionId: `runtime-agent:${agent.agentId}`,
    agentDefinitionHash: hashJson({ agentId: agent.agentId, role: agent.role, systemPrompt: agent.systemPrompt, executionPolicy: agent.executionPolicy, model: agent.model })
  };
}
async function writeReplayInputSnapshot(store: MeshStore, args: CreateInvocationManifestArgs, prompt: string, manifestIdentity: { revisionId: string; policyId: string; modelProvider?: string; modelId?: string }): Promise<InvocationManifestRef> {
  const request = args.request as PamRunAgentRequest & { input?: unknown; typedInput?: unknown; compositeInput?: unknown; compositeDefinition?: unknown };
  const typedInput = request.typedInput ?? request.input;
  const compositeInput = request.compositeInput;
  const replayMode: ReplayInputSnapshot["replayMode"] = compositeInput !== undefined ? "composite-input" : typedInput !== undefined ? "typed-input" : "rendered-prompt";
  const snapshot: ReplayInputSnapshot = {
    schemaVersion: "1.0.0",
    artifactType: "pamReplayInput",
    invocationId: args.invocationId,
    runId: args.task.runId,
    taskId: args.task.taskId,
    agentId: args.agent?.agentId ?? args.request.agent,
    requestedAgentId: args.request.agent,
    revisionId: manifestIdentity.revisionId,
    replayMode,
    request: {
      agent: args.request.agent,
      task: args.request.task,
      cwd: args.request.cwd,
      context: args.request.context,
      mode: args.request.mode,
      timeout: args.request.timeout,
      timeoutMs: args.request.timeoutMs,
      artifacts: args.request.artifacts,
      model: args.request.model,
      policy: args.request.policy
    },
    typedInput: typedInput as any,
    compositeInput: compositeInput as any,
    prompt,
    renderedPrompt: prompt,
    attachmentIds: args.task.attachmentIds,
    policyId: manifestIdentity.policyId,
    modelId: manifestIdentity.modelId,
    modelProvider: manifestIdentity.modelProvider,
    context: args.request.context,
    artifactRefs: args.task.attachmentIds?.map(attachmentId => ({ attachmentId })) as any,
    redactionPolicy: "PAM-REPLAY-INPUT-0",
    redactionMetadata: { policy: "PAM-REPLAY-INPUT-0", redactedFields: [] },
    createdAt: now()
  };
  const text = `${JSON.stringify(snapshot, null, 2)}\n`;
  const dir = join(store.invocationsDir, "replay-inputs");
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${args.invocationId}.json`);
  await writeFile(path, text, { mode: 0o600 });
  return { path, sha256: sha256Text(text), redactionPolicy: "PAM-REPLAY-INPUT-0" };
}

export interface CreateInvocationManifestArgs {
  invocationId: string;
  request: PamRunAgentRequest;
  task: MeshTask;
  agent?: AgentRecord;
  executionPolicy?: ExecutionPolicy;
  resolvedPolicy?: EffectivePolicy;
  includeFinalOutputTool?: boolean;
}

export async function createInvocationManifest(store: MeshStore, args: CreateInvocationManifestArgs): Promise<InvocationManifest> {
  const state = await store.load();
  const typed = state.typedRegistry?.agents?.[args.request.agent] ?? state.typedRegistry?.agents?.[args.agent?.agentId ?? ""];
  const policyRenderedConfig = args.resolvedPolicy?.manifestSnapshot ?? renderedPolicy({ ...(args.agent?.executionPolicy ?? {}), ...(args.executionPolicy ?? {}) });
  const baseTools = args.resolvedPolicy?.availableTools ?? [];
  const requestStructuredOutput = (args.request as PamRunAgentRequest & { structuredOutput?: StructuredOutputConfig }).structuredOutput;
  const includeTypedFinalOutputTool = (args.includeFinalOutputTool ?? true) && typed?.kind === "agent";
  const includeFinalOutputTool = Boolean(requestStructuredOutput) || Boolean(includeTypedFinalOutputTool);
  const tools = includeFinalOutputTool ? [...baseTools, PAM_FINAL_OUTPUT_TOOL].sort() : baseTools;
  const renderedSystemPrompt = await store.writePromptSnapshot("agent-system", args.invocationId, args.agent?.systemPrompt ?? "");
  const renderedTaskPrompt = await store.writePromptSnapshot("task", args.invocationId, args.task.prompt);
  const modelConfig = { requestedModel: args.request.model, agentModel: args.agent?.model, effectiveModel: args.request.model ?? args.agent?.model, thinkingLevel: typed?.defaults?.thinkingLevel };
  const model = modelParts(modelConfig.effectiveModel);
  const definition = definitionFor(args.agent, typed);
  const policyId = args.resolvedPolicy?.policyId ?? typed?.defaults?.policy ?? (typeof policyRenderedConfig === "object" && policyRenderedConfig && !Array.isArray(policyRenderedConfig) && typeof (policyRenderedConfig as Record<string, unknown>).policyId === "string" ? (policyRenderedConfig as Record<string, unknown>).policyId as string : undefined) ?? (typeof policyRenderedConfig === "object" && policyRenderedConfig && !Array.isArray(policyRenderedConfig) && (policyRenderedConfig as Record<string, unknown>).readOnly ? "read-only" : "default");
  const replayInputRef = await writeReplayInputSnapshot(store, args, args.task.prompt, { revisionId: definition.revisionId, policyId, modelProvider: model.modelProvider, modelId: model.modelId });
  const manifest: InvocationManifest = {
    invocationId: args.invocationId,
    runId: args.task.runId,
    taskId: args.task.taskId,
    agentId: args.agent?.agentId ?? args.request.agent,
    requestedAgentId: args.request.agent,
    revisionId: definition.revisionId,
    agentDefinitionHash: definition.agentDefinitionHash,
    renderedSystemPrompt,
    renderedTaskPrompt,
    promptFragmentRefs: [],
    promptFragmentHashes: {},
    availableTools: tools,
    toolSchemasHash: hashJson({ tools, policyEnforcementSnapshot: policyRenderedConfig }),
    toolPromptSnippetsHash: hashJson(tools),
    policyId,
    policyHash: args.resolvedPolicy?.policyHash ?? hashJson(policyRenderedConfig),
    policyRenderedConfig: policyRenderedConfig as any,
    policyEnforcementSnapshot: policyRenderedConfig as any,
    modelConfig: modelConfig as any,
    modelProvider: model.modelProvider,
    modelId: model.modelId,
    inputHash: hashJson({ task: args.request.task, context: args.request.context, artifacts: args.request.artifacts ?? [], cwd: args.request.cwd, model: args.request.model }),
    replayInputRef,
    createdAt: now()
  };
  await mkdir(store.invocationManifestsDir, { recursive: true });
  const path = join(store.invocationManifestsDir, `${args.invocationId}.json`);
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  const ref: InvocationManifestRef = { path, sha256: sha256Text(JSON.stringify(manifest, null, 2) + "\n") };
  await store.record("pam.invocation_manifest.created", [{ invocationId: args.invocationId, taskId: args.task.taskId, manifestRef: ref, policyId: manifest.policyId, modelId: manifest.modelId, availableTools: manifest.availableTools }], { runId: args.task.runId, inputs: [{ invocationId: args.invocationId, taskId: args.task.taskId }], causality: { runId: args.task.runId, taskId: args.task.taskId } });
  return { ...manifest, manifestRef: ref };
}
