import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { MeshStore } from "../../store";
import type { AgentImportMetadata, AgentInvocation, AgentMessage, AgentRecord, AgentSessionRef, ArtifactLink, AttachmentRecord, BackgroundInvocation, ExecutionPolicy, FlowGraphRecord, InvocationManifestRef, Json, MeshRun, MeshState, MeshTask, StructuredOutputResult } from "../../types";
import type { PamObjectRef, PamRelationEdge } from "../objects";
import { formatPamObjectRef, parsePamObjectRef, refEquals } from "../objects";
import { MeshStoreExecutionLog, type PamExecutionLog } from "../../kernel";
import { currentServiceContextOptions } from "../../services/context";
import { id, inferMimeType, now, REDACTED, sha256File } from "./storeCore";

function deriveRunStatus(tasks: MeshTask[]): MeshRun["status"] { if (tasks.some(t => t.status === "blocked")) return "blocked"; if (tasks.some(t => t.status === "failed")) return "failed"; if (tasks.some(t => t.status === "cancelled")) return "cancelled"; if (tasks.some(t => t.status === "running")) return "running"; if (tasks.some(t => t.status === "queued")) return "open"; return tasks.length ? "succeeded" : "open"; }

type CreateAgentArgs = { agentId?: string; role: string; cwd?: string; sessionPath?: string; sessionId?: string; sessionRoot?: string; model?: string; profile?: string; systemPrompt?: string; maxDepth?: number; importMetadata?: AgentImportMetadata; executionPolicy?: ExecutionPolicy };
type CreateTaskArgs = { agentId: string; prompt: string; runId?: string; parentTaskId?: string; attachmentIds?: string[]; executionPolicy?: ExecutionPolicy };

function objectRecord(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }

function durableRelationEventsToEdges(events: Awaited<ReturnType<PamExecutionLog["read"]>>): PamRelationEdge[] {
  const edges: PamRelationEdge[] = [];
  for (const event of events) {
    if (event.eventType !== "pam.relation.recorded") continue;
    const payload = objectRecord(event.payload);
    const from = typeof payload.from === "string" ? parsePamObjectRef(payload.from) : undefined;
    const to = typeof payload.to === "string" ? parsePamObjectRef(payload.to) : undefined;
    const edgeId = typeof payload.edgeId === "string" ? payload.edgeId : event.eventId;
    const relation = typeof payload.relation === "string" ? payload.relation : undefined;
    if (!from || !to || !relation) continue;
    edges.push({ edgeId, from, to, relation: relation as PamRelationEdge["relation"], createdAt: typeof payload.createdAt === "string" ? payload.createdAt : event.timestamp, reason: typeof payload.reason === "string" ? payload.reason : undefined, metadata: objectRecord(payload.metadata) });
  }
  return edges;
}

export class RuntimeRepo {
  private readonly executionLog?: PamExecutionLog;
  constructor(private readonly store: MeshStore, executionLog?: PamExecutionLog) { this.executionLog = executionLog ?? currentServiceContextOptions().executionLog; }
  private log(): PamExecutionLog { return this.executionLog ?? new MeshStoreExecutionLog(this.store); }

  private async writeAgentMetadata(agent: AgentRecord): Promise<void> { const dir = this.store.agentDir(agent.agentId); await mkdir(join(dir, "artifacts"), { recursive: true }); await mkdir(join(dir, "lint-results"), { recursive: true }); await writeFile(join(dir, "agent.json"), `${JSON.stringify(agent, null, 2)}\n`); const inbox = join(dir, "inbox.jsonl"); const outbox = join(dir, "outbox.jsonl"); if (!existsSync(inbox)) await writeFile(inbox, ""); if (!existsSync(outbox)) await writeFile(outbox, ""); }

  async ensureAgentRecord(args: CreateAgentArgs): Promise<AgentRecord> {
    const agent = await this.store.update("runtime.ensureAgentRecord", state => {
      const existing = args.agentId ? state.agents[args.agentId] : undefined;
      if (existing) return existing;
      const at = now();
      const agentId = args.agentId ?? id("agent");
      const sessionRoot = args.sessionRoot;
      const session: AgentSessionRef = { sessionId: args.sessionId ?? agentId, sessionPath: args.sessionPath, sessionRoot, bindingStatus: args.sessionPath || args.sessionId ? "sdk-bound" : "missing", interactable: Boolean(args.sessionPath || args.sessionId) };
      const agent: AgentRecord = { agentId, role: args.role, status: "enabled", session, cwd: args.cwd ?? this.store.cwd, model: args.model, profile: args.profile, systemPrompt: args.systemPrompt, maxDepth: args.maxDepth ?? 3, remainingDepth: args.maxDepth ?? 3, createdAt: at, updatedAt: at, importMetadata: args.importMetadata, executionPolicy: args.executionPolicy };
      state.agents[agentId] = agent;
      return agent;
    });
    await this.writeAgentMetadata(agent);
    const systemInstructionSnapshot = agent.systemPrompt ? await this.store.writePromptSnapshot("agent-system", agent.agentId, agent.systemPrompt) : undefined;
    await this.store.record(args.importMetadata ? "agent.imported" : "agent.created", [{ agentId: agent.agentId, role: agent.role, sessionId: agent.session.sessionId, sessionPath: agent.session.sessionPath, sessionRoot: agent.session.sessionRoot, bindingStatus: agent.session.bindingStatus, interactable: agent.session.interactable, cwd: agent.cwd, model: agent.model, profile: agent.profile, systemInstructionSnapshot, maxDepth: agent.maxDepth, remainingDepth: agent.remainingDepth, importMetadata: agent.importMetadata, executionPolicy: agent.executionPolicy }], { inputs: [{ agentId: args.agentId, role: args.role, cwd: args.cwd, model: args.model, profile: args.profile, systemPrompt: args.systemPrompt, importMetadata: args.importMetadata, executionPolicy: args.executionPolicy }] });
    return agent;
  }

  async ensureOrUpdateAgentRecord(args: CreateAgentArgs): Promise<AgentRecord> {
    const agent = await this.store.update("runtime.ensureOrUpdateAgentRecord", state => {
      const at = now();
      const existing = args.agentId ? state.agents[args.agentId] : undefined;
      if (existing) {
        existing.systemPrompt = args.systemPrompt || existing.systemPrompt;
        existing.cwd = args.cwd ?? existing.cwd;
        existing.model = args.model ?? existing.model;
        existing.profile = args.profile ?? existing.profile;
        existing.maxDepth = args.maxDepth ?? existing.maxDepth;
        existing.remainingDepth = Math.min(existing.remainingDepth, existing.maxDepth);
        existing.executionPolicy = { ...(existing.executionPolicy ?? {}), ...(args.executionPolicy ?? {}) };
        existing.updatedAt = at;
        return existing;
      }
      const agentId = args.agentId ?? id("agent");
      const sessionRoot = args.sessionRoot;
      const session: AgentSessionRef = { sessionId: args.sessionId ?? agentId, sessionPath: args.sessionPath, sessionRoot, bindingStatus: args.sessionPath || args.sessionId ? "sdk-bound" : "missing", interactable: Boolean(args.sessionPath || args.sessionId) };
      const agent: AgentRecord = { agentId, role: args.role, status: "enabled", session, cwd: args.cwd ?? this.store.cwd, model: args.model, profile: args.profile, systemPrompt: args.systemPrompt, maxDepth: args.maxDepth ?? 3, remainingDepth: args.maxDepth ?? 3, createdAt: at, updatedAt: at, importMetadata: args.importMetadata, executionPolicy: args.executionPolicy };
      state.agents[agentId] = agent;
      return agent;
    });
    await this.writeAgentMetadata(agent);
    await this.store.record("agent.upserted", [{ agentId: agent.agentId, role: agent.role, cwd: agent.cwd, model: agent.model, executionPolicy: agent.executionPolicy }], { inputs: [{ agentId: args.agentId, role: args.role, cwd: args.cwd, model: args.model, executionPolicy: args.executionPolicy }] });
    return agent;
  }

  async setAgentStatus(agentId: string, status: "enabled" | "disabled"): Promise<AgentRecord> {
    const agent = await this.store.update("runtime.setAgentStatus", state => { const a = state.agents[agentId]; if (!a) throw new Error(`Unknown agent: ${agentId}`); a.status = status; a.updatedAt = now(); return a; });
    await this.writeAgentMetadata(agent);
    await this.store.record(`agent.${status}`, [{ agentId }], { inputs: [{ agentId, status }] });
    return agent;
  }

  async createTaskAndRun(args: CreateTaskArgs): Promise<MeshTask> {
    const result = await this.store.update("runtime.createTaskAndRun", state => {
      const a = state.agents[args.agentId];
      if (!a) throw new Error(`Unknown agent: ${args.agentId}`);
      if (a.status !== "enabled") throw new Error(`Agent disabled: ${args.agentId}`);
      const parent = args.parentTaskId ? state.tasks[args.parentTaskId] : undefined;
      const depth = parent ? parent.depth + 1 : 0;
      const remainingDepth = parent ? parent.remainingDepth - 1 : a.maxDepth;
      const runId = args.runId ?? parent?.runId ?? id("run");
      const at = now();
      if (remainingDepth < 0 || depth > a.maxDepth) {
        const blocked: MeshTask = { taskId: id("task"), runId, agentId: args.agentId, prompt: REDACTED, status: "blocked", parentTaskId: args.parentTaskId, depth, remainingDepth, createdAt: at, updatedAt: at, error: "Depth limit exceeded" };
        state.tasks[blocked.taskId] = blocked;
        if (!state.runs[runId]) state.runs[runId] = { runId, status: "blocked", rootTaskIds: [], createdAt: at, updatedAt: at, executionPolicy: args.executionPolicy };
        state.runs[runId].status = "blocked";
        state.runs[runId].updatedAt = at;
        return { task: blocked, blocked: true, depth, remainingDepth };
      }
      if (!state.runs[runId]) state.runs[runId] = { runId, status: "open", rootTaskIds: [], createdAt: at, updatedAt: at, executionPolicy: args.executionPolicy };
      const task: MeshTask = { taskId: id("task"), runId, agentId: args.agentId, prompt: args.prompt, status: "queued", parentTaskId: args.parentTaskId, depth, remainingDepth, createdAt: at, updatedAt: at, attachmentIds: args.attachmentIds };
      state.tasks[task.taskId] = task;
      state.inbox.push(task.taskId);
      const messageId = id("msg");
      state.messages[messageId] = { messageId, taskId: task.taskId, runId, agentId: args.agentId, direction: "inbox", status: "queued", createdAt: at, updatedAt: at };
      if (!args.parentTaskId) state.runs[runId].rootTaskIds.push(task.taskId);
      state.runs[runId].updatedAt = at;
      return { task, blocked: false, depth, remainingDepth };
    });
    if (result.blocked) {
      await this.store.record("task.blocked.depth_limit", [{ ...result.task }], { runId: result.task.runId, inputs: [{ agentId: args.agentId, prompt: args.prompt, parentTaskId: args.parentTaskId }], causality: { runId: result.task.runId, parentTaskId: args.parentTaskId, depth: result.depth, remainingDepth: result.remainingDepth } });
      throw new Error("Depth limit exceeded");
    }
    const instructionSnapshot = await this.store.writePromptSnapshot("task", result.task.taskId, args.prompt);
    await this.store.record("task.enqueued", [{ taskId: result.task.taskId, runId: result.task.runId, agentId: args.agentId, parentTaskId: args.parentTaskId, depth: result.depth, remainingDepth: result.remainingDepth, attachmentIds: args.attachmentIds, instructionSnapshot }], { runId: result.task.runId, inputs: [{ agentId: args.agentId, prompt: args.prompt, parentTaskId: args.parentTaskId }], causality: { runId: result.task.runId, taskId: result.task.taskId, parentTaskId: args.parentTaskId, depth: result.depth, remainingDepth: result.remainingDepth } });
    return result.task;
  }

  async markTaskRunning(taskId: string, executionPolicy?: ExecutionPolicy): Promise<MeshTask> {
    return this.store.update("runtime.markTaskRunning", state => { const task = state.tasks[taskId]; if (!task) throw new Error(`Unknown task: ${taskId}`); const at = now(); task.status = "running"; task.updatedAt = at; state.inbox = state.inbox.filter(id => id !== taskId); if (!state.outbox.includes(taskId)) state.outbox.push(taskId); const run = state.runs[task.runId]; if (run) { run.status = "running"; run.executionPolicy = executionPolicy ?? run.executionPolicy; run.updatedAt = at; } return task; });
  }

  async finalizeTask(taskId: string, status: MeshTask["status"], fields: { outputRef?: string; error?: string; structuredOutput?: StructuredOutputResult } = {}): Promise<MeshTask> {
    return this.store.update("runtime.finalizeTask", state => { const task = state.tasks[taskId]; if (!task) throw new Error(`Unknown task: ${taskId}`); const at = now(); task.status = status; task.updatedAt = at; task.outputRef = fields.outputRef ?? task.outputRef; task.error = fields.error ?? task.error; task.structuredOutput = fields.structuredOutput ?? task.structuredOutput; state.outbox = state.outbox.filter(id => id !== taskId); const run = state.runs[task.runId]; if (run) { run.status = deriveRunStatus(Object.values(state.tasks).filter(t => t.runId === task.runId)); run.updatedAt = at; } return task; });
  }

  async createInvocation(args: { invocationId?: string; runId: string; targetAgentId: string; callerAgentId?: string; parentInvocationId?: string; taskId?: string; messageId?: string; session: AgentSessionRef; cwd?: string; model?: string; manifestRef?: InvocationManifestRef; status?: AgentInvocation["status"] }): Promise<AgentInvocation> {
    return this.store.update("runtime.createInvocation", state => { const at = now(); const invocation: AgentInvocation = { invocationId: args.invocationId ?? id("invocation"), runId: args.runId, callerAgentId: args.callerAgentId, targetAgentId: args.targetAgentId, parentInvocationId: args.parentInvocationId, taskId: args.taskId, messageId: args.messageId, status: args.status ?? "running", createdAt: at, updatedAt: at, session: args.session, cwd: args.cwd, model: args.model, manifestRef: args.manifestRef }; state.invocations ??= {}; state.invocations[invocation.invocationId] = invocation; return invocation; });
  }

  async finalizeInvocation(invocationId: string, status: AgentInvocation["status"], fields: { result?: Json; usage?: Json; activities?: Json[]; session?: AgentSessionRef; manifestRef?: InvocationManifestRef; structuredOutput?: StructuredOutputResult; error?: string } = {}): Promise<AgentInvocation> {
    return this.store.update("runtime.finalizeInvocation", state => { const invocation = state.invocations?.[invocationId]; if (!invocation) throw new Error(`Unknown invocation: ${invocationId}`); const at = now(); invocation.status = status; invocation.updatedAt = at; invocation.completedAt = at; invocation.result = fields.result ?? invocation.result; invocation.usage = fields.usage ?? invocation.usage; invocation.activities = fields.activities ?? invocation.activities; invocation.session = fields.session ?? invocation.session; invocation.manifestRef = fields.manifestRef ?? invocation.manifestRef; invocation.structuredOutput = fields.structuredOutput ?? invocation.structuredOutput; invocation.error = fields.error ?? invocation.error; return invocation; });
  }

  async createBackgroundInvocation(args: Omit<BackgroundInvocation, "backgroundId" | "executionMode" | "createdAt" | "updatedAt"> & { backgroundId?: string }): Promise<BackgroundInvocation> {
    const background = await this.store.update("runtime.createBackgroundInvocation", state => {
      const at = now();
      const record: BackgroundInvocation = { ...args, backgroundId: args.backgroundId ?? id("background-invocation"), executionMode: "background", createdAt: at, updatedAt: at };
      state.backgroundInvocations ??= {};
      state.backgroundInvocations[record.backgroundId] = record;
      return record;
    });
    await this.store.record("pam.background_invocation.created", [background], { runId: background.runId, inputs: [{ invocationId: background.invocationId, taskId: background.taskId, agentId: background.agentId }], causality: { runId: background.runId, taskId: background.taskId } });
    return background;
  }

  async updateBackgroundInvocation(backgroundId: string, fields: Partial<Omit<BackgroundInvocation, "backgroundId" | "createdAt">>): Promise<BackgroundInvocation> {
    return this.store.update("runtime.updateBackgroundInvocation", state => {
      const background = state.backgroundInvocations?.[backgroundId];
      if (!background) throw new Error(`Unknown background invocation: ${backgroundId}`);
      Object.assign(background, fields, { updatedAt: now() });
      if (["succeeded", "failed", "blocked", "cancelled"].includes(background.status) && !background.completedAt) background.completedAt = background.updatedAt;
      return background;
    });
  }

  async getBackgroundInvocation(backgroundId: string): Promise<BackgroundInvocation | undefined> { return (await this.store.load()).backgroundInvocations?.[backgroundId]; }
  async listBackgroundInvocations(): Promise<BackgroundInvocation[]> { return Object.values((await this.store.load()).backgroundInvocations ?? {}); }
  async findBackgroundInvocation(args: { backgroundId?: string; invocationId?: string; runId?: string; taskId?: string }): Promise<BackgroundInvocation | undefined> {
    const state = await this.store.load();
    const records = Object.values(state.backgroundInvocations ?? {});
    const byBackgroundId = args.backgroundId ? state.backgroundInvocations?.[args.backgroundId] : undefined;
    if (byBackgroundId) return byBackgroundId;
    const byInvocationId = args.invocationId ? records.find(background => background.invocationId === args.invocationId) : undefined;
    if (byInvocationId) return byInvocationId;
    const byTaskId = args.taskId ? records.find(background => background.taskId === args.taskId) : undefined;
    if (byTaskId) return byTaskId;
    if (args.runId) return records.filter(background => background.runId === args.runId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return undefined;
  }

  async cancelInvocationResult(args: { invocationId?: string; runId?: string; taskId?: string; reason?: string }): Promise<void> {
    await this.store.update("runtime.cancelInvocationResult", state => {
      const at = now();
      const reason = args.reason ?? "Cancelled by flow execution";
      const invocation = args.invocationId ? state.invocations?.[args.invocationId] : undefined;
      if (invocation) { invocation.status = "cancelled"; invocation.updatedAt = at; invocation.completedAt = at; invocation.error = reason; }
      const task = args.taskId ? state.tasks[args.taskId] : undefined;
      if (task) { task.status = "cancelled"; task.updatedAt = at; task.error = reason; state.outbox = state.outbox.filter(id => id !== task.taskId); state.inbox = state.inbox.filter(id => id !== task.taskId); }
      const run = args.runId ? state.runs[args.runId] : undefined;
      if (run) { run.status = "cancelled"; run.updatedAt = at; }
    });
  }

  async recordFlowGraph(graph: FlowGraphRecord): Promise<FlowGraphRecord> { return this.store.update("runtime.recordFlowGraph", state => { state.flowGraphs ??= {}; state.flowGraphs[graph.graphId] = graph; return graph; }); }

  async recordRelation(edge: PamRelationEdge): Promise<PamRelationEdge> {
    const result = await this.store.update("runtime.recordRelation", state => { state.relations ??= {}; state.relations[edge.edgeId] = edge; return edge; });
    await this.log().append("pam.relation.recorded", { edgeId: edge.edgeId, from: formatPamObjectRef(edge.from), to: formatPamObjectRef(edge.to), relation: edge.relation, createdAt: edge.createdAt, reason: edge.reason, metadata: edge.metadata as Json }, {});
    return result;
  }
  async listRelations(ref?: PamObjectRef): Promise<PamRelationEdge[]> {
    const state = await this.store.load();
    const durable = durableRelationEventsToEdges(await this.log().read({ eventTypes: ["pam.relation.recorded"] }).catch(() => []));
    const byId = new Map<string, PamRelationEdge>();
    for (const edge of [...Object.values(state.relations ?? {}), ...durable]) byId.set(edge.edgeId, edge);
    const relations = [...byId.values()];
    return ref ? relations.filter(edge => refEquals(edge.from, ref) || refEquals(edge.to, ref)) : relations;
  }

  async listChildInvocationIds(parentInvocationId: string): Promise<string[]> { const state = await this.store.load(); return Object.values(state.invocations ?? {}).filter(inv => inv.parentInvocationId === parentInvocationId).map(inv => inv.invocationId); }
  async listFlowGraphRefs(flowId: string): Promise<string[]> { const state = await this.store.load(); return Object.keys(state.flowGraphs ?? {}).filter(graphId => state.flowGraphs?.[graphId]?.flowId === flowId).map(graphId => `state:flowGraphs:${graphId}`); }

  async updateAgentSessionBinding(agentId: string, session: Partial<AgentSessionRef>): Promise<AgentRecord> { return this.store.update("runtime.updateAgentSessionBinding", state => { const agent = state.agents[agentId]; if (!agent) throw new Error(`Unknown agent: ${agentId}`); agent.session = { ...agent.session, ...session }; agent.updatedAt = now(); return agent; }); }

  async listAgents(): Promise<AgentRecord[]> { const state = await this.store.load(); return Object.values(state.agents); }
  async getAgent(agentId: string): Promise<AgentRecord | undefined> { const state = await this.store.load(); return state.agents[agentId]; }
  async findAgent(agentIdOrRole: string): Promise<AgentRecord | undefined> { const state = await this.store.load(); return state.agents[agentIdOrRole] ?? Object.values(state.agents).find(a => a.role === agentIdOrRole); }
  async getTask(taskId: string): Promise<MeshTask | undefined> { const state = await this.store.load(); return state.tasks[taskId]; }
  async getInvocation(invocationId: string): Promise<AgentInvocation | undefined> { return (await this.store.load()).invocations?.[invocationId]; }
  async getTaskAndAgent(taskId?: string): Promise<{ task: MeshTask; agent: AgentRecord }> { const state = await this.store.load(); const resolvedTaskId = taskId ?? state.inbox[0]; if (!resolvedTaskId) throw new Error("No queued task"); const task = state.tasks[resolvedTaskId]; if (!task) throw new Error(`Unknown task: ${resolvedTaskId}`); const agent = state.agents[task.agentId]; if (!agent) throw new Error(`Unknown agent: ${task.agentId}`); return { task, agent }; }
  async nextQueuedTaskId(): Promise<string | undefined> { const state = await this.store.load(); return state.inbox[0]; }
  async listQueuedTasks(): Promise<MeshTask[]> { const state = await this.store.load(); return state.inbox.map(taskId => state.tasks[taskId]).filter(Boolean); }
  async listRuns(): Promise<MeshRun[]> { const state = await this.store.load(); return Object.values(state.runs); }
  async getRun(runId: string): Promise<MeshRun | undefined> { const state = await this.store.load(); return state.runs[runId]; }
  async readRuntimeState(): Promise<MeshState> { return this.store.load(); }
  async statusOverview(): Promise<{ agents: number; runs: number; queued: number; running: number; tasksByStatus: Record<string, number> }> {
    const state = await this.store.load();
    return { agents: Object.keys(state.agents).length, runs: Object.keys(state.runs).length, queued: state.inbox.length, running: state.outbox.length, tasksByStatus: Object.values(state.tasks).reduce((acc: Record<string, number>, task) => (acc[task.status] = (acc[task.status] ?? 0) + 1, acc), {}) };
  }

  async createAgentMessage(message: AgentMessage): Promise<AgentMessage> { return this.store.update("runtime.createAgentMessage", state => { state.agentMessages ??= {}; state.agentMessages[message.messageId] = message; return message; }); }
  async getAgentMessage(messageId: string): Promise<AgentMessage | undefined> { const state = await this.store.load(); return state.agentMessages?.[messageId]; }
  async markAgentMessage(messageId: string, status: "read" | "acked"): Promise<AgentMessage> {
    return this.store.update("runtime.markAgentMessage", state => { const msg = state.agentMessages?.[messageId]; if (!msg) throw new Error(`Unknown message: ${messageId}`); const at = now(); msg.status = status; if (status === "read") msg.readAt = at; if (status === "acked") msg.ackedAt = at; msg.updatedAt = at; return msg; });
  }

  async linkArtifact(link: ArtifactLink): Promise<ArtifactLink> {
    const full = resolve(this.store.cwd, link.path);
    const allowedRoots = [resolve(this.store.cwd), resolve(this.store.dir)];
    const allowed = allowedRoots.some(root => full === root || full.startsWith(`${root}/`));
    if (!allowed) throw new Error(`Artifact path outside allowlist: ${link.path}`);
    const info = await stat(full).catch(() => undefined);
    const binary = info ? !/\.(json|jsonl|md|txt|ts|js|swift|sql|yml|yaml)$/i.test(full) : undefined;
    const mimeType = link.mimeType ?? inferMimeType(full);
    const enriched: ArtifactLink = { ...link, sizeBytes: info?.size, mimeType, binary, policyDecision: binary ? "metadata-only" : "allowed", sha256: link.sha256 ?? (info ? await sha256File(full).catch(() => undefined) : undefined) };
    await this.store.update("runtime.linkArtifact", state => { state.artifacts[enriched.artifactId] = enriched; if (link.artifactType === "attachment") { const attachment: AttachmentRecord = { ...enriched, attachmentId: link.artifactId, createdAt: now(), transportRef: `file://${full}`, promptInclude: !binary }; state.attachments[attachment.attachmentId] = attachment; } return enriched; });
    await this.store.record("artifact.linked", [enriched], { inputs: [{ artifactId: link.artifactId, path: link.path, artifactType: link.artifactType }], artifactLinks: [enriched] });
    return enriched;
  }

  async readArtifactExcerpt(args: { artifactId?: string; path?: string; maxBytes?: number; verifySha256?: string }): Promise<{ path: string; sha256?: string; mimeType: string; sizeBytes?: number; policyDecision: ArtifactLink["policyDecision"]; excerpt?: string; truncated: boolean }> {
    const state = await this.store.load();
    const linked = args.artifactId ? state.artifacts[args.artifactId] : undefined;
    const path = args.path ?? linked?.path;
    if (!path) throw new Error("artifactId or path is required");
    const link = linked ?? await this.linkArtifact({ artifactId: id("artifact"), path });
    const full = resolve(this.store.cwd, link.path);
    const expected = args.verifySha256 ?? link.sha256;
    const actual = await sha256File(full).catch(() => undefined);
    if (expected && actual && expected !== actual) throw new Error(`Artifact sha256 mismatch: expected ${expected} got ${actual}`);
    const maxBytes = Math.min(args.maxBytes ?? 4096, 64 * 1024);
    const policyDecision = link.binary ? "metadata-only" : link.policyDecision ?? "allowed";
    const output = { path: link.path, sha256: actual ?? link.sha256, mimeType: link.mimeType ?? inferMimeType(full), sizeBytes: link.sizeBytes, policyDecision, truncated: false } as { path: string; sha256?: string; mimeType: string; sizeBytes?: number; policyDecision: ArtifactLink["policyDecision"]; excerpt?: string; truncated: boolean };
    if (policyDecision === "allowed") { const buf = await readFile(full); output.excerpt = buf.subarray(0, maxBytes).toString("utf8").replace(/[A-Za-z0-9_=-]{24,}/g, "[REDACTED-TOKEN]"); output.truncated = buf.length > maxBytes; }
    await this.store.record("artifact.excerpt.read", [output], { inputs: [{ artifactId: args.artifactId, path: args.path, maxBytes, verifySha256: Boolean(args.verifySha256) }], artifactLinks: [link] });
    return output;
  }

  async addAttachment(args: { path: string; attachmentId?: string; mimeType?: string; maxBytes?: number }): Promise<AttachmentRecord> {
    const full = resolve(this.store.cwd, args.path);
    const info = await stat(full);
    const maxBytes = args.maxBytes ?? 10 * 1024 * 1024;
    if (info.size > maxBytes) throw new Error(`Attachment exceeds size limit: ${info.size} > ${maxBytes}`);
    await mkdir(resolve(this.store.dir, "attachments"), { recursive: true });
    const link = await this.linkArtifact({ artifactId: args.attachmentId ?? id("attachment"), path: args.path, artifactType: "attachment", mimeType: args.mimeType });
    const state = await this.store.load();
    return state.attachments[link.artifactId];
  }
}

export function runtimeRepo(store: MeshStore): RuntimeRepo { return new RuntimeRepo(store); }
