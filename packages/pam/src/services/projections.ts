import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import { manifestReplayEligibilityService } from "./manifests";
import { builtinPolicies } from "../sdk/policy";
import type { ServiceContext } from "./context";
import { executionLogForContext } from "./context";
import type {
  AgentInvocation,
  AgentRecord,
  ArtifactLink,
  AttentionItem,
  FlowGraphRecord,
  InvocationManifest,
  MeshEvent,
  MeshRun,
  MeshState,
  MeshTask,
  TypedAgentRevisionRecord,
  TypedDefinitionSummary,
  TypedPolicyRecord
} from "../types";
import type { PamObjectAction, PamObjectProjection, PamObjectRef, PamObjectType, PamRelationEdge, TimelineEvent } from "../core/objects";
import { formatPamObjectRef, parsePamObjectRef, refEquals } from "../core/objects";
import { MeshStoreExecutionLog, buildDurableExecutionIndex, deriveBudgetAttentionCandidates, type AgentSessionBindingProjection, type BudgetLedgerProjection, type CheckpointProjection, type ContextHandleProjection, type DurableExecutionIndex, type NodeRunProjection, type ObservationEnvelopeProjection, type PamExecutionEvent, type ProgramRunProjection } from "../kernel";
import { projectPamWorklist, projectRlmWorkspace } from "../std";
import { listProgramsService, showProgramService } from "./programs";

function severityForStatus(status?: string): PamObjectProjection["severity"] {
  if (!status) return undefined;
  if (["failed", "blocked", "output_invalid"].includes(status)) return "error";
  if (["running", "open", "queued", "draft", "acknowledged"].includes(status)) return "warn";
  if (["critical"].includes(status)) return "critical";
  return "info";
}

function section(title: string, kind: NonNullable<PamObjectProjection["sections"]>[number]["kind"], content: unknown) {
  return { title, kind, content };
}

function eventsForRef(events: MeshEvent[], ref: PamObjectRef): MeshEvent[] {
  return events.filter(event => eventRefs(event).some(candidate => refEquals(candidate, ref)));
}

function action(kind: PamObjectAction["kind"], label: string, target: PamObjectRef, options: Partial<PamObjectAction> = {}): PamObjectAction {
  return { actionId: `${kind}:${formatPamObjectRef(target)}`, kind, label, target, enabled: true, risk: "safe", ...options };
}

async function loadRecentEvents(ctx: ServiceContext, n = 250): Promise<MeshEvent[]> {
  const text = await readFile(ctx.store.eventsPath, "utf8").catch(() => "");
  return text.trim().split("\n").filter(Boolean).slice(-n).map(line => JSON.parse(line));
}

async function loadManifest(ctx: ServiceContext, invocationId: string): Promise<InvocationManifest | undefined> {
  const path = join(ctx.store.invocationManifestsDir, `${invocationId}.json`);
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (!text) return undefined;
  return JSON.parse(text) as InvocationManifest;
}

async function replayableManifestIdForRun(ctx: ServiceContext, state: MeshState, runId: string): Promise<string | undefined> {
  for (const invocation of Object.values(state.invocations ?? {}).filter(invocation => invocation.runId === runId)) {
    const manifest = await loadManifest(ctx, invocation.invocationId);
    if (manifest?.replayInputRef) return invocation.invocationId;
  }
  return undefined;
}

function eventRefs(event: MeshEvent): PamObjectRef[] {
  const refs: PamObjectRef[] = [];
  const runId = event.causality?.runId ?? event.runId;
  if (runId) refs.push({ type: "run", id: runId });
  if (event.causality?.taskId) refs.push({ type: "task", id: event.causality.taskId });
  for (const output of event.outputs ?? []) {
    const o = output && typeof output === "object" ? output as Record<string, unknown> : {};
    if (typeof o.invocationId === "string") refs.push({ type: "invocation", id: o.invocationId });
    if (typeof o.manifestId === "string") refs.push({ type: "manifest", id: o.manifestId });
    if (typeof o.artifactId === "string") refs.push({ type: "artifact", id: o.artifactId });
    const causality = objectRecord(o.causality);
    const payload = objectRecord(o.payload);
    const programRunId = typeof causality.programRunId === "string" ? causality.programRunId : typeof payload.programRunId === "string" ? payload.programRunId : undefined;
    const nodeRunId = typeof causality.nodeRunId === "string" ? causality.nodeRunId : typeof payload.nodeRunId === "string" ? payload.nodeRunId : undefined;
    if (programRunId) refs.push({ type: "programRun", id: programRunId });
    if (nodeRunId) refs.push({ type: "nodeRun", id: nodeRunId });
    for (const [key, type] of [["checkpointId", "checkpoint"], ["ledgerId", "budgetLedger"], ["handleId", "contextHandle"], ["observationId", "observation"], ["bindingId", "agentSessionBinding"]] as const) {
      const id = typeof payload[key] === "string" ? payload[key] : undefined;
      if (id) refs.push({ type, id } as PamObjectRef);
    }
  }
  return refs.filter((ref, index, all) => all.findIndex(other => refEquals(other, ref)) === index);
}

function timelineSeverity(eventType: string): TimelineEvent["severity"] {
  return eventType.includes("failed") || eventType.includes("blocked") ? "error" : eventType.includes("warn") ? "warn" : "info";
}

function timelineFromEvents(events: MeshEvent[], ref: PamObjectRef): TimelineEvent[] {
  return events.filter(event => eventRefs(event).some(r => refEquals(r, ref))).map(event => ({
    id: event.eventId,
    timestamp: event.generatedAt,
    label: event.eventType,
    eventType: event.eventType,
    severity: timelineSeverity(event.eventType),
    refs: eventRefs(event),
    details: { actor: event.actor, causality: event.causality }
  })).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

function baseActions(ref: PamObjectRef): PamObjectAction[] {
  return [
    action("inspect", "Inspect", ref),
    action("open-timeline", "Open timeline", ref),
    action("open-lineage", "Open lineage", ref)
  ];
}

const DURABLE_OBJECT_TYPES: ReadonlySet<PamObjectType> = new Set([
  "programRun",
  "nodeRun",
  "checkpoint",
  "budgetLedger",
  "contextHandle",
  "observation",
  "agentSessionBinding",

]);

function isDurableObjectType(type: PamObjectType): boolean { return DURABLE_OBJECT_TYPES.has(type); }
function isTerminalProgramRun(status?: string): boolean { return status === "succeeded" || status === "failed" || status === "cancelled" || status === "exhausted"; }
function isTerminalNodeRun(status?: string): boolean { return status === "succeeded" || status === "failed" || status === "cancelled"; }

async function loadDurableIndex(ctx: ServiceContext): Promise<DurableExecutionIndex> {
  return buildDurableExecutionIndex(await executionLogForContext(ctx).read({ branch: ctx.branch ?? "active", eventTypePrefix: "pam." }));
}

export async function derivePamObjectActions(ctx: ServiceContext, ref: PamObjectRef): Promise<PamObjectAction[]> {
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const actions = baseActions(ref);

  if (ref.type === "run") {
    const run = state.runs[ref.id];
    const invocations = Object.values(state.invocations ?? {}).filter(inv => inv.runId === ref.id);
    const hasTopology = invocations.length > 0 || Object.values(state.flowGraphs ?? {}).some(g => g.nodes.some(n => n.runId === ref.id || invocations.some(inv => inv.invocationId === n.invocationId)));
    const replayableManifestId = run ? await replayableManifestIdForRun(ctx, state, ref.id) : undefined;
    actions.push(action("audit", "Audit run", ref, { enabled: Boolean(run), reasonDisabled: run ? undefined : "Run not found" }));
    actions.push(action("open-topology", "Open topology", ref, { enabled: hasTopology, reasonDisabled: hasTopology ? undefined : "No invocations or flow graph available" }));
    actions.push(action("rerun", "Rerun from replay input", ref, { enabled: Boolean(replayableManifestId), risk: "review", requiresConfirmation: true, reasonDisabled: replayableManifestId ? undefined : "No replayable manifest exists in this run", metadata: { manifestId: replayableManifestId } }));
  }

  if (ref.type === "task") {
    const task = state.tasks[ref.id];
    const invocation = Object.values(state.invocations ?? {}).find(inv => inv.taskId === ref.id && inv.status === "failed");
    const manifest = invocation ? await loadManifest(ctx, invocation.invocationId) : undefined;
    actions.push(action("retry", invocation ? "Retry failed invocation" : "Retry task", invocation ? { type: "invocation", id: invocation.invocationId } : ref, { enabled: Boolean(task && task.status === "failed" && invocation && manifest?.replayInputRef), risk: "review", requiresConfirmation: true, reasonDisabled: task?.status !== "failed" ? "Task has not failed" : invocation ? "Replay input is not available" : "No failed invocation recorded for task" }));
  }

  if (ref.type === "invocation") {
    const invocation = state.invocations?.[ref.id];
    const manifest = await loadManifest(ctx, ref.id);
    actions.push(action("open-manifest", "Open manifest", { type: "manifest", id: ref.id }, { enabled: Boolean(invocation?.manifestRef || manifest), reasonDisabled: invocation?.manifestRef || manifest ? undefined : "No manifest recorded" }));
    actions.push(action("explain-policy", "Explain policy", ref, { enabled: Boolean(manifest?.policyId), reasonDisabled: manifest?.policyId ? undefined : "No manifest policy snapshot recorded" }));
    actions.push(action("retry", "Retry", ref, { enabled: invocation?.status === "failed" && Boolean((manifest as any)?.replayInputRef), risk: "review", requiresConfirmation: true, reasonDisabled: invocation?.status === "failed" ? "Replay input is not available" : "Invocation has not failed" }));
    actions.push(action("open-session", "Show session path", ref, { enabled: Boolean(invocation?.session?.interactable && invocation.session.sessionPath), reasonDisabled: "No interactable session path recorded", metadata: { sessionPath: invocation?.session?.sessionPath } }));
  }

  if (ref.type === "manifest") {
    const manifest = await loadManifest(ctx, ref.id);
    const eligibility = manifest ? await manifestReplayEligibilityService(ctx, ref.id).catch(error => ({ replayable: false, reason: error instanceof Error ? error.message : String(error) })) : { replayable: false, reason: "Manifest not found" };
    actions.push(action("replay", "Replay manifest", ref, { enabled: eligibility.replayable, risk: "review", requiresConfirmation: true, reasonDisabled: eligibility.replayable ? undefined : eligibility.reason }));
    actions.push(action("diff", "Diff manifest", ref, { enabled: false, reasonDisabled: "Select another manifest to diff" }));
    actions.push(action("explain-policy", "Explain policy", ref, { enabled: Boolean(manifest?.policyId), reasonDisabled: manifest?.policyId ? undefined : "No policy snapshot recorded" }));
  }

  if (ref.type === "agent") {
    const durable = state.agents[ref.id];
    const typed = state.typedRegistry?.agents?.[ref.id];
    const drafts = Object.values(state.typedAgentRevisions ?? {}).filter(revision => revision.agentId === ref.id && revision.status === "draft");
    actions.push(action("run-agent", "Run agent", ref, { enabled: Boolean(durable || typed), reasonDisabled: durable || typed ? undefined : "Agent not found", metadata: { command: `/pam run ${ref.id}` } }));
    actions.push(action("show-revisions", "Show revisions", ref, { enabled: Object.values(state.typedAgentRevisions ?? {}).some(revision => revision.agentId === ref.id), reasonDisabled: "No revisions recorded" }));
    actions.push(action("open-source", "Open source", ref, { enabled: Boolean(typed?.sourcePath), reasonDisabled: typed?.sourcePath ? undefined : "No source path recorded", metadata: { sourcePath: typed?.sourcePath } }));
    for (const draft of drafts.slice(0, 3)) actions.push(action("approve", `Approve draft ${draft.revisionId}`, { type: "revision", id: draft.revisionId }, { risk: "review", requiresConfirmation: true }));
  }

  if (ref.type === "revision") {
    const revision = state.typedAgentRevisions?.[ref.id];
    actions.push(action("approve", "Approve revision", ref, { enabled: revision?.status === "draft", reasonDisabled: revision ? `Revision status is ${revision.status}` : "Revision not found", risk: "review", requiresConfirmation: true }));
    actions.push(action("diff", "Diff with previous", ref, { enabled: Boolean(revision?.previousRevisionId), reasonDisabled: "No previous revision recorded" }));
  }

  if (ref.type === "policy") actions.push(action("explain-policy", "Explain usage", ref));

  if (ref.type === "artifact") {
    const artifact = state.artifacts[ref.id];
    const path = artifact?.path ?? "";
    const isJsonYaml = /\.(json|ya?ml)$/i.test(path) || /json|yaml/i.test(artifact?.mimeType ?? "");
    const isAuditArtifact = /audit|report/i.test(artifact?.artifactType ?? "") || /audit|report/i.test(path);
    actions.push(action("open-artifact", "Open artifact metadata", ref, { enabled: Boolean(artifact), reasonDisabled: artifact ? undefined : "Artifact not found" }));
    actions.push(action("validate-schema", "Validate schema", ref, { enabled: Boolean(artifact && isJsonYaml), reasonDisabled: artifact ? "Only JSON/YAML artifacts can be schema-validated here" : "Artifact not found" }));
    actions.push(action("audit", "Audit artifact", ref, { enabled: Boolean(artifact && isAuditArtifact), reasonDisabled: artifact ? "Artifact audit is deferred unless this is a report/audit artifact" : "Artifact not found" }));
  }

  if (ref.type === "program") {
    const program = await showProgramService(ctx, ref.id);
    actions.push(action("run-program", "Run program", ref, { enabled: Boolean(program), reasonDisabled: program ? undefined : "Program not found", metadata: { command: `/pam run program ${ref.id}` } }));
  }

  if (ref.type === "flowGraph") {
    const graph = state.flowGraphs?.[ref.id];
    const relatedRunId = graph?.nodes.find(node => node.runId)?.runId;
    const failed = graph?.nodes.find(node => ["failed", "blocked", "output_invalid"].includes(node.status ?? "") && (node.invocationId || node.runId));
    actions.push(action("open-topology", "Open topology", ref, { enabled: Boolean(graph), reasonDisabled: graph ? undefined : "Flow graph not found" }));
    actions.push(action("open-related-run", "Open related run", relatedRunId ? { type: "run", id: relatedRunId } : ref, { enabled: Boolean(relatedRunId), reasonDisabled: "No related run recorded" }));
    actions.push(action("open-failed-node", "Open failed/blocked node", failed?.invocationId ? { type: "invocation", id: failed.invocationId } : failed?.runId ? { type: "run", id: failed.runId } : ref, { enabled: Boolean(failed), reasonDisabled: "No failed or blocked node recorded" }));
  }

  if (ref.type === "attentionItem") {
    const item = state.attentionItems?.[ref.id];
    const open = item?.status === "open" || item?.status === "acknowledged";
    const affected = item?.objectRefs[0];
    actions.push(action("inspect-affected-object", "Inspect affected object", affected ?? ref, { enabled: Boolean(affected), reasonDisabled: "No affected object recorded" }));
    actions.push(action("acknowledge", "Acknowledge", ref, { enabled: item?.status === "open", reasonDisabled: item ? `Attention item is ${item.status}` : "Attention item not found" }));
    actions.push(action("resolve-attention", "Resolve", ref, { enabled: open, reasonDisabled: item ? `Attention item is ${item.status}` : "Attention item not found" }));
  }

  if (isDurableObjectType(ref.type)) {
    const durable = await loadDurableIndex(ctx);
    if (ref.type === "programRun") {
      const run = durable.programRunsById.get(ref.id);
      const terminal = isTerminalProgramRun(run?.status);
      actions.push(action("open-topology", "Open topology", ref, { enabled: Boolean(run && run.nodeRunIds.length), reasonDisabled: run ? "No node runs recorded" : "ProgramRun not found" }));
      actions.push(action("checkpoint-program-run", "Create checkpoint", ref, { enabled: Boolean(run && !terminal), reasonDisabled: run ? `ProgramRun is ${run.status}` : "ProgramRun not found", risk: "safe" }));
      actions.push(action("pause-program-run", "Pause", ref, { enabled: run?.status === "running", reasonDisabled: run ? `ProgramRun is ${run.status}` : "ProgramRun not found", risk: "review", requiresConfirmation: true }));
      actions.push(action("resume-program-run", "Mark resumed (event-only)", ref, { enabled: run?.status === "paused", reasonDisabled: run ? `ProgramRun is ${run.status}` : "ProgramRun not found", risk: "review", requiresConfirmation: true, metadata: { resumeSemantics: "control-state-only; does not continue execution" } }));
      actions.push(action("cancel-program-run", "Cancel", ref, { enabled: Boolean(run && !terminal), reasonDisabled: run ? `ProgramRun is ${run.status}` : "ProgramRun not found", risk: "dangerous", requiresConfirmation: true }));
    }
    if (ref.type === "nodeRun") {
      const node = durable.nodeRunsById.get(ref.id);
      actions.push(action("open-topology", "Open topology", node ? { type: "programRun", id: node.programRunId } : ref, { enabled: Boolean(node), reasonDisabled: node ? undefined : "NodeRun not found" }));
      actions.push(action("cancel-node-run", "Cancel node", ref, { enabled: node?.status === "running", reasonDisabled: node ? `NodeRun is ${node.status}` : "NodeRun not found", risk: "dangerous", requiresConfirmation: true }));
      if (node?.manifestId) actions.push(action("open-manifest", "Open manifest", { type: "manifest", id: node.manifestId }, { enabled: true }));
    }
    if (ref.type === "agentSessionBinding") {
      const binding = durable.objectsByRef.get(formatPamObjectRef(ref)) as AgentSessionBindingProjection | undefined;
      actions.push(action("open-session", "Show session path", ref, { enabled: Boolean(binding?.sessionFile), reasonDisabled: binding ? "No session path recorded" : "AgentSessionBinding not found", metadata: { sessionPath: binding?.sessionFile } }));
    }
  }

  return actions;
}

function objectRecord(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringsFromUnknown(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsFromUnknown);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(stringsFromUnknown);
  return [];
}

async function derivedRelationsForState(ctx: ServiceContext, state: MeshState, events: MeshEvent[] = []): Promise<PamRelationEdge[]> {
  const at = new Date(0).toISOString();
  const edges: PamRelationEdge[] = [];
  const push = (edge: PamRelationEdge) => { if (!edges.some(existing => existing.edgeId === edge.edgeId)) edges.push(edge); };
  for (const agent of Object.values(state.agents)) {
    const policyId = agent.executionPolicy?.policyId ?? state.typedRegistry?.agents?.[agent.agentId]?.defaults?.policy;
    if (policyId) push({ edgeId: `derived:agent:${agent.agentId}:governed-by:policy:${policyId}`, from: { type: "agent", id: agent.agentId }, to: { type: "policy", id: policyId }, relation: "governed-by", createdAt: agent.createdAt ?? at });
  }
  for (const typed of Object.values(state.typedRegistry?.agents ?? {})) {
    if (typed.defaults?.policy) push({ edgeId: `derived:agent:${typed.id}:governed-by:policy:${typed.defaults.policy}`, from: { type: "agent", id: typed.id }, to: { type: "policy", id: typed.defaults.policy }, relation: "governed-by", createdAt: at });
  }
  for (const task of Object.values(state.tasks)) {
    push({ edgeId: `derived:run:${task.runId}:contains:task:${task.taskId}`, from: { type: "run", id: task.runId }, to: { type: "task", id: task.taskId }, relation: "contains", createdAt: task.createdAt ?? at });
    push({ edgeId: `derived:task:${task.taskId}:consumed:agent:${task.agentId}`, from: { type: "task", id: task.taskId }, to: { type: "agent", id: task.agentId }, relation: "consumed", createdAt: task.createdAt ?? at, reason: "Task targets agent" });
    const runPolicyId = state.runs[task.runId]?.executionPolicy?.policyId;
    const agentPolicyId = state.agents[task.agentId]?.executionPolicy?.policyId ?? state.typedRegistry?.agents?.[task.agentId]?.defaults?.policy;
    const policyId = runPolicyId ?? agentPolicyId;
    if (policyId) push({ edgeId: `derived:task:${task.taskId}:governed-by:policy:${policyId}`, from: { type: "task", id: task.taskId }, to: { type: "policy", id: policyId }, relation: "governed-by", createdAt: task.createdAt ?? at });
  }
  for (const invocation of Object.values(state.invocations ?? {})) {
    push({ edgeId: `derived:run:${invocation.runId}:contains:invocation:${invocation.invocationId}`, from: { type: "run", id: invocation.runId }, to: { type: "invocation", id: invocation.invocationId }, relation: "contains", createdAt: invocation.createdAt });
    if (invocation.taskId) push({ edgeId: `derived:task:${invocation.taskId}:caused:invocation:${invocation.invocationId}`, from: { type: "task", id: invocation.taskId }, to: { type: "invocation", id: invocation.invocationId }, relation: "caused", createdAt: invocation.createdAt });
    if (invocation.parentInvocationId) push({ edgeId: `derived:invocation:${invocation.parentInvocationId}:caused:${invocation.invocationId}`, from: { type: "invocation", id: invocation.parentInvocationId }, to: { type: "invocation", id: invocation.invocationId }, relation: "caused", createdAt: invocation.createdAt });
    push({ edgeId: `derived:invocation:${invocation.invocationId}:consumed:agent:${invocation.targetAgentId}`, from: { type: "invocation", id: invocation.invocationId }, to: { type: "agent", id: invocation.targetAgentId }, relation: "consumed", createdAt: invocation.createdAt, reason: "Invocation targets agent" });
    if (invocation.manifestRef) {
      push({ edgeId: `derived:invocation:${invocation.invocationId}:produced:manifest:${invocation.invocationId}`, from: { type: "invocation", id: invocation.invocationId }, to: { type: "manifest", id: invocation.invocationId }, relation: "produced", createdAt: invocation.createdAt });
      push({ edgeId: `derived:run:${invocation.runId}:contains:manifest:${invocation.invocationId}`, from: { type: "run", id: invocation.runId }, to: { type: "manifest", id: invocation.invocationId }, relation: "contains", createdAt: invocation.createdAt });
      if (invocation.taskId) push({ edgeId: `derived:task:${invocation.taskId}:contains:manifest:${invocation.invocationId}`, from: { type: "task", id: invocation.taskId }, to: { type: "manifest", id: invocation.invocationId }, relation: "contains", createdAt: invocation.createdAt });
    }
    const manifest = await loadManifest(ctx, invocation.invocationId);
    const policyId = manifest?.policyId ?? state.runs[invocation.runId]?.executionPolicy?.policyId ?? state.typedRegistry?.agents?.[invocation.targetAgentId]?.defaults?.policy;
    if (policyId) push({ edgeId: `derived:invocation:${invocation.invocationId}:governed-by:policy:${policyId}`, from: { type: "invocation", id: invocation.invocationId }, to: { type: "policy", id: policyId }, relation: "governed-by", createdAt: invocation.createdAt });
    if (manifest?.revisionId) push({ edgeId: `derived:manifest:${manifest.invocationId}:rendered-from:revision:${manifest.revisionId}`, from: { type: "manifest", id: manifest.invocationId }, to: { type: "revision", id: manifest.revisionId }, relation: "rendered-from", createdAt: manifest.createdAt });
    if (manifest?.policyId) push({ edgeId: `derived:manifest:${manifest.invocationId}:governed-by:policy:${manifest.policyId}`, from: { type: "manifest", id: manifest.invocationId }, to: { type: "policy", id: manifest.policyId }, relation: "governed-by", createdAt: manifest.createdAt });
    const requestArtifactPaths = stringsFromUnknown((manifest as any)?.replayInput?.request?.artifacts ?? (manifest as any)?.request?.artifacts);
    const replayInput = manifest?.replayInputRef?.path ? JSON.parse(await readFile(manifest.replayInputRef.path, "utf8").catch(() => "{}")) : undefined;
    for (const artifactPath of [...requestArtifactPaths, ...stringsFromUnknown(objectRecord(replayInput).request ? objectRecord(objectRecord(replayInput).request).artifacts : undefined)]) {
      const artifact = Object.values(state.artifacts).find(candidate => candidate.path === artifactPath || candidate.artifactId === artifactPath);
      if (artifact) {
        push({ edgeId: `derived:invocation:${invocation.invocationId}:consumed:artifact:${artifact.artifactId}`, from: { type: "invocation", id: invocation.invocationId }, to: { type: "artifact", id: artifact.artifactId }, relation: "consumed", createdAt: invocation.createdAt });
        if (invocation.taskId) push({ edgeId: `derived:task:${invocation.taskId}:consumed:artifact:${artifact.artifactId}`, from: { type: "task", id: invocation.taskId }, to: { type: "artifact", id: artifact.artifactId }, relation: "consumed", createdAt: invocation.createdAt });
      }
    }
  }
  for (const revision of Object.values(state.typedAgentRevisions ?? {})) {
    push({ edgeId: `derived:agent:${revision.agentId}:contains:revision:${revision.revisionId}`, from: { type: "agent", id: revision.agentId }, to: { type: "revision", id: revision.revisionId }, relation: "contains", createdAt: revision.createdAt });
    if (revision.previousRevisionId) push({ edgeId: `derived:revision:${revision.revisionId}:derived-from:${revision.previousRevisionId}`, from: { type: "revision", id: revision.revisionId }, to: { type: "revision", id: revision.previousRevisionId }, relation: "derived-from", createdAt: revision.createdAt });
    if (revision.createdByInvocationId) push({ edgeId: `derived:invocation:${revision.createdByInvocationId}:produced:revision:${revision.revisionId}`, from: { type: "invocation", id: revision.createdByInvocationId }, to: { type: "revision", id: revision.revisionId }, relation: "produced", createdAt: revision.createdAt });
    if (revision.status === "approved" || revision.status === "active") {
      const approvalEvent = events.find(event => event.eventType === "pam.agent_revision.approved" && event.outputs?.some(output => objectRecord(output).revisionId === revision.revisionId));
      if (approvalEvent) push({ edgeId: `derived:revision:${revision.revisionId}:approved-by:${approvalEvent.eventId}`, from: { type: "revision", id: revision.revisionId }, to: { type: "agent", id: approvalEvent.actor.id }, relation: "approved-by", createdAt: approvalEvent.generatedAt, reason: "Approval event actor", metadata: { eventId: approvalEvent.eventId, actor: approvalEvent.actor } });
    }
  }
  for (const graph of Object.values(state.flowGraphs ?? {})) {
    for (const node of graph.nodes) {
      if (node.invocationId) push({ edgeId: `derived:flowGraph:${graph.graphId}:contains:invocation:${node.invocationId}`, from: { type: "flowGraph", id: graph.graphId }, to: { type: "invocation", id: node.invocationId }, relation: "contains", createdAt: graph.createdAt });
      if (node.runId) push({ edgeId: `derived:run:${node.runId}:contains:flowGraph:${graph.graphId}`, from: { type: "run", id: node.runId }, to: { type: "flowGraph", id: graph.graphId }, relation: "contains", createdAt: graph.createdAt });
    }
  }
  for (const decision of Object.values(state.gateDecisions ?? {})) {
    if (decision.status !== "block") continue;
    const policyId = typeof objectRecord(decision.metadata).policyId === "string" ? objectRecord(decision.metadata).policyId as string : decision.gateId;
    const fromRefs: PamObjectRef[] = [
      ...(decision.invocationId ? [{ type: "invocation", id: decision.invocationId } as PamObjectRef] : []),
      ...(decision.taskId ? [{ type: "task", id: decision.taskId } as PamObjectRef] : []),
      ...(decision.runId ? [{ type: "run", id: decision.runId } as PamObjectRef] : [])
    ];
    for (const from of fromRefs) push({ edgeId: `derived:${formatPamObjectRef(from)}:blocked-by:policy:${policyId}:gate:${decision.decisionId}`, from, to: { type: "policy", id: policyId }, relation: "blocked-by", createdAt: decision.createdAt, reason: decision.reason, metadata: { decisionId: decision.decisionId, gateId: decision.gateId, severity: decision.severity } });
  }
  for (const event of events) {
    const refs = eventRefs(event);
    const producers = refs.filter(ref => ref.type === "invocation" || ref.type === "task" || ref.type === "run");
    for (const link of event.artifactLinks ?? []) for (const producer of producers) push({ edgeId: `derived:${formatPamObjectRef(producer)}:produced:artifact:${link.artifactId}:event:${event.eventId}`, from: producer, to: { type: "artifact", id: link.artifactId }, relation: "produced", createdAt: event.generatedAt, metadata: { eventId: event.eventId, path: link.path } });
    for (const output of event.outputs ?? []) {
      const artifactId = typeof objectRecord(output).artifactId === "string" ? objectRecord(output).artifactId as string : undefined;
      if (artifactId) for (const producer of producers) push({ edgeId: `derived:${formatPamObjectRef(producer)}:produced:artifact:${artifactId}:output:${event.eventId}`, from: producer, to: { type: "artifact", id: artifactId }, relation: "produced", createdAt: event.generatedAt, metadata: { eventId: event.eventId } });
    }
  }
  return edges;
}

function durableRelationEventsToEdges(events: PamExecutionEvent[]): PamRelationEdge[] {
  const edges: PamRelationEdge[] = [];
  for (const event of events) {
    if (event.eventType !== "pam.relation.recorded") continue;
    const p = objectRecord(event.payload);
    const from = typeof p.from === "string" ? parsePamObjectRef(p.from) : undefined;
    const to = typeof p.to === "string" ? parsePamObjectRef(p.to) : undefined;
    const edgeId = typeof p.edgeId === "string" ? p.edgeId : event.eventId;
    const relation = typeof p.relation === "string" ? p.relation : undefined;
    if (!from || !to || !relation) continue;
    edges.push({ edgeId, from, to, relation: relation as PamRelationEdge["relation"], createdAt: typeof p.createdAt === "string" ? p.createdAt : event.timestamp, reason: typeof p.reason === "string" ? p.reason : undefined, metadata: objectRecord(p.metadata) });
  }
  return edges;
}

async function allRelations(ctx: ServiceContext): Promise<PamRelationEdge[]> {
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const events = await loadRecentEvents(ctx, 1000);
  const durableEdges = durableRelationEventsToEdges(await executionLogForContext(ctx).read({ eventTypes: ["pam.relation.recorded"] }));
  const byId = new Map<string, PamRelationEdge>();
  for (const edge of [...Object.values(state.relations ?? {}), ...durableEdges, ...await derivedRelationsForState(ctx, state, events)]) byId.set(edge.edgeId, edge);
  return [...byId.values()];
}

function relationItems(ref: PamObjectRef, edges: PamRelationEdge[]): PamObjectProjection["relations"] {
  return edges.flatMap(edge => {
    if (refEquals(edge.from, ref)) return [{ label: `${edge.relation} → ${formatPamObjectRef(edge.to)}`, ref: edge.to, relation: edge.relation }];
    if (refEquals(edge.to, ref)) return [{ label: `${formatPamObjectRef(edge.from)} → ${edge.relation}`, ref: edge.from, relation: edge.relation }];
    return [];
  });
}

async function stateTimelineForRef(ctx: ServiceContext, state: MeshState, ref: PamObjectRef): Promise<TimelineEvent[]> {
  const events: TimelineEvent[] = [];
  const push = (event: TimelineEvent | undefined) => { if (event) events.push(event); };
  const includeRun = (runId?: string) => ref.type === "run" && runId === ref.id;
  const includeTask = (taskId?: string, runId?: string) => includeRun(runId) || ref.type === "task" && taskId === ref.id;
  const includeInvocation = (invocationId?: string, taskId?: string, runId?: string) => includeTask(taskId, runId) || ref.type === "invocation" && invocationId === ref.id || ref.type === "manifest" && invocationId === ref.id;
  for (const run of Object.values(state.runs)) if (includeRun(run.runId)) {
    push({ id: `run:${run.runId}:created`, timestamp: run.createdAt, label: "run created", refs: [{ type: "run", id: run.runId }], severity: "info" });
    push({ id: `run:${run.runId}:updated`, timestamp: run.updatedAt, label: `run ${run.status}`, refs: [{ type: "run", id: run.runId }], severity: severityForStatus(run.status) });
  }
  for (const task of Object.values(state.tasks)) if (includeTask(task.taskId, task.runId)) {
    push({ id: `task:${task.taskId}:created`, timestamp: task.createdAt, label: "task queued", refs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], severity: "info" });
    push({ id: `task:${task.taskId}:updated`, timestamp: task.updatedAt, label: `task ${task.status}`, refs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], severity: severityForStatus(task.status) });
    if (task.structuredOutput?.status === "output_invalid") push({ id: `task:${task.taskId}:output-invalid`, timestamp: task.updatedAt, label: `structured output invalid: ${task.structuredOutput.failureKind ?? "unknown"}`, refs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], severity: "error" });
  }
  for (const invocation of Object.values(state.invocations ?? {})) if (includeInvocation(invocation.invocationId, invocation.taskId, invocation.runId)) {
    push({ id: `invocation:${invocation.invocationId}:created`, timestamp: invocation.createdAt, label: "invocation started", refs: [{ type: "invocation", id: invocation.invocationId }, { type: "run", id: invocation.runId }, ...(invocation.taskId ? [{ type: "task", id: invocation.taskId } as PamObjectRef] : [])], severity: "info" });
    push({ id: `invocation:${invocation.invocationId}:updated`, timestamp: invocation.completedAt ?? invocation.updatedAt, label: `invocation ${invocation.status}`, refs: [{ type: "invocation", id: invocation.invocationId }, { type: "run", id: invocation.runId }], severity: severityForStatus(invocation.status) });
    if (invocation.structuredOutput?.status === "output_invalid") push({ id: `invocation:${invocation.invocationId}:output-invalid`, timestamp: invocation.completedAt ?? invocation.updatedAt, label: `structured output invalid: ${invocation.structuredOutput.failureKind ?? "unknown"}`, refs: [{ type: "invocation", id: invocation.invocationId }, { type: "manifest", id: invocation.invocationId }], severity: "error" });
    const manifest = await loadManifest(ctx, invocation.invocationId);
    if (manifest) push({ id: `manifest:${manifest.invocationId}:created`, timestamp: manifest.createdAt, label: "manifest created", refs: [{ type: "manifest", id: manifest.invocationId }, { type: "invocation", id: manifest.invocationId }, { type: "run", id: manifest.runId }], severity: "info", details: { policyId: manifest.policyId, revisionId: manifest.revisionId } });
  }
  for (const gate of Object.values(state.gateDecisions ?? {})) {
    const refs: PamObjectRef[] = [
      ...(gate.runId ? [{ type: "run", id: gate.runId } as PamObjectRef] : []),
      ...(gate.taskId ? [{ type: "task", id: gate.taskId } as PamObjectRef] : []),
      ...(gate.invocationId ? [{ type: "invocation", id: gate.invocationId } as PamObjectRef] : []),
      ...(gate.metadata && typeof (gate.metadata as any).policyId === "string" ? [{ type: "policy", id: (gate.metadata as any).policyId } as PamObjectRef] : [])
    ];
    if (refs.some(candidate => refEquals(candidate, ref)) || includeInvocation(gate.invocationId, gate.taskId, gate.runId)) push({ id: `gate:${gate.decisionId}`, timestamp: gate.createdAt, label: `policy gate ${gate.status}: ${gate.gateId}`, eventType: "policy.gate", refs, severity: gate.severity, details: { reason: gate.reason } });
  }
  return events.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
}

function mergeTimelineEvents(...groups: TimelineEvent[][]): TimelineEvent[] {
  const byId = new Map<string, TimelineEvent>();
  for (const event of groups.flat()) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
}

async function projectRun(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const run = state.runs[ref.id];
  if (!run) throw new Error(`Unknown run: ${ref.id}`);
  const tasks = Object.values(state.tasks).filter(task => task.runId === run.runId);
  const invocations = Object.values(state.invocations ?? {}).filter(inv => inv.runId === run.runId);
  return {
    ref,
    title: `Run ${run.runId}`,
    subtitle: `${run.status} · ${run.rootTaskIds.length} root task(s)`,
    status: run.status,
    severity: severityForStatus(run.status),
    summary: `${tasks.length} task(s), ${invocations.length} invocation(s)`,
    provenance: [],
    relations: relationItems(ref, edges),
    timeline: mergeTimelineEvents(await stateTimelineForRef(ctx, state, ref), timelineFromEvents(events, ref)),
    actions: await derivePamObjectActions(ctx, ref),
    sections: [
      section("Overview", "json", run),
      section("Tasks", "table", tasks),
      section("Invocations", "table", invocations),
      section("Gates", "table", Object.values(state.gateDecisions ?? {}).filter(gate => gate.runId === run.runId)),
      section("Artifacts", "table", Object.values(state.artifacts).filter(artifact => events.some(event => event.runId === run.runId && event.artifactLinks?.some(link => link.artifactId === artifact.artifactId)))),
      section("Recent events", "table", eventsForRef(events, ref).slice(-10))
    ],
    raw: run
  };
}

async function projectTask(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const task = state.tasks[ref.id];
  if (!task) throw new Error(`Unknown task: ${ref.id}`);
  const invocations = Object.values(state.invocations ?? {}).filter(invocation => invocation.taskId === task.taskId);
  return { ref, title: `Task ${task.taskId}`, subtitle: `${task.status} · ${task.agentId}`, status: task.status, severity: severityForStatus(task.status), summary: task.error ?? task.prompt.slice(0, 240), provenance: [{ type: "run", id: task.runId }], relations: relationItems(ref, edges), timeline: mergeTimelineEvents(await stateTimelineForRef(ctx, state, ref), timelineFromEvents(events, ref)), actions: await derivePamObjectActions(ctx, ref), sections: [section("Prompt", "text", task.prompt), section("Task", "json", task), section("Invocations", "table", invocations), section("Artifacts", "table", Object.values(state.artifacts).filter(artifact => events.some(event => event.causality?.taskId === task.taskId && event.artifactLinks?.some(link => link.artifactId === artifact.artifactId)))), section("Policy", "json", { runPolicy: state.runs[task.runId]?.executionPolicy, agentPolicy: state.agents[task.agentId]?.executionPolicy, typedDefaultPolicy: state.typedRegistry?.agents?.[task.agentId]?.defaults?.policy })], raw: task };
}

async function projectInvocation(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const invocation = state.invocations?.[ref.id];
  if (!invocation) throw new Error(`Unknown invocation: ${ref.id}`);
  const manifest = await loadManifest(ctx, invocation.invocationId);
  return { ref, title: `Invocation ${invocation.invocationId}`, subtitle: `${invocation.status} · ${invocation.targetAgentId}`, status: invocation.status, severity: severityForStatus(invocation.status), summary: invocation.error ?? invocation.structuredOutput?.failureKind ?? invocation.session?.sessionPath, provenance: [{ type: "run", id: invocation.runId }, ...(invocation.taskId ? [{ type: "task", id: invocation.taskId } as PamObjectRef] : [])], relations: relationItems(ref, edges), timeline: mergeTimelineEvents(await stateTimelineForRef(ctx, state, ref), timelineFromEvents(events, ref)), actions: await derivePamObjectActions(ctx, ref), sections: [section("Status", "json", invocation), section("Agent/caller/target", "json", { targetAgentId: invocation.targetAgentId, callerAgentId: invocation.callerAgentId, parentInvocationId: invocation.parentInvocationId }), section("Structured output", "json", invocation.structuredOutput), section("Usage/cost", "json", invocation.usage), section("Manifest", "json", manifest ?? invocation.manifestRef), section("Activities", "json", invocation.activities), section("Session ref", "json", invocation.session)], raw: invocation };
}

function safePromptSnapshot(ctx: ServiceContext, ref: unknown): string | undefined {
  try { return ctx.store.readPromptSnapshot(ref); }
  catch { return undefined; }
}

async function projectManifest(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const manifest = await loadManifest(ctx, ref.id);
  if (!manifest) throw new Error(`Unknown manifest: ${ref.id}`);
  const renderedPrompts = { system: manifest.renderedSystemPrompt, systemText: safePromptSnapshot(ctx, manifest.renderedSystemPrompt), task: manifest.renderedTaskPrompt, taskText: safePromptSnapshot(ctx, manifest.renderedTaskPrompt), fragments: manifest.promptFragmentRefs };
  let replayInputSummary: unknown;
  if (manifest.replayInputRef?.path) {
    const text = await readFile(manifest.replayInputRef.path, "utf8").catch(() => undefined);
    if (text) {
      const snapshot = JSON.parse(text) as Partial<import("../types").ReplayInputSnapshot>;
      replayInputSummary = {
        artifactType: snapshot.artifactType,
        invocationId: snapshot.invocationId,
        runId: snapshot.runId,
        taskId: snapshot.taskId,
        agentId: snapshot.agentId,
        createdAt: snapshot.createdAt,
        redactionPolicy: snapshot.redactionPolicy ?? manifest.replayInputRef.redactionPolicy,
        requestFields: snapshot.request ? Object.keys(snapshot.request).sort() : [],
        attachmentCount: snapshot.attachmentIds?.length ?? 0
      };
    }
  }
  return { ref, title: `Manifest ${ref.id}`, subtitle: `${manifest.policyId} · ${manifest.modelId ?? "model unknown"}`, status: manifest.replayInputRef ? "replayable" : "snapshot", severity: "info", summary: `Invocation ${manifest.invocationId} rendered revision ${manifest.revisionId}`, provenance: [{ type: "invocation", id: manifest.invocationId }, { type: "run", id: manifest.runId }], relations: relationItems(ref, edges), timeline: mergeTimelineEvents(await stateTimelineForRef(ctx, state, ref), timelineFromEvents(events, ref)), actions: await derivePamObjectActions(ctx, ref), sections: [section("Execution identity", "json", { invocationId: manifest.invocationId, runId: manifest.runId, taskId: manifest.taskId, agentId: manifest.agentId, revisionId: manifest.revisionId }), section("Rendered prompts", "json", renderedPrompts), section("Input hash", "json", { inputHash: manifest.inputHash, replayInputRef: manifest.replayInputRef ? { ...manifest.replayInputRef, path: manifest.replayInputRef.path } : undefined }), section("Policy snapshot", "json", manifest.policyEnforcementSnapshot ?? manifest.policyRenderedConfig), section("Tool surface", "list", manifest.availableTools), section("Model config", "json", manifest.modelConfig), section("Replay eligibility", "json", { replayable: Boolean(manifest.replayInputRef), replayInputRef: manifest.replayInputRef, replayInputSummary })], raw: manifest };
}

async function projectAgent(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const durable = state.agents[ref.id];
  const typed = state.typedRegistry?.agents?.[ref.id];
  if (!durable && !typed) throw new Error(`Unknown agent: ${ref.id}`);
  const revisions = Object.values(state.typedAgentRevisions ?? {}).filter(rev => rev.agentId === ref.id);
  const status = durable?.status ?? typed?.status;
  const invocations = Object.values(state.invocations ?? {}).filter(invocation => invocation.targetAgentId === ref.id || invocation.callerAgentId === ref.id);
  return { ref, title: `Agent ${ref.id}`, subtitle: typed?.description ?? durable?.role, status, severity: severityForStatus(status), summary: typed ? `revision ${typed.currentRevisionId}` : durable?.systemPrompt?.slice(0, 160), provenance: [], relations: relationItems(ref, edges), timeline: timelineFromEvents(events, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Durable record", "json", durable), section("Typed definition", "json", typed), section("Default policy", "json", { typedDefaultPolicy: typed?.defaults?.policy, executionPolicy: durable?.executionPolicy }), section("Revisions", "table", revisions), section("Recent invocations", "table", invocations.slice(-10))], raw: typed ?? durable };
}

async function projectRevision(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const revision = state.typedAgentRevisions?.[ref.id];
  if (!revision) throw new Error(`Unknown revision: ${ref.id}`);
  const manifests = await Promise.all(Object.keys(state.invocations ?? {}).map(id => loadManifest(ctx, id)));
  return { ref, title: `Revision ${revision.revisionId}`, subtitle: `${revision.status} · ${revision.agentId}`, status: revision.status, severity: severityForStatus(revision.status), summary: revision.rationale ?? revision.description, provenance: [{ type: "agent", id: revision.agentId }], relations: relationItems(ref, edges), timeline: [{ id: `revision:${ref.id}:created`, timestamp: revision.createdAt, label: "revision created", refs: [ref], severity: "info" }, ...timelineFromEvents(events, ref)], actions: await derivePamObjectActions(ctx, ref), sections: [section("Trust", "json", { trustOrigin: revision.trustOrigin, status: revision.status, persistence: revision.persistence, createdByInvocationId: revision.createdByInvocationId, createdByAgentId: revision.createdByAgentId, rationale: revision.rationale, sourceHash: revision.sourceHash, sourcePath: revision.sourcePath }), section("Revision", "json", revision), section("Rendered manifests", "table", manifests.filter(manifest => manifest?.revisionId === revision.revisionId))], raw: revision };
}

async function projectProgram(ctx: ServiceContext, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const program = await showProgramService(ctx, ref.id);
  if (!program) throw new Error(`Unknown program: ${ref.id}`);
  const recentRefs = program.recentRuns.map(run => ({ type: "programRun" as const, id: run.programRunId }));
  return { ref, title: `Program ${program.id}`, subtitle: `${program.kind} · ${program.status}`, status: program.status, severity: severityForStatus(program.status), summary: program.description ?? program.sourcePath, provenance: [], relations: recentRefs.map(runRef => ({ label: `recent run ${runRef.id}`, ref: runRef, relation: "produced" as const })), timeline: timelineFromEvents(events, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Program", "json", program), section("Schemas", "json", { inputSchema: program.inputSchema, outputSchema: program.outputSchema }), section("Trust", "json", { trustOrigin: program.trustOrigin, sourcePath: program.sourcePath, sourceHash: program.sourceHash, kind: program.kind }), section("Recent runs", "table", program.recentRuns)], raw: program };
}

async function projectPolicy(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const policy = state.typedRegistry?.policies?.[ref.id];
  const builtin = builtinPolicies[ref.id as keyof typeof builtinPolicies];
  if (!policy && !builtin) throw new Error(`Unknown policy: ${ref.id}`);
  const record = policy ?? { id: ref.id, description: builtin.description, sourcePath: `builtin:${ref.id}`, sourceHash: "builtin", trustOrigin: "human-authored", policyHash: "builtin", updatedAt: new Date(0).toISOString(), definition: builtin };
  return { ref, title: `Policy ${record.id}`, subtitle: record.description, status: "active", severity: "info", summary: record.description ?? `policy hash ${record.policyHash}`, provenance: [], relations: relationItems(ref, edges), timeline: timelineFromEvents(events, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Authored policy", "json", record.definition), section("Enforced tool allowlist", "json", { allow: (record.definition as any)?.tools?.allow, deny: (record.definition as any)?.tools?.deny }), section("Limits", "json", (record.definition as any)?.limits), section("Filesystem", "json", (record.definition as any)?.filesystem), section("Recent decisions", "table", Object.values(state.gateDecisions ?? {}).filter(gate => (gate.metadata as any)?.policyId === ref.id || gate.gateId === ref.id).slice(-10)), section("Policy record", "json", record)], raw: record };
}

async function projectArtifact(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const artifact = state.artifacts[ref.id];
  if (!artifact) throw new Error(`Unknown artifact: ${ref.id}`);
  return { ref, title: `Artifact ${artifact.artifactId}`, subtitle: artifact.path, status: artifact.policyDecision, severity: artifact.policyDecision === "blocked" ? "error" : "info", summary: `${artifact.mimeType ?? "unknown"}${artifact.sizeBytes ? ` · ${artifact.sizeBytes} bytes` : ""}`, provenance: [], relations: relationItems(ref, edges), timeline: timelineFromEvents(events, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Artifact", "json", artifact), section("Provenance", "list", relationItems(ref, edges)), section("Excerpt policy", "json", { policyDecision: artifact.policyDecision, binary: artifact.binary, mimeType: artifact.mimeType, sizeBytes: artifact.sizeBytes })], raw: artifact };
}

async function projectFlowGraph(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const graph = state.flowGraphs?.[ref.id];
  if (!graph) throw new Error(`Unknown flow graph: ${ref.id}`);
  return { ref, title: `Flow graph ${graph.graphId}`, subtitle: `${graph.kind} · ${graph.status}`, status: graph.status, severity: severityForStatus(graph.status), summary: `${graph.nodes.length} node(s), ${graph.edges.length} edge(s)`, provenance: [], relations: relationItems(ref, edges), timeline: [{ id: `flowGraph:${ref.id}:created`, timestamp: graph.createdAt, label: "flow graph created", refs: [ref], severity: "info" }, ...timelineFromEvents(events, ref)], actions: await derivePamObjectActions(ctx, ref), sections: [section("Topology tree", "list", topologyLinesForProjection({ ref, title: "", provenance: [], relations: [], timeline: [], actions: [], raw: graph })), section("Nodes", "table", graph.nodes), section("Edges", "table", graph.edges), section("Failed/blocked critical path", "table", graph.nodes.filter(node => ["failed", "blocked", "output_invalid"].includes(node.status ?? ""))), section("Graph", "json", graph)], raw: graph };
}

export interface AttentionDerivationOptions {
  now?: string;
  staleRunningMs?: number;
}

function attentionIdForDedupeKey(dedupeKey: string): string {
  return `attn-${dedupeKey.replace(/[^a-zA-Z0-9._:-]+/g, "-").slice(0, 160)}`;
}

function attentionCandidate(input: Omit<AttentionItem, "itemId" | "status" | "createdAt" | "updatedAt">, at: string): AttentionItem {
  return { ...input, itemId: attentionIdForDedupeKey(input.dedupeKey), status: "open", createdAt: at, updatedAt: at };
}

function attentionPayload(item: AttentionItem): Record<string, unknown> {
  return { attentionItemId: item.itemId, itemId: item.itemId, severity: item.severity, status: item.status, kind: item.kind, title: item.title, summary: item.summary, objectRefs: item.objectRefs.map(formatPamObjectRef), createdAt: item.createdAt, updatedAt: item.updatedAt, dedupeKey: item.dedupeKey, acknowledgedBy: item.acknowledgedBy, acknowledgedInSessionPath: item.acknowledgedInSessionPath, acknowledgedAt: item.acknowledgedAt, resolvedBy: item.resolvedBy, resolvedInSessionPath: item.resolvedInSessionPath, resolvedAt: item.resolvedAt };
}

function attentionItemFromPayload(payload: Record<string, unknown>, timestamp: string): AttentionItem | undefined {
  const itemId = typeof payload.attentionItemId === "string" ? payload.attentionItemId : typeof payload.itemId === "string" ? payload.itemId : undefined;
  const dedupeKey = typeof payload.dedupeKey === "string" ? payload.dedupeKey : undefined;
  const kind = typeof payload.kind === "string" ? payload.kind : undefined;
  if (!itemId || !dedupeKey || !kind) return undefined;
  return {
    itemId,
    severity: (["info", "warn", "error", "critical"].includes(String(payload.severity)) ? payload.severity : "info") as AttentionItem["severity"],
    status: (["open", "acknowledged", "resolved"].includes(String(payload.status)) ? payload.status : "open") as AttentionItem["status"],
    kind: kind as AttentionItem["kind"],
    title: typeof payload.title === "string" ? payload.title : itemId,
    summary: typeof payload.summary === "string" ? payload.summary : "attention item",
    objectRefs: Array.isArray(payload.objectRefs) ? payload.objectRefs.map(value => typeof value === "string" ? parsePamObjectRef(value) : undefined).filter((ref): ref is PamObjectRef => Boolean(ref)) : [],
    createdAt: typeof payload.createdAt === "string" ? payload.createdAt : timestamp,
    updatedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : timestamp,
    dedupeKey,
    acknowledgedBy: typeof payload.acknowledgedBy === "string" ? payload.acknowledgedBy : undefined,
    acknowledgedInSessionPath: typeof payload.acknowledgedInSessionPath === "string" ? payload.acknowledgedInSessionPath : undefined,
    acknowledgedAt: typeof payload.acknowledgedAt === "string" ? payload.acknowledgedAt : undefined,
    resolvedBy: typeof payload.resolvedBy === "string" ? payload.resolvedBy : undefined,
    resolvedInSessionPath: typeof payload.resolvedInSessionPath === "string" ? payload.resolvedInSessionPath : undefined,
    resolvedAt: typeof payload.resolvedAt === "string" ? payload.resolvedAt : undefined
  };
}

function applyAttentionEvent(items: Map<string, AttentionItem>, event: PamExecutionEvent): void {
  const p = objectRecord(event.payload);
  if (event.eventType === "pam.attention.created") {
    const item = attentionItemFromPayload(p, event.timestamp);
    if (item) items.set(item.itemId, item);
    return;
  }
  const itemId = typeof p.attentionItemId === "string" ? p.attentionItemId : typeof p.itemId === "string" ? p.itemId : undefined;
  if (!itemId) return;
  const item = items.get(itemId);
  if (!item) return;
  if (event.eventType === "pam.attention.acknowledged") {
    item.status = "acknowledged";
    item.acknowledgedAt = typeof p.acknowledgedAt === "string" ? p.acknowledgedAt : event.timestamp;
    item.acknowledgedBy = typeof p.operator === "string" ? p.operator : typeof p.acknowledgedBy === "string" ? p.acknowledgedBy : item.acknowledgedBy;
    item.acknowledgedInSessionPath = typeof p.sessionPath === "string" ? p.sessionPath : typeof p.acknowledgedInSessionPath === "string" ? p.acknowledgedInSessionPath : item.acknowledgedInSessionPath;
  } else if (event.eventType === "pam.attention.resolved") {
    item.status = "resolved";
    item.resolvedAt = typeof p.resolvedAt === "string" ? p.resolvedAt : event.timestamp;
    item.resolvedBy = typeof p.operator === "string" ? p.operator : typeof p.resolvedBy === "string" ? p.resolvedBy : item.resolvedBy;
    item.resolvedInSessionPath = typeof p.sessionPath === "string" ? p.sessionPath : typeof p.resolvedInSessionPath === "string" ? p.resolvedInSessionPath : item.resolvedInSessionPath;
  }
  item.updatedAt = event.timestamp;
}

function projectAttentionItemsFromEvents(events: PamExecutionEvent[], fallback: Iterable<AttentionItem> = []): AttentionItem[] {
  const items = new Map<string, AttentionItem>();
  for (const item of fallback) items.set(item.itemId, { ...item, objectRefs: [...item.objectRefs] });
  for (const event of events) applyAttentionEvent(items, event);
  return [...items.values()];
}

function minutesOld(at: string | undefined, nowMs: number): number {
  const then = at ? Date.parse(at) : Number.NaN;
  return Number.isFinite(then) ? Math.max(0, Math.floor((nowMs - then) / 60000)) : 0;
}

function buildStateAttentionCandidates(state: MeshState, at: string, staleRunningMs: number): AttentionItem[] {
  const nowMs = Date.parse(at);
  const candidates: AttentionItem[] = [];
  const push = (item: AttentionItem) => { if (!candidates.some(existing => existing.dedupeKey === item.dedupeKey)) candidates.push(item); };
  const failedOrBlocked = (status?: string) => status === "failed" || status === "blocked";

  for (const run of Object.values(state.runs)) {
    if (run.status === "failed") push(attentionCandidate({ severity: "error", kind: "run-failed", title: `Run ${run.runId} failed`, summary: `Run ${run.runId} failed and needs inspection or audit.`, objectRefs: [{ type: "run", id: run.runId }], dedupeKey: `run-failed:${run.runId}` }, at));
    if (run.status === "blocked") push(attentionCandidate({ severity: "error", kind: "policy-blocked", title: `Run ${run.runId} blocked`, summary: `Run ${run.runId} is blocked by policy or workflow state.`, objectRefs: [{ type: "run", id: run.runId }], dedupeKey: `policy-blocked:run:${run.runId}` }, at));
    if (failedOrBlocked(run.status)) push(attentionCandidate({ severity: "warn", kind: "audit-gap", title: `Run ${run.runId} needs audit trail`, summary: `Run ${run.runId} is ${run.status}; check Improvement Kit feedback annotations for fix/audit notes.`, objectRefs: [{ type: "run", id: run.runId }], dedupeKey: `audit-gap:run:${run.runId}` }, at));
    if ((run.status === "running" || run.status === "open") && Number.isFinite(nowMs) && nowMs - Date.parse(run.updatedAt) > staleRunningMs) push(attentionCandidate({ severity: "warn", kind: "stale-running", title: `Run ${run.runId} appears stale`, summary: `Run ${run.runId} has been ${run.status} for about ${minutesOld(run.updatedAt, nowMs)} minutes.`, objectRefs: [{ type: "run", id: run.runId }], dedupeKey: `stale-running:run:${run.runId}` }, at));
  }

  for (const task of Object.values(state.tasks)) {
    if (task.structuredOutput?.status === "output_invalid") push(attentionCandidate({ severity: "error", kind: "output-invalid", title: `Task ${task.taskId} output invalid`, summary: task.structuredOutput.failureKind ?? "Typed output validation failed.", objectRefs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], dedupeKey: `output-invalid:task:${task.taskId}` }, at));
    else if (task.status === "failed") push(attentionCandidate({ severity: "error", kind: "run-failed", title: `Task ${task.taskId} failed`, summary: task.error ?? `Task ${task.taskId} failed.`, objectRefs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], dedupeKey: `task-failed:${task.taskId}` }, at));
    if (task.status === "blocked") push(attentionCandidate({ severity: "error", kind: "policy-blocked", title: `Task ${task.taskId} blocked`, summary: task.error ?? `Task ${task.taskId} is blocked.`, objectRefs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], dedupeKey: `policy-blocked:task:${task.taskId}` }, at));
    if (task.status === "running" && Number.isFinite(nowMs) && nowMs - Date.parse(task.updatedAt) > staleRunningMs) push(attentionCandidate({ severity: "warn", kind: "stale-running", title: `Task ${task.taskId} appears stale`, summary: `Task ${task.taskId} has been running for about ${minutesOld(task.updatedAt, nowMs)} minutes.`, objectRefs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], dedupeKey: `stale-running:task:${task.taskId}` }, at));
  }

  for (const taskId of state.outbox ?? []) {
    const task = state.tasks[taskId];
    if (task && Number.isFinite(nowMs) && nowMs - Date.parse(task.updatedAt) > staleRunningMs) push(attentionCandidate({ severity: "warn", kind: "stale-outbox", title: `Outbox task ${task.taskId} is stale`, summary: `Task ${task.taskId} has remained in outbox for about ${minutesOld(task.updatedAt, nowMs)} minutes.`, objectRefs: [{ type: "task", id: task.taskId }, { type: "run", id: task.runId }], dedupeKey: `stale-outbox:task:${task.taskId}` }, at));
  }

  const failuresByAgent = new Map<string, { count: number; refs: PamObjectRef[] }>();
  for (const task of Object.values(state.tasks)) if (task.status === "failed") {
    const entry = failuresByAgent.get(task.agentId) ?? { count: 0, refs: [{ type: "agent", id: task.agentId } as PamObjectRef] };
    entry.count += 1;
    entry.refs.push({ type: "task", id: task.taskId }, { type: "run", id: task.runId });
    failuresByAgent.set(task.agentId, entry);
  }
  for (const invocation of Object.values(state.invocations ?? {})) if (invocation.status === "failed") {
    const entry = failuresByAgent.get(invocation.targetAgentId) ?? { count: 0, refs: [{ type: "agent", id: invocation.targetAgentId } as PamObjectRef] };
    entry.count += 1;
    entry.refs.push({ type: "invocation", id: invocation.invocationId }, { type: "run", id: invocation.runId });
    failuresByAgent.set(invocation.targetAgentId, entry);
  }
  for (const [agentId, entry] of failuresByAgent) {
    if (entry.count >= 3) push(attentionCandidate({ severity: entry.count >= 5 ? "error" : "warn", kind: "retry-storm", title: `Repeated failures for ${agentId}`, summary: `${entry.count} failed task/invocation record(s) target ${agentId}.`, objectRefs: entry.refs.filter((ref, index, refs) => refs.findIndex(other => refEquals(other, ref)) === index).slice(0, 12), dedupeKey: `retry-storm:agent:${agentId}` }, at));
  }

  for (const invocation of Object.values(state.invocations ?? {})) {
    const refs: PamObjectRef[] = [{ type: "invocation", id: invocation.invocationId }, { type: "run", id: invocation.runId }, ...(invocation.taskId ? [{ type: "task", id: invocation.taskId } as PamObjectRef] : [])];
    if (invocation.structuredOutput?.status === "output_invalid") push(attentionCandidate({ severity: "error", kind: "output-invalid", title: `Invocation ${invocation.invocationId} output invalid`, summary: invocation.structuredOutput.failureKind ?? "Structured output validation failed.", objectRefs: refs, dedupeKey: `output-invalid:invocation:${invocation.invocationId}` }, at));
    else if (invocation.status === "failed") push(attentionCandidate({ severity: "error", kind: "run-failed", title: `Invocation ${invocation.invocationId} failed`, summary: invocation.error ?? `Invocation ${invocation.invocationId} failed.`, objectRefs: refs, dedupeKey: `invocation-failed:${invocation.invocationId}` }, at));
    if (invocation.status === "blocked") push(attentionCandidate({ severity: "error", kind: "policy-blocked", title: `Invocation ${invocation.invocationId} blocked`, summary: invocation.error ?? `Invocation ${invocation.invocationId} is blocked.`, objectRefs: refs, dedupeKey: `policy-blocked:invocation:${invocation.invocationId}` }, at));
    if (invocation.status === "running" && Number.isFinite(nowMs) && nowMs - Date.parse(invocation.updatedAt) > staleRunningMs) push(attentionCandidate({ severity: "warn", kind: "stale-running", title: `Invocation ${invocation.invocationId} appears stale`, summary: `Invocation ${invocation.invocationId} has been running for about ${minutesOld(invocation.updatedAt, nowMs)} minutes.`, objectRefs: refs, dedupeKey: `stale-running:invocation:${invocation.invocationId}` }, at));
  }

  for (const decision of Object.values(state.gateDecisions ?? {})) {
    if (decision.status === "block") {
      const refs: PamObjectRef[] = [
        ...(decision.invocationId ? [{ type: "invocation", id: decision.invocationId } as PamObjectRef] : []),
        ...(decision.taskId ? [{ type: "task", id: decision.taskId } as PamObjectRef] : []),
        ...(decision.runId ? [{ type: "run", id: decision.runId } as PamObjectRef] : []),
        ...(decision.agentId ? [{ type: "agent", id: decision.agentId } as PamObjectRef] : [])
      ];
      push(attentionCandidate({ severity: decision.severity === "critical" ? "critical" : "error", kind: "policy-blocked", title: `Gate ${decision.gateId} blocked`, summary: decision.reason, objectRefs: refs, dedupeKey: `policy-blocked:gate:${decision.decisionId}` }, at));
    }
  }

  for (const revision of Object.values(state.typedAgentRevisions ?? {})) {
    if (revision.status === "draft") push(attentionCandidate({ severity: "warn", kind: "approval-required", title: `Revision ${revision.revisionId} needs approval`, summary: revision.rationale ?? `Draft revision for ${revision.agentId} is awaiting operator review.`, objectRefs: [{ type: "revision", id: revision.revisionId }, { type: "agent", id: revision.agentId }], dedupeKey: `approval-required:revision:${revision.revisionId}` }, at));
  }

  for (const graph of Object.values(state.flowGraphs ?? {})) {
    const missing = graph.nodes.find(node => (node.invocationId && !state.invocations?.[node.invocationId]) || (node.runId && !state.runs[node.runId]));
    if (missing) push(attentionCandidate({ severity: "warn", kind: "orphaned-flow", title: `Flow graph ${graph.graphId} has orphaned nodes`, summary: `Node ${missing.id} references missing runtime state.`, objectRefs: [{ type: "flowGraph", id: graph.graphId }], dedupeKey: `orphaned-flow:${graph.graphId}` }, at));
  }

  const rank = { critical: 4, error: 3, warn: 2, info: 1 } as Record<AttentionItem["severity"], number>;
  return candidates.sort((a, b) => rank[b.severity] - rank[a.severity] || b.updatedAt.localeCompare(a.updatedAt));
}

export async function deriveAttentionItems(ctx: ServiceContext, options: AttentionDerivationOptions = {}): Promise<AttentionItem[]> {
  const at = options.now ?? new Date().toISOString();
  const staleRunningMs = options.staleRunningMs ?? 60 * 60 * 1000;
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const candidates = buildStateAttentionCandidates(state, at, staleRunningMs);

  for (const invocation of Object.values(state.invocations ?? {})) {
    const manifest = invocation.manifestRef ? await loadManifest(ctx, invocation.invocationId) : undefined;
    const task = invocation.taskId ? state.tasks[invocation.taskId] : undefined;
    const run = state.runs[invocation.runId];
    const needsReplay = invocation.status === "failed" || invocation.status === "blocked" || invocation.structuredOutput?.status === "output_invalid" || task?.status === "failed" || task?.status === "blocked" || task?.structuredOutput?.status === "output_invalid" || run?.status === "failed" || run?.status === "blocked";
    if (needsReplay && (manifest as any)?.replayInputRef) candidates.push(attentionCandidate({ severity: invocation.status === "failed" || run?.status === "failed" ? "warn" : "info", kind: "manifest-replayable", title: `Manifest ${invocation.invocationId} can be replayed`, summary: `Replay input snapshot is available for failed or invalid invocation ${invocation.invocationId}.`, objectRefs: [{ type: "manifest", id: invocation.invocationId }, { type: "invocation", id: invocation.invocationId }, { type: "run", id: invocation.runId }], dedupeKey: `manifest-replayable:${invocation.invocationId}` }, at));
  }

  const durableLog = executionLogForContext(ctx);
  const durableBudgetIndex = buildDurableExecutionIndex(await durableLog.read({ eventTypePrefix: "pam." }));
  for (const budget of deriveBudgetAttentionCandidates(durableBudgetIndex)) {
    candidates.push(attentionCandidate({ severity: budget.severity, kind: budget.kind, title: budget.title, summary: budget.summary, objectRefs: budget.objectRefs, dedupeKey: budget.dedupeKey }, at));
  }

  const existingEvents = await durableLog.read({ eventTypePrefix: "pam.attention." });
  const eventBackedItems = projectAttentionItemsFromEvents(existingEvents);
  const eventBackedDedupeKeys = new Set(eventBackedItems.map(item => item.dedupeKey));
  const existingItems = projectAttentionItemsFromEvents(existingEvents, Object.values(state.attentionItems ?? {}));
  const existingByDedupe = new Map(existingItems.map(item => [item.dedupeKey, item]));
  const byDedupe = new Map(candidates.map(item => [item.dedupeKey, item]));
  for (const candidate of byDedupe.values()) {
    if (!eventBackedDedupeKeys.has(candidate.dedupeKey)) {
      await durableLog.append("pam.attention.created", attentionPayload({ ...candidate, ...existingByDedupe.get(candidate.dedupeKey), itemId: candidate.itemId, dedupeKey: candidate.dedupeKey }) as any, { eventId: `${candidate.itemId}:attention.created`, timestamp: candidate.createdAt });
    }
  }
  for (const existing of existingItems) {
    if (!byDedupe.has(existing.dedupeKey) && existing.status !== "resolved") {
      await durableLog.append("pam.attention.resolved", { attentionItemId: existing.itemId, targetRef: `attentionItem:${existing.itemId}`, operator: "system:auto-retire", resolvedAt: at }, { eventId: `${existing.itemId}:attention.auto_resolved:${at}` });
    }
  }

  const projected = projectAttentionItemsFromEvents(await durableLog.read({ eventTypePrefix: "pam.attention." }), Object.values(state.attentionItems ?? {}));
  await ctx.store.update("attention.cache", state => {
    state.attentionItems = Object.fromEntries(projected.map(item => [item.itemId, item]));
  });
  return projected.sort((a, b) => {
    const rank = { critical: 4, error: 3, warn: 2, info: 1 } as Record<AttentionItem["severity"], number>;
    return rank[b.severity] - rank[a.severity] || b.updatedAt.localeCompare(a.updatedAt);
  });
}

async function projectAttentionItem(ctx: ServiceContext, state: MeshState, ref: PamObjectRef, events: MeshEvent[], edges: PamRelationEdge[]): Promise<PamObjectProjection> {
  const eventItems = projectAttentionItemsFromEvents(await executionLogForContext(ctx).read({ eventTypePrefix: "pam.attention." }), Object.values(state.attentionItems ?? {}));
  const item = eventItems.find(candidate => candidate.itemId === ref.id);
  if (!item) throw new Error(`Unknown attention item: ${ref.id}`);
  return { ref, title: item.title, subtitle: `${item.kind} · ${item.status}`, status: item.status, severity: item.severity, summary: item.summary, provenance: item.objectRefs, relations: item.objectRefs.map(objectRef => ({ label: `affected ${formatPamObjectRef(objectRef)}`, ref: objectRef })), timeline: mergeTimelineEvents([{ id: `attention:${item.itemId}:created`, timestamp: item.createdAt, label: "attention created", refs: [ref, ...item.objectRefs], severity: item.severity }, ...(item.acknowledgedAt ? [{ id: `attention:${item.itemId}:ack`, timestamp: item.acknowledgedAt, label: "attention acknowledged", refs: [ref], severity: "info" as const }] : []), ...(item.resolvedAt ? [{ id: `attention:${item.itemId}:resolved`, timestamp: item.resolvedAt, label: "attention resolved", refs: [ref], severity: "info" as const }] : [])], durableTimeline(buildDurableExecutionIndex(await executionLogForContext(ctx).read({ eventTypePrefix: "pam." })), ref)), actions: await derivePamObjectActions(ctx, ref), sections: [section("Attention", "json", item)], raw: item };
}

function objectRefFromString(value: string | undefined): PamObjectRef | undefined {
  if (!value) return undefined;
  return parsePamObjectRef(value);
}

function durableTimelineRefs(event: { refs: string[]; payload?: unknown }, fallback: PamObjectRef): PamObjectRef[] {
  const refs = [fallback, ...event.refs.map(objectRefFromString).filter(Boolean) as PamObjectRef[]];
  const p = event.payload && typeof event.payload === "object" && !Array.isArray(event.payload) ? event.payload as Record<string, unknown> : {};
  const push = (ref: PamObjectRef | undefined) => { if (ref && !refs.some(existing => refEquals(existing, ref))) refs.push(ref); };
  const stringRef = (value: unknown) => typeof value === "string" ? objectRefFromString(value) : undefined;
  if (typeof p.programRunId === "string") push({ type: "programRun", id: p.programRunId });
  if (typeof p.nodeRunId === "string") push({ type: "nodeRun", id: p.nodeRunId });
  if (typeof p.checkpointId === "string") push({ type: "checkpoint", id: p.checkpointId });
  if (typeof p.ledgerId === "string") push({ type: "budgetLedger", id: p.ledgerId });
  if (typeof p.handleId === "string") push({ type: "contextHandle", id: p.handleId });
  if (typeof p.observationId === "string") push({ type: "observation", id: p.observationId });
  if (typeof p.bindingId === "string") push({ type: "agentSessionBinding", id: p.bindingId });
  if (typeof p.invocationId === "string") push({ type: "invocation", id: p.invocationId });
  if (typeof p.manifestId === "string") push({ type: "manifest", id: p.manifestId });
  for (const value of [p.scopeRef, p.sourceRef, p.resultRef]) push(stringRef(value));
  for (const key of ["refs", "artifactRefs", "contextRefs", "rawOutputRefs", "resultRefs"] as const) if (Array.isArray(p[key])) for (const value of p[key]) push(stringRef(value));
  return refs;
}

function durableTimeline(index: DurableExecutionIndex, ref: PamObjectRef): TimelineEvent[] {
  return (index.timelineByRef.get(formatPamObjectRef(ref)) ?? []).map(event => ({
    id: event.id,
    timestamp: event.timestamp,
    label: event.eventType,
    eventType: event.eventType,
    severity: timelineSeverity(event.eventType),
    refs: durableTimelineRefs(event, ref),
    details: { payload: event.payload }
  })).sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
}

function durableRelation(label: string, ref: PamObjectRef | undefined, relation?: PamRelationEdge["relation"]): PamObjectProjection["relations"][number][] {
  return ref ? [{ label, ref, relation }] : [];
}

function durableRefsFromStrings(values: string[] = []): PamObjectRef[] {
  return values.map(objectRefFromString).filter(Boolean) as PamObjectRef[];
}

function durableCreatedAt(index: DurableExecutionIndex, ref: PamObjectRef): string {
  const key = formatPamObjectRef(ref);
  const timeline = index.timelineByRef.get(key);
  if (timeline?.[0]?.timestamp) return timeline[0].timestamp;
  const object = index.objectsByRef.get(key) as any;
  return object?.createdAt ?? object?.startedAt ?? object?.selectedAt ?? object?.updatedAt ?? new Date(0).toISOString();
}

function durableEdge(edgeId: string, from: PamObjectRef | undefined, to: PamObjectRef | undefined, relation: PamRelationEdge["relation"], createdAt: string, reason?: string, metadata?: Record<string, unknown>): PamRelationEdge | undefined {
  return from && to ? { edgeId, from, to, relation, createdAt, reason, metadata } : undefined;
}

function pushDurableEdge(edges: PamRelationEdge[], edge: PamRelationEdge | undefined): void {
  if (edge && !edges.some(existing => existing.edgeId === edge.edgeId)) edges.push(edge);
}

function durableRelationEdges(index: DurableExecutionIndex): PamRelationEdge[] {
  const edges: PamRelationEdge[] = [];
  for (const run of index.programRunsById.values()) {
    const runRef: PamObjectRef = { type: "programRun", id: run.programRunId };
    pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:caused:parent:${run.parentProgramRunId}`, run.parentProgramRunId ? { type: "programRun", id: run.parentProgramRunId } : undefined, runRef, "caused", run.startedAt, "Child ProgramRun"));
    for (const nodeRunId of run.nodeRunIds) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:contains:nodeRun:${nodeRunId}`, runRef, { type: "nodeRun", id: nodeRunId }, "contains", durableCreatedAt(index, { type: "nodeRun", id: nodeRunId })));
    for (const checkpointId of run.checkpointIds) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:produced:checkpoint:${checkpointId}`, runRef, { type: "checkpoint", id: checkpointId }, "produced", durableCreatedAt(index, { type: "checkpoint", id: checkpointId })));
    if (run.budgetLedgerId) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:governed-by:budgetLedger:${run.budgetLedgerId}`, runRef, { type: "budgetLedger", id: run.budgetLedgerId }, "governed-by", durableCreatedAt(index, { type: "budgetLedger", id: run.budgetLedgerId })));
    for (const contextHandleId of run.contextHandleIds) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:consumed:contextHandle:${contextHandleId}`, runRef, { type: "contextHandle", id: contextHandleId }, "consumed", durableCreatedAt(index, { type: "contextHandle", id: contextHandleId })));
    for (const observationId of run.observationIds) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:produced:observation:${observationId}`, runRef, { type: "observation", id: observationId }, "produced", durableCreatedAt(index, { type: "observation", id: observationId })));
    for (const bindingId of run.sessionBindingIds) pushDurableEdge(edges, durableEdge(`durable:programRun:${run.programRunId}:consumed:agentSessionBinding:${bindingId}`, runRef, { type: "agentSessionBinding", id: bindingId }, "consumed", durableCreatedAt(index, { type: "agentSessionBinding", id: bindingId })));
  }
  for (const node of index.nodeRunsById.values()) {
    const nodeRef: PamObjectRef = { type: "nodeRun", id: node.nodeRunId };
    for (const childId of node.childNodeRunIds) pushDurableEdge(edges, durableEdge(`durable:nodeRun:${node.nodeRunId}:contains:nodeRun:${childId}`, nodeRef, { type: "nodeRun", id: childId }, "contains", durableCreatedAt(index, { type: "nodeRun", id: childId })));
    pushDurableEdge(edges, durableEdge(`durable:programRun:${node.programRunId}:contains:nodeRun:${node.nodeRunId}`, { type: "programRun", id: node.programRunId }, nodeRef, "contains", node.startedAt));
    pushDurableEdge(edges, durableEdge(`durable:nodeRun:${node.nodeRunId}:caused:invocation:${node.invocationId}`, nodeRef, node.invocationId ? { type: "invocation", id: node.invocationId } : undefined, "caused", node.updatedAt));
    pushDurableEdge(edges, durableEdge(`durable:nodeRun:${node.nodeRunId}:produced:manifest:${node.manifestId}`, nodeRef, node.manifestId ? { type: "manifest", id: node.manifestId } : undefined, "produced", node.updatedAt));
  }
  for (const ledger of index.budgetLedgersById.values()) {
    const ledgerRef: PamObjectRef = { type: "budgetLedger", id: ledger.ledgerId };
    pushDurableEdge(edges, durableEdge(`durable:budgetLedger:${ledger.ledgerId}:derived-from:${ledger.parentLedgerId}`, ledgerRef, ledger.parentLedgerId ? { type: "budgetLedger", id: ledger.parentLedgerId } : undefined, "derived-from", ledger.updatedAt));
    pushDurableEdge(edges, durableEdge(`durable:budgetLedger:${ledger.ledgerId}:governs:${ledger.scopeRef}`, objectRefFromString(ledger.scopeRef), ledgerRef, "governed-by", ledger.updatedAt));
  }
  for (const handle of [...index.objectsByRef.values()].filter((value: any) => typeof value?.handleId === "string") as ContextHandleProjection[]) {
    const handleRef: PamObjectRef = { type: "contextHandle", id: handle.handleId };
    pushDurableEdge(edges, durableEdge(`durable:contextHandle:${handle.handleId}:derived-from:${handle.sourceRef}`, handleRef, objectRefFromString(handle.sourceRef), "derived-from", handle.createdAt));
    for (const opRef of durableRefsFromStrings(handle.operations.flatMap(op => [op.resultRef, ...(op.resultRefs ?? [])].filter(Boolean) as string[]))) pushDurableEdge(edges, durableEdge(`durable:contextHandle:${handle.handleId}:produced:${formatPamObjectRef(opRef)}`, handleRef, opRef, "produced", handle.updatedAt));
  }
  for (const observation of index.observationsById.values()) {
    const observationRef: PamObjectRef = { type: "observation", id: observation.observationId };
    const refs = durableRefsFromStrings([...observation.refs, ...observation.artifactRefs, ...observation.contextRefs, ...observation.rawOutputRefs]);
    for (const objectRef of refs) pushDurableEdge(edges, durableEdge(`durable:observation:${observation.observationId}:rendered-from:${formatPamObjectRef(objectRef)}`, observationRef, objectRef, "rendered-from", observation.createdAt));
    for (const invocationId of observation.childInvocationIds) pushDurableEdge(edges, durableEdge(`durable:observation:${observation.observationId}:caused:invocation:${invocationId}`, observationRef, { type: "invocation", id: invocationId }, "caused", observation.createdAt));
  }
  for (const binding of [...index.objectsByRef.values()].filter((value: any) => typeof value?.bindingId === "string") as AgentSessionBindingProjection[]) {
    pushDurableEdge(edges, durableEdge(`durable:agentSessionBinding:${binding.bindingId}:consumed:agent:${binding.agentId}`, { type: "agentSessionBinding", id: binding.bindingId }, binding.agentId ? { type: "agent", id: binding.agentId } : undefined, "consumed", binding.selectedAt));
  }
  return edges.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.edgeId.localeCompare(b.edgeId));
}

function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function durableArtifactRefs(observations: ObservationEnvelopeProjection[]): string[] {
  return [...new Set(observations.flatMap(observation => [...observation.artifactRefs, ...observation.rawOutputRefs, ...observation.refs.filter(ref => ref.startsWith("artifact:"))]))].sort();
}

function budgetSummary(ledgers: BudgetLedgerProjection[]): Record<string, unknown> {
  const used: Record<string, number> = {};
  const max: Record<string, number> = {};
  for (const ledger of ledgers) {
    for (const [key, value] of Object.entries(ledger.used)) used[key] = (used[key] ?? 0) + value;
    for (const [key, value] of Object.entries(ledger.max ?? {})) max[key] = (max[key] ?? 0) + value;
  }
  return { ledgers: ledgers.map(ledger => ({ ledgerId: ledger.ledgerId, status: ledger.status, used: ledger.used, max: ledger.max, remaining: ledger.remaining })), used, max: Object.keys(max).length ? max : undefined };
}

function terminalOutput(index: DurableExecutionIndex, programRunId: string): Record<string, unknown> {
  const terminal = index.events
    .filter(event => event.causality?.programRunId === programRunId && (event.eventType === "pam.program_run.completed" || event.eventType === "pam.program_run.failed" || event.eventType === "pam.program_run.cancelled"))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.eventId.localeCompare(b.eventId))
    .at(-1);
  return jsonObject(jsonObject(terminal?.payload).output);
}

function checkpointMetadata(checkpoint: CheckpointProjection | undefined): Record<string, unknown> {
  return jsonObject(checkpoint?.metadata);
}

function durableEventProgramRunId(event: PamExecutionEvent): string | undefined {
  return event.causality?.programRunId ?? (typeof jsonObject(event.payload).programRunId === "string" ? jsonObject(event.payload).programRunId as string : undefined);
}

function pamLoopProjectionSections(index: DurableExecutionIndex, run: ProgramRunProjection, nodes: NodeRunProjection[], checkpoints: CheckpointProjection[], observations: ObservationEnvelopeProjection[], budgets: BudgetLedgerProjection[]): NonNullable<PamObjectProjection["sections"]> {
  const iterationEvents = index.events
    .filter(event => event.eventType === "pam.loop.iteration_completed" && durableEventProgramRunId(event) === run.programRunId && jsonObject(event.payload).loopKind === "pamLoop")
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.eventId.localeCompare(b.eventId));
  const iterationNodeIds = new Set(iterationEvents.map(event => typeof jsonObject(event.payload).nodeRunId === "string" ? jsonObject(event.payload).nodeRunId as string : event.causality?.nodeRunId).filter(Boolean) as string[]);
  const checkpointRows = checkpoints.filter(checkpoint => iterationNodeIds.has(checkpoint.nodeRunId ?? "") || jsonObject(checkpoint.metadata).loopKind === "pamLoop");
  const observationRows = observations.filter(observation => iterationNodeIds.has(observation.nodeRunId ?? "") || jsonObject(observation.metadata).loopKind === "pamLoop");
  if (!iterationEvents.length && !checkpointRows.length && !observationRows.length) return [];
  const output = { ...terminalOutput(index, run.programRunId), ...jsonObject(run.output) };
  const iterationRows = iterationEvents.map(event => {
    const p = jsonObject(event.payload);
    const nodeRunId = typeof p.nodeRunId === "string" ? p.nodeRunId : event.causality?.nodeRunId;
    return {
      iteration: p.iteration,
      nodeRunId,
      status: p.status,
      itemId: p.itemId,
      itemSummary: p.itemSummary,
      done: p.done,
      summary: p.summary,
      error: p.error,
      checkpointId: checkpointRows.find(checkpoint => checkpoint.nodeRunId === nodeRunId)?.checkpointId,
      observationIds: observationRows.filter(observation => observation.nodeRunId === nodeRunId).map(observation => observation.observationId)
    };
  });
  const childRefs = [...new Set([
    ...nodes.filter(node => !iterationNodeIds.has(node.nodeRunId) && node.invocationId).map(node => `invocation:${node.invocationId}`),
    ...observationRows.flatMap(observation => observation.childInvocationIds.map(id => `invocation:${id}`))
  ])].sort();
  return [
    section("PamLoop status", "json", { programRunId: run.programRunId, programId: run.programId, status: output.status ?? run.status, iterations: output.iterations ?? iterationRows.length, checkpoints: checkpointRows.length, observations: observationRows.length, childRefs: childRefs.length }),
    section("PamLoop work items", "table", iterationRows),
    section("PamLoop checkpoints", "table", checkpointRows),
    section("PamLoop observations", "table", observationRows),
    section("PamLoop budget summary", "json", budgetSummary(budgets)),
    section("PamLoop artifact refs", "list", durableArtifactRefs(observationRows)),
    section("PamLoop child refs", "list", childRefs)
  ];
}

function loopProjectionSections(index: DurableExecutionIndex, run: ProgramRunProjection, nodes: NodeRunProjection[], checkpoints: CheckpointProjection[], observations: ObservationEnvelopeProjection[], budgets: BudgetLedgerProjection[]): NonNullable<PamObjectProjection["sections"]> {
  const iterationNodes = nodes.filter(node => node.nodeType === "std.ralph.iteration");
  const reflectionNodes = nodes.filter(node => node.nodeType === "std.ralph.reflection");
  const output = { ...terminalOutput(index, run.programRunId), ...jsonObject(run.output) };
  const input = jsonObject(run.input);
  const checkpointRows = checkpoints.filter(checkpoint => checkpoint.nodeRunId && (iterationNodes.some(node => node.nodeRunId === checkpoint.nodeRunId) || reflectionNodes.some(node => node.nodeRunId === checkpoint.nodeRunId)));
  const latestCheckpointMetadata = checkpointMetadata(checkpointRows.at(-1));
  const firstIterationInput = jsonObject(iterationNodes[0]?.input);
  return [
    section("Loop status", "json", { programRunId: run.programRunId, programId: run.programId, status: output.status ?? run.status, iterations: output.iterations ?? iterationNodes.length, task: input.task ?? firstIterationInput.task ?? latestCheckpointMetadata.taskTitle, taskArtifactRef: input.taskArtifactRef ?? latestCheckpointMetadata.taskArtifactRef, checklist: output.checklist ?? input.checklist ?? latestCheckpointMetadata.checklist, checkpoints: checkpointRows.length, observations: observations.length }),
    section("Loop iterations", "table", iterationNodes.map(node => ({ nodeRunId: node.nodeRunId, status: node.status, iteration: jsonObject(node.input).iteration ?? jsonObject(node.output).iteration, checkpointId: checkpoints.find(checkpoint => checkpoint.nodeRunId === node.nodeRunId)?.checkpointId, observationIds: observations.filter(observation => observation.nodeRunId === node.nodeRunId).map(observation => observation.observationId), error: node.error }))),
    section("Loop reflections", "table", reflectionNodes.map(node => ({ nodeRunId: node.nodeRunId, status: node.status, iteration: jsonObject(node.input).iteration ?? jsonObject(node.output).iteration, checkpointId: checkpoints.find(checkpoint => checkpoint.nodeRunId === node.nodeRunId)?.checkpointId, observationIds: observations.filter(observation => observation.nodeRunId === node.nodeRunId).map(observation => observation.observationId) }))),
    section("Loop checkpoints", "table", checkpointRows),
    section("Loop budget summary", "json", budgetSummary(budgets)),
    section("Loop artifact refs", "list", durableArtifactRefs(observations))
  ];
}

function pamWorklistIds(index: DurableExecutionIndex, run: ProgramRunProjection): string[] {
  const ids = new Set<string>((index.worklistItemsByRun.get(run.programRunId) ?? []).map(item => item.worklistId));
  for (const worklist of index.worklistsById.values()) if (worklist.programRunId === run.programRunId) ids.add(worklist.worklistId);
  for (const observation of index.observationsById.values()) {
    if (observation.programRunId !== run.programRunId) continue;
    const metadata = jsonObject(observation.metadata);
    const pam = jsonObject(metadata.pamWorklist);
    if (typeof pam.worklistId === "string") ids.add(pam.worklistId);
  }
  return [...ids].sort();
}

function pamWorklistProjectionSections(index: DurableExecutionIndex, run: ProgramRunProjection, contexts: ContextHandleProjection[], observations: ObservationEnvelopeProjection[], budgets: BudgetLedgerProjection[]): NonNullable<PamObjectProjection["sections"]> {
  const ids = pamWorklistIds(index, run);
  if (!ids.length) return [];
  const projections = ids.map(id => projectPamWorklist(index, id, run.programRunId));
  const rows = projections.flatMap(projection => Object.values(projection.itemsById).map(item => ({ worklistId: projection.worklistId, itemId: item.itemId, parentItemId: item.parentItemId, depth: item.depth, ordinal: item.ordinal, status: item.status, nodeRunId: item.nodeRunId, profileNodeRunId: item.profileNodeRunId, contextHandleId: item.contextHandleId, sessionBindingId: item.sessionBindingId, childItemIds: item.childItemIds, summary: item.summary, error: item.error })));
  const observationIds = new Set(projections.flatMap(projection => projection.observations));
  const worklistObservations = observations.filter(observation => observationIds.has(observation.observationId));
  const worklistContexts = contexts.filter(handle => rows.some(row => row.contextHandleId === handle.handleId || row.nodeRunId === handle.nodeRunId || row.profileNodeRunId === handle.nodeRunId));
  return [
    section("PamWorklist", "json", { programRunId: run.programRunId, worklistIds: ids, status: projections.length === 1 ? projections[0].status : undefined, items: rows.length, frontier: projections.reduce((sum, projection) => sum + projection.frontier.length, 0), running: projections.reduce((sum, projection) => sum + projection.running.length, 0), completed: projections.reduce((sum, projection) => sum + projection.completed.length, 0), failed: projections.reduce((sum, projection) => sum + projection.failed.length, 0), skipped: projections.reduce((sum, projection) => sum + projection.skipped.length, 0), observations: worklistObservations.length }),
    section("PamWorklist frontier", "table", rows.filter(row => row.status === "pending")),
    section("PamWorklist running", "table", rows.filter(row => row.status === "running")),
    section("PamWorklist completed", "table", rows.filter(row => row.status === "completed")),
    section("PamWorklist failed", "table", rows.filter(row => ["failed", "blocked", "cancelled", "paused", "output_invalid", "timeout"].includes(String(row.status)))),
    section("PamWorklist skipped", "table", rows.filter(row => row.status === "skipped")),
    section("PamWorklist observations", "table", worklistObservations),
    section("PamWorklist context inspectors", "table", worklistContexts.map(handle => ({ handleId: handle.handleId, kind: handle.kind, sourceRef: handle.sourceRef, operations: handle.operations.length, lastOperation: handle.operations.at(-1)?.eventType, resultRefs: handle.operations.flatMap(op => [op.resultRef, ...(op.resultRefs ?? [])].filter(Boolean)) }))),
    section("PamWorklist budget summary", "json", budgetSummary(budgets)),
    section("PamWorklist artifact refs", "list", durableArtifactRefs(worklistObservations))
  ];
}

function rlmWorkspaceId(index: DurableExecutionIndex, run: ProgramRunProjection): string | undefined {
  const input = jsonObject(run.input);
  if (typeof input.workspaceId === "string") return input.workspaceId;
  const started = index.events.find(event => event.eventType === "pam.program_run.started" && event.causality?.programRunId === run.programRunId);
  const startedInput = jsonObject(jsonObject(started?.payload).input);
  if (typeof startedInput.workspaceId === "string") return startedInput.workspaceId;
  for (const observation of index.observationsById.values()) {
    if (observation.programRunId !== run.programRunId) continue;
    const rlm = jsonObject(jsonObject(observation.metadata).rlmWorkspace);
    if (typeof rlm.workspaceId === "string") return rlm.workspaceId;
  }
  return run.programId === "std.rlm.workspace" ? run.programRunId : undefined;
}

function rlmProjectionSections(index: DurableExecutionIndex, run: ProgramRunProjection, contexts: ContextHandleProjection[], observations: ObservationEnvelopeProjection[], budgets: BudgetLedgerProjection[]): NonNullable<PamObjectProjection["sections"]> {
  const workspaceId = rlmWorkspaceId(index, run);
  if (!workspaceId) return [];
  const workspace = projectRlmWorkspace(index, workspaceId, run.programRunId);
  return [
    section("RLM workspace", "json", { workspaceId: workspace.workspaceId, programRunId: workspace.programRunId, status: terminalOutput(index, run.programRunId).status ?? jsonObject(run.output).status ?? (workspace.frontier.length && workspace.status === "succeeded" ? "exhausted" : workspace.status), task: jsonObject(run.input).task, processed: terminalOutput(index, run.programRunId).processed ?? jsonObject(run.output).processed ?? workspace.completed.length + workspace.failed.length, observations: workspace.observations.length }),
    section("RLM frontier", "table", workspace.frontier),
    section("RLM completed", "table", workspace.completed),
    section("RLM failed", "table", workspace.failed),
    section("RLM observations", "table", observations.filter(observation => workspace.observations.includes(observation.observationId))),
    section("RLM context inspectors", "table", contexts.map(handle => ({ handleId: handle.handleId, kind: handle.kind, sourceRef: handle.sourceRef, operations: handle.operations.length, lastOperation: handle.operations.at(-1)?.eventType, resultRefs: handle.operations.flatMap(op => [op.resultRef, ...(op.resultRefs ?? [])].filter(Boolean)) }))),
    section("RLM budget summary", "json", budgetSummary(budgets)),
    section("RLM artifact refs", "list", durableArtifactRefs(observations))
  ];
}

function specializedProgramRunSections(index: DurableExecutionIndex, run: ProgramRunProjection, nodes: NodeRunProjection[], checkpoints: CheckpointProjection[], contexts: ContextHandleProjection[], observations: ObservationEnvelopeProjection[], budgets: BudgetLedgerProjection[]): NonNullable<PamObjectProjection["sections"]> {
  const sections: NonNullable<PamObjectProjection["sections"]> = [];
  sections.push(...pamLoopProjectionSections(index, run, nodes, checkpoints, observations, budgets));
  sections.push(...pamWorklistProjectionSections(index, run, contexts, observations, budgets));
  if (nodes.some(node => node.nodeType?.startsWith("std.ralph"))) sections.push(...loopProjectionSections(index, run, nodes, checkpoints, observations, budgets));
  if (run.programId === "std.rlm.workspace" || rlmWorkspaceId(index, run)) sections.push(...rlmProjectionSections(index, run, contexts, observations, budgets));
  return sections;
}

function projectProgramRunObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const run = index.programRunsById.get(ref.id);
  if (!run) throw new Error(`Unknown ProgramRun: ${ref.id}`);
  const nodes = index.nodeRunsByProgramRun.get(run.programRunId) ?? [];
  const checkpoints = index.checkpointsByRun.get(run.programRunId) ?? [];
  const contexts = index.contextHandlesByRun.get(run.programRunId) ?? [];
  const sessions = index.sessionBindingsByRun.get(run.programRunId) ?? [];
  const observations = run.observationIds.map(id => index.observationsById.get(id)).filter(Boolean) as ObservationEnvelopeProjection[];
  const budgets = [...index.budgetLedgersById.values()].filter(ledger => ledger.programRunId === run.programRunId || ledger.scopeRef === formatPamObjectRef(ref));
  const relations = [
    ...durableRelation("parent ProgramRun", run.parentProgramRunId ? { type: "programRun", id: run.parentProgramRunId } : undefined, "caused"),
    ...nodes.map(node => ({ label: `contains nodeRun:${node.nodeRunId}`, ref: { type: "nodeRun", id: node.nodeRunId } as PamObjectRef, relation: "contains" as const })),
    ...checkpoints.map(cp => ({ label: `checkpoint ${cp.label ?? cp.checkpointId}`, ref: { type: "checkpoint", id: cp.checkpointId } as PamObjectRef, relation: "produced" as const })),
    ...budgets.map(ledger => ({ label: `budget ${ledger.status ?? "ok"}`, ref: { type: "budgetLedger", id: ledger.ledgerId } as PamObjectRef, relation: "governed-by" as const })),
    ...contexts.map(handle => ({ label: `context ${handle.kind ?? "handle"}`, ref: { type: "contextHandle", id: handle.handleId } as PamObjectRef, relation: "consumed" as const })),
    ...observations.map(observation => ({ label: `observation ${observation.status}`, ref: { type: "observation", id: observation.observationId } as PamObjectRef, relation: "produced" as const })),
    ...sessions.map(binding => ({ label: `session ${binding.mode}`, ref: { type: "agentSessionBinding", id: binding.bindingId } as PamObjectRef, relation: "consumed" as const }))
  ];
  return Promise.resolve({
    ref,
    title: `ProgramRun ${run.programRunId}`,
    subtitle: `${run.status}${run.programId ? ` · ${run.programId}` : ""}`,
    status: run.status,
    severity: severityForStatus(run.status),
    summary: `${nodes.length} node(s), ${checkpoints.length} checkpoint(s), ${observations.length} observation(s)`,
    provenance: run.parentProgramRunId ? [{ type: "programRun", id: run.parentProgramRunId } as PamObjectRef] : [],
    relations,
    timeline: durableTimeline(index, ref),
    actions: [],
    sections: [
      section("Overview", "json", run),
      ...specializedProgramRunSections(index, run, nodes, checkpoints, contexts, observations, budgets),
      section("Nodes", "table", nodes),
      section("Checkpoints", "table", checkpoints),
      section("Budgets", "table", budgets),
      section("Context handles", "table", contexts),
      section("Observations", "table", observations),
      section("Agent sessions", "table", sessions),
      section("Recent durable events", "table", durableTimeline(index, ref).slice(-20))
    ],
    raw: run
  }).then(async projection => ({ ...projection, actions: await derivePamObjectActions(ctx, ref) }));
}

async function projectNodeRunObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const node = index.nodeRunsById.get(ref.id);
  if (!node) throw new Error(`Unknown NodeRun: ${ref.id}`);
  const childNodes = node.childNodeRunIds.map(id => index.nodeRunsById.get(id)).filter(Boolean) as NodeRunProjection[];
  const observations = [...index.observationsById.values()].filter(obs => obs.nodeRunId === node.nodeRunId);
  const relations = [
    ...durableRelation("ProgramRun", { type: "programRun", id: node.programRunId }, "contains"),
    ...durableRelation("parent NodeRun", node.parentNodeRunId ? { type: "nodeRun", id: node.parentNodeRunId } : undefined, "caused"),
    ...childNodes.map(child => ({ label: `child nodeRun:${child.nodeRunId}`, ref: { type: "nodeRun", id: child.nodeRunId } as PamObjectRef, relation: "contains" as const })),
    ...durableRelation("Invocation", node.invocationId ? { type: "invocation", id: node.invocationId } : undefined, "caused"),
    ...durableRelation("Manifest", node.manifestId ? { type: "manifest", id: node.manifestId } : undefined, "produced"),
    ...observations.map(observation => ({ label: `observation ${observation.status}`, ref: { type: "observation", id: observation.observationId } as PamObjectRef, relation: "produced" as const }))
  ];
  return { ref, title: `NodeRun ${node.nodeRunId}`, subtitle: `${node.status}${node.nodeType ? ` · ${node.nodeType}` : ""}`, status: node.status, severity: severityForStatus(node.status), summary: node.error ?? node.nodeId, provenance: [{ type: "programRun", id: node.programRunId }, ...(node.parentNodeRunId ? [{ type: "nodeRun", id: node.parentNodeRunId } as PamObjectRef] : [])], relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Status", "json", node), section("Input", "json", node.input), section("Output", "json", node.output), section("Children", "table", childNodes), section("Observations", "table", observations), section("Recent durable events", "table", durableTimeline(index, ref).slice(-20))], raw: node };
}

async function projectCheckpointObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const checkpoint = index.objectsByRef.get(formatPamObjectRef(ref)) as CheckpointProjection | undefined;
  if (!checkpoint) throw new Error(`Unknown checkpoint: ${ref.id}`);
  const relations = [...durableRelation("ProgramRun", checkpoint.programRunId ? { type: "programRun", id: checkpoint.programRunId } : undefined, "produced"), ...durableRelation("NodeRun", checkpoint.nodeRunId ? { type: "nodeRun", id: checkpoint.nodeRunId } : undefined, "produced")];
  return { ref, title: `Checkpoint ${checkpoint.checkpointId}`, subtitle: checkpoint.label, status: "snapshot", severity: "info", summary: checkpoint.stateRef, provenance: relations.map(rel => rel.ref), relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Checkpoint", "json", checkpoint)], raw: checkpoint };
}

async function projectBudgetLedgerObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const ledger = index.budgetLedgersById.get(ref.id);
  if (!ledger) throw new Error(`Unknown budget ledger: ${ref.id}`);
  const relations = [...durableRelation("ProgramRun", ledger.programRunId ? { type: "programRun", id: ledger.programRunId } : undefined, "governed-by"), ...durableRelation("NodeRun", ledger.nodeRunId ? { type: "nodeRun", id: ledger.nodeRunId } : undefined, "governed-by"), ...durableRelation("parent budget", ledger.parentLedgerId ? { type: "budgetLedger", id: ledger.parentLedgerId } : undefined, "derived-from"), ...durableRelation("scope", objectRefFromString(ledger.scopeRef), "governed-by")];
  return { ref, title: `Budget ${ledger.ledgerId}`, subtitle: ledger.status ?? "ok", status: ledger.status, severity: ledger.status === "exhausted" ? "error" : ledger.status === "near_exhausted" ? "warn" : "info", summary: `used ${Object.keys(ledger.used).length} budget dimension(s)`, provenance: relations.map(rel => rel.ref), relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Ledger", "json", ledger), section("Limits", "json", { max: ledger.max, used: ledger.used, remaining: ledger.remaining, percentUsed: ledger.percentUsed })], raw: ledger };
}

async function projectContextHandleObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const handle = index.objectsByRef.get(formatPamObjectRef(ref)) as ContextHandleProjection | undefined;
  if (!handle) throw new Error(`Unknown context handle: ${ref.id}`);
  const opRefs = durableRefsFromStrings(handle.operations.flatMap(op => [op.resultRef, ...(op.resultRefs ?? [])].filter(Boolean) as string[]));
  const relations = [...durableRelation("ProgramRun", handle.programRunId ? { type: "programRun", id: handle.programRunId } : undefined, "consumed"), ...durableRelation("NodeRun", handle.nodeRunId ? { type: "nodeRun", id: handle.nodeRunId } : undefined, "consumed"), ...durableRelation("source", objectRefFromString(handle.sourceRef), "derived-from"), ...opRefs.map(opRef => ({ label: `operation result ${formatPamObjectRef(opRef)}`, ref: opRef, relation: "produced" as const }))];
  return { ref, title: `ContextHandle ${handle.handleId}`, subtitle: handle.kind, status: "active", severity: "info", summary: `${handle.operations.length} operation(s)`, provenance: relations.map(rel => rel.ref), relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Context handle", "json", handle), section("Operations", "table", handle.operations)], raw: handle };
}

async function projectObservationObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const observation = index.observationsById.get(ref.id);
  if (!observation) throw new Error(`Unknown observation: ${ref.id}`);
  const refs = durableRefsFromStrings([...observation.refs, ...observation.artifactRefs, ...observation.contextRefs, ...observation.rawOutputRefs]);
  const relations = [...durableRelation("ProgramRun", observation.programRunId ? { type: "programRun", id: observation.programRunId } : undefined, "produced"), ...durableRelation("NodeRun", observation.nodeRunId ? { type: "nodeRun", id: observation.nodeRunId } : undefined, "produced"), ...refs.map(objectRef => ({ label: `ref ${formatPamObjectRef(objectRef)}`, ref: objectRef, relation: "rendered-from" as const })), ...observation.childInvocationIds.map(id => ({ label: `child invocation ${id}`, ref: { type: "invocation", id } as PamObjectRef, relation: "caused" as const }))];
  return { ref, title: `Observation ${observation.observationId}`, subtitle: observation.status, status: observation.status, severity: observation.status === "failed" ? "error" : observation.status === "partial" ? "warn" : "info", summary: observation.summary ?? observation.modelVisibleSummary, provenance: relations.map(rel => rel.ref), relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Summary", "text", observation.summary ?? observation.modelVisibleSummary ?? ""), section("Refs", "list", [...observation.refs, ...observation.artifactRefs, ...observation.contextRefs, ...observation.rawOutputRefs]), section("Envelope", "json", observation)], raw: observation };
}

async function projectAgentSessionBindingObject(ctx: ServiceContext, index: DurableExecutionIndex, ref: PamObjectRef): Promise<PamObjectProjection> {
  const binding = index.objectsByRef.get(formatPamObjectRef(ref)) as AgentSessionBindingProjection | undefined;
  if (!binding) throw new Error(`Unknown agent session binding: ${ref.id}`);
  const relations = [...durableRelation("ProgramRun", binding.programRunId ? { type: "programRun", id: binding.programRunId } : undefined, "consumed"), ...durableRelation("NodeRun", binding.nodeRunId ? { type: "nodeRun", id: binding.nodeRunId } : undefined, "consumed"), ...durableRelation("Agent", binding.agentId ? { type: "agent", id: binding.agentId } : undefined, "consumed")];
  return { ref, title: `AgentSessionBinding ${binding.bindingId}`, subtitle: binding.mode, status: binding.sessionId ? "selected" : "unbound", severity: "info", summary: binding.sessionFile ?? binding.sessionId, provenance: relations.map(rel => rel.ref), relations, timeline: durableTimeline(index, ref), actions: await derivePamObjectActions(ctx, ref), sections: [section("Session binding", "json", binding)], raw: binding };
}

async function projectDurableObject(ctx: ServiceContext, ref: PamObjectRef): Promise<PamObjectProjection> {
  const index = await loadDurableIndex(ctx);
  if (ref.type === "programRun") return projectProgramRunObject(ctx, index, ref);
  if (ref.type === "nodeRun") return projectNodeRunObject(ctx, index, ref);
  if (ref.type === "checkpoint") return projectCheckpointObject(ctx, index, ref);
  if (ref.type === "budgetLedger") return projectBudgetLedgerObject(ctx, index, ref);
  if (ref.type === "contextHandle") return projectContextHandleObject(ctx, index, ref);
  if (ref.type === "observation") return projectObservationObject(ctx, index, ref);
  if (ref.type === "agentSessionBinding") return projectAgentSessionBindingObject(ctx, index, ref);
  throw new Error(`Unsupported durable PAM object type: ${ref.type}`);
}

export async function inspectPamObject(ctx: ServiceContext, ref: PamObjectRef): Promise<PamObjectProjection> {
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const events = await loadRecentEvents(ctx);
  const edges = await allRelations(ctx);
  if (ref.type === "run") return projectRun(ctx, state, ref, events, edges);
  if (ref.type === "task") return projectTask(ctx, state, ref, events, edges);
  if (ref.type === "invocation") return projectInvocation(ctx, state, ref, events, edges);
  if (ref.type === "manifest") return projectManifest(ctx, state, ref, events, edges);
  if (ref.type === "agent") return projectAgent(ctx, state, ref, events, edges);
  if (ref.type === "revision") return projectRevision(ctx, state, ref, events, edges);
  if (ref.type === "program") return projectProgram(ctx, ref, events, edges);
  if (ref.type === "policy") return projectPolicy(ctx, state, ref, events, edges);
  if (ref.type === "artifact") return projectArtifact(ctx, state, ref, events, edges);
  if (ref.type === "flowGraph") return projectFlowGraph(ctx, state, ref, events, edges);
  if (ref.type === "attentionItem") return projectAttentionItem(ctx, state, ref, events, edges);
  if (isDurableObjectType(ref.type)) return projectDurableObject(ctx, ref);
  throw new Error(`Unsupported PAM object type: ${(ref as PamObjectRef).type}`);
}

async function manifestIdsFromDir(ctx: ServiceContext): Promise<string[]> {
  const entries = await readdir(ctx.store.invocationManifestsDir).catch(() => [] as string[]);
  return entries.filter(name => name.endsWith(".json")).map(name => name.slice(0, -5));
}

export async function refsForType(ctx: ServiceContext, state: MeshState, type: PamObjectType): Promise<PamObjectRef[]> {
  if (type === "run") return Object.keys(state.runs).map(id => ({ type, id }));
  if (type === "task") return Object.keys(state.tasks).map(id => ({ type, id }));
  if (type === "invocation") return Object.keys(state.invocations ?? {}).map(id => ({ type, id }));
  if (type === "manifest") return [...new Set([...Object.keys(state.invocations ?? {}).filter(id => Boolean(state.invocations?.[id]?.manifestRef)), ...await manifestIdsFromDir(ctx)])].map(id => ({ type, id }));
  if (type === "agent") return [...new Set([...Object.keys(state.agents), ...Object.keys(state.typedRegistry?.agents ?? {})])].map(id => ({ type, id }));
  if (type === "revision") return Object.keys(state.typedAgentRevisions ?? {}).map(id => ({ type, id }));
  if (type === "policy") return [...new Set([...Object.keys(builtinPolicies), ...Object.keys(state.typedRegistry?.policies ?? {})])].map(id => ({ type, id }));
  if (type === "program") return (await listProgramsService(ctx)).map(program => ({ type, id: program.id }));
  if (type === "artifact") return Object.keys(state.artifacts).map(id => ({ type, id }));
  if (type === "flowGraph") return Object.keys(state.flowGraphs ?? {}).map(id => ({ type, id }));
  if (type === "attentionItem") return Object.keys(state.attentionItems ?? {}).map(id => ({ type, id }));
  if (isDurableObjectType(type)) {
    const index = await loadDurableIndex(ctx);
    if (type === "programRun") return [...index.programRunsById.keys()].map(id => ({ type, id }));
    if (type === "nodeRun") return [...index.nodeRunsById.keys()].map(id => ({ type, id }));
    if (type === "budgetLedger") return [...index.budgetLedgersById.keys()].map(id => ({ type, id }));
    if (type === "observation") return [...index.observationsById.keys()].map(id => ({ type, id }));
    return [...index.objectsByRef.keys()].map(objectRefFromString).filter((ref): ref is PamObjectRef => Boolean(ref && ref.type === type));
  }
  return [];
}

export async function listPamObjects(ctx: ServiceContext, type: PamObjectType, options: { limit?: number; query?: string } = {}): Promise<PamObjectProjection[]> {
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const refs = await refsForType(ctx, state, type);
  const projections = [] as PamObjectProjection[];
  for (const ref of refs) {
    try { projections.push(await inspectPamObject(ctx, ref)); }
    catch { /* skip broken refs in list views */ }
    if (options.limit && projections.length >= options.limit) break;
  }
  const query = options.query?.toLowerCase();
  return query ? projections.filter(proj => JSON.stringify({ title: proj.title, subtitle: proj.subtitle, status: proj.status, summary: proj.summary, ref: proj.ref }).toLowerCase().includes(query)) : projections;
}

export async function searchPamObjects(ctx: ServiceContext, query: string, options: { types?: PamObjectType[]; limit?: number } = {}): Promise<PamObjectProjection[]> {
  const types = options.types ?? ["run", "task", "invocation", "manifest", "agent", "revision", "policy", "program", "artifact", "flowGraph", "attentionItem", "programRun", "nodeRun", "checkpoint", "budgetLedger", "contextHandle", "observation", "agentSessionBinding"];
  const results: PamObjectProjection[] = [];
  const add = (projection: PamObjectProjection): boolean => {
    if (!results.some(existing => refEquals(existing.ref, projection.ref))) results.push(projection);
    return Boolean(options.limit && results.length >= options.limit);
  };
  for (const type of types) {
    for (const projection of await listPamObjects(ctx, type)) {
      const haystack = JSON.stringify({ ref: formatPamObjectRef(projection.ref), title: projection.title, subtitle: projection.subtitle, status: projection.status, summary: projection.summary, sections: projection.sections }).toLowerCase();
      if (!query || haystack.includes(query.toLowerCase())) if (add(projection)) return results;
    }
  }
  const needle = query.toLowerCase();
  if (query) {
    for (const event of await loadRecentEvents(ctx, 1000)) {
      const eventHaystack = JSON.stringify(event).toLowerCase();
      if (!eventHaystack.includes(needle)) continue;
      for (const ref of eventRefs(event)) {
        if (options.types && !options.types.includes(ref.type)) continue;
        try { if (add(await inspectPamObject(ctx, ref))) return results; }
        catch { /* skip refs only present in event logs */ }
      }
    }
  }
  return results;
}

function cachedAttentionProjection(item: AttentionItem): PamObjectProjection {
  const ref: PamObjectRef = { type: "attentionItem", id: item.itemId };
  return { ref, title: item.title, subtitle: `${item.kind} · ${item.status}`, status: item.status, severity: item.severity, summary: item.summary, provenance: item.objectRefs, relations: item.objectRefs.map(objectRef => ({ label: `affected ${formatPamObjectRef(objectRef)}`, ref: objectRef })), timeline: [{ id: `attention:${item.itemId}:cached`, timestamp: item.updatedAt, label: "attention cached", refs: [ref, ...item.objectRefs], severity: item.severity }], actions: [], sections: [section("Attention", "json", item)], raw: item };
}

export async function cachedAttentionProjectionService(ctx: ServiceContext, options: { includeResolved?: boolean; limit?: number } = {}): Promise<PamObjectProjection[]> {
  return (await ctx.store.listAttentionItems(options)).map(cachedAttentionProjection);
}

export async function attentionProjectionService(ctx: ServiceContext, options: { includeResolved?: boolean; limit?: number } = {}): Promise<PamObjectProjection[]> {
  await deriveAttentionItems(ctx);
  const items = await listPamObjects(ctx, "attentionItem");
  const filtered = options.includeResolved ? items : items.filter(item => item.status !== "resolved");
  const rank = { critical: 4, error: 3, warn: 2, info: 1 } as Record<NonNullable<PamObjectProjection["severity"]>, number>;
  return filtered.sort((a, b) => (rank[b.severity ?? "info"] - rank[a.severity ?? "info"]) || String(b.status).localeCompare(String(a.status))).slice(0, options.limit ?? filtered.length);
}

function topologyMark(status?: string): string { return ["failed", "blocked", "output_invalid"].includes(status ?? "") ? "!" : ["running", "queued", "open", "paused"].includes(status ?? "") ? "~" : "✓"; }

function durableNodeLine(node: NodeRunProjection, depth: number, via?: string): string {
  const prefix = "  ".repeat(depth);
  const relation = via ? ` ${via}→` : "";
  const label = node.nodeId ? ` ${node.nodeId}` : "";
  return `${prefix}${topologyMark(node.status)}${relation} nodeRun:${node.nodeRunId}${node.nodeType ? ` ${node.nodeType}` : ""}${label} [${node.status}]`;
}

function durableTopologyLines(index: DurableExecutionIndex, ref: PamObjectRef): string[] {
  const lines: string[] = [];
  const seenNodes = new Set<string>();
  const visitNode = (node: NodeRunProjection, depth: number, via?: string) => {
    lines.push(durableNodeLine(node, depth, via));
    if (seenNodes.has(node.nodeRunId)) return;
    seenNodes.add(node.nodeRunId);
    if (node.invocationId) lines.push(`${"  ".repeat(depth + 1)}• invocation:${node.invocationId}`);
    if (node.manifestId) lines.push(`${"  ".repeat(depth + 1)}• manifest:${node.manifestId}`);
    for (const childId of node.childNodeRunIds) {
      const child = index.nodeRunsById.get(childId);
      if (child) visitNode(child, depth + 1, "child");
      else lines.push(`${"  ".repeat(depth + 1)}? child→ nodeRun:${childId}`);
    }
  };
  const visitProgram = (run: ProgramRunProjection, depth: number, via?: string) => {
    const prefix = "  ".repeat(depth);
    const relation = via ? ` ${via}→` : "";
    lines.push(`${prefix}${topologyMark(run.status)}${relation} programRun:${run.programRunId}${run.programId ? ` ${run.programId}` : ""} [${run.status}]`);
    for (const nodeId of run.rootNodeRunIds) {
      const node = index.nodeRunsById.get(nodeId);
      if (node) visitNode(node, depth + 1);
      else lines.push(`${"  ".repeat(depth + 1)}? nodeRun:${nodeId}`);
    }
    for (const child of [...index.programRunsById.values()].filter(candidate => candidate.parentProgramRunId === run.programRunId).sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.programRunId.localeCompare(b.programRunId))) visitProgram(child, depth + 1, "child");
  };
  if (ref.type === "programRun") {
    const run = index.programRunsById.get(ref.id);
    if (!run) return [`programRun ${ref.id} not found`];
    visitProgram(run, 0);
    return lines;
  }
  if (ref.type === "nodeRun") {
    const node = index.nodeRunsById.get(ref.id);
    if (!node) return [`nodeRun ${ref.id} not found`];
    visitNode(node, 0);
    return lines;
  }
  return [];
}

function topologyLinesForProjection(projection: PamObjectProjection, state?: MeshState): string[] {
  const raw = projection.raw as any;
  if (Array.isArray(raw?.nodes)) {
    const edges = Array.isArray(raw?.edges) ? raw.edges : [];
    const nodes = new Map(raw.nodes.map((node: any) => [node.id, node]));
    const children = new Map<string, any[]>();
    const targets = new Set<string>();
    for (const edge of edges) { children.set(edge.from, [...(children.get(edge.from) ?? []), edge]); targets.add(edge.to); }
    const roots = raw.nodes.filter((node: any) => !targets.has(node.id));
    const lines = [`flowGraph ${raw.graphId ?? projection.ref.id}`];
    const visit = (node: any, depth: number, via?: string, seen = new Set<string>()) => {
      const prefix = "  ".repeat(depth);
      const relation = via ? ` ${via}→` : "";
      lines.push(`${prefix}${topologyMark(node.status)}${relation} ${node.id} ${node.label ?? node.type}${node.status ? ` [${node.status}]` : ""}`);
      if (seen.has(node.id)) return;
      seen.add(node.id);
      for (const edge of children.get(node.id) ?? []) {
        const child = nodes.get(edge.to);
        if (child) visit(child, depth + 1, `-${edge.type ?? "edge"}`, new Set(seen));
        else lines.push(`${"  ".repeat(depth + 1)}? -${edge.type ?? "edge"}→ ${edge.to}`);
      }
    };
    for (const root of roots.length ? roots : raw.nodes) visit(root, 0);
    return lines;
  }
  if (state && projection.ref.type === "run") {
    const run = state.runs[projection.ref.id];
    const lines = [`run ${projection.ref.id}${run?.status ? ` [${run.status}]` : ""}`];
    for (const task of Object.values(state.tasks).filter(task => task.runId === projection.ref.id)) {
      lines.push(`${topologyMark(task.status)} task:${task.taskId} ${task.agentId} [${task.status}]`);
      for (const invocation of Object.values(state.invocations ?? {}).filter(inv => inv.taskId === task.taskId && !inv.parentInvocationId)) {
        lines.push(`  ${topologyMark(invocation.status)} invocation:${invocation.invocationId} ${invocation.targetAgentId} [${invocation.status}]`);
        for (const child of Object.values(state.invocations ?? {}).filter(inv => inv.parentInvocationId === invocation.invocationId)) lines.push(`    ${topologyMark(child.status)} invocation:${child.invocationId} ${child.targetAgentId} [${child.status}]`);
      }
    }
    return lines;
  }
  if (state && projection.ref.type === "invocation") {
    const root = state.invocations?.[projection.ref.id];
    if (root) return [`${topologyMark(root.status)} invocation:${root.invocationId} ${root.targetAgentId} [${root.status}]`, ...Object.values(state.invocations ?? {}).filter(inv => inv.parentInvocationId === root.invocationId).map(child => `  ${topologyMark(child.status)} invocation:${child.invocationId} ${child.targetAgentId} [${child.status}]`)];
  }
  return projection.relations.map(rel => `${rel.relation ?? "related"}: ${rel.label}`);
}

export async function topologyProjectionService(ctx: ServiceContext, ref: PamObjectRef): Promise<PamObjectProjection> {
  const projection = await inspectPamObject(ctx, ref);
  const state = await new RuntimeRepo(ctx.store).readRuntimeState();
  const topology = ref.type === "programRun" || ref.type === "nodeRun" ? durableTopologyLines(await loadDurableIndex(ctx), ref) : topologyLinesForProjection(projection, state);
  return { ...projection, title: `Topology · ${projection.title}`, sections: [section("Topology tree", "list", topology), section("Topology relations", "list", projection.relations), ...(projection.sections ?? [])] };
}

export async function timelineProjectionService(ctx: ServiceContext, ref: PamObjectRef): Promise<TimelineEvent[]> {
  return (await inspectPamObject(ctx, ref)).timeline;
}

export async function lineageProjectionService(ctx: ServiceContext, ref: PamObjectRef): Promise<{ root: PamObjectRef; edges: PamRelationEdge[]; nodes: PamObjectProjection[] }> {
  const durableIndex = await loadDurableIndex(ctx);
  const all = [...await allRelations(ctx), ...durableRelationEdges(durableIndex)];
  const maxDepth = 6;
  const selected = new Map<string, PamRelationEdge>();
  const seen = new Set<string>();
  const queue: Array<{ ref: PamObjectRef; depth: number }> = [{ ref, depth: 0 }];
  while (queue.length) {
    const current = queue.shift()!;
    const key = formatPamObjectRef(current.ref);
    if (seen.has(key) || current.depth > maxDepth) continue;
    seen.add(key);
    for (const edge of all.filter(edge => refEquals(edge.from, current.ref) || refEquals(edge.to, current.ref))) {
      selected.set(edge.edgeId, edge);
      const next = refEquals(edge.from, current.ref) ? edge.to : edge.from;
      if (!seen.has(formatPamObjectRef(next)) && current.depth < maxDepth) queue.push({ ref: next, depth: current.depth + 1 });
    }
  }
  const edges = [...selected.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.edgeId.localeCompare(b.edgeId));
  const nodeRefs = [ref, ...edges.flatMap(edge => [edge.from, edge.to])].filter((candidate, index, refs) => refs.findIndex(other => refEquals(other, candidate)) === index);
  const nodes: PamObjectProjection[] = [];
  for (const nodeRef of nodeRefs) {
    try { nodes.push(await inspectPamObject(ctx, nodeRef)); }
    catch { nodes.push({ ref: nodeRef, title: formatPamObjectRef(nodeRef), provenance: [], relations: [], timeline: [], actions: [] }); }
  }
  return { root: ref, edges, nodes };
}
