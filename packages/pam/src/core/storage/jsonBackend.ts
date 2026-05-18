import { appendFile, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isAbsolute, join } from "node:path";
import type { AttentionItem, MeshEvent, MeshState } from "../../types";
import { applyMeshEvent } from "./eventLog";
import { DEFAULT_STORE_DIR, SCHEMA_VERSION, now, parseStoredState, sha256Text } from "./storeCore";
import type { CompletionRef, MeshEventFilter, PamStoreBackend, StatusSnapshot } from "./backend";

export function emptyMeshState(): MeshState {
  return { schemaVersion: SCHEMA_VERSION, agents: {}, tasks: {}, runs: {}, inbox: [], outbox: [], messages: {}, agentMessages: {}, invocations: {}, backgroundInvocations: {}, gateDecisions: {}, flowGraphs: {}, relations: {}, attentionItems: {}, typedRegistry: { agents: {}, prompts: {}, policies: {} }, typedAgentRevisions: {}, artifacts: {}, attachments: {}, inquiries: {} };
}

export class JsonMeshStoreBackend implements PamStoreBackend {
  private updateQueue: Promise<unknown> = Promise.resolve();

  constructor(public root: string = DEFAULT_STORE_DIR, public cwd: string = process.cwd()) {}
  get dir(): string { return isAbsolute(this.root) ? this.root : join(this.cwd, this.root); }
  get eventsPath(): string { return join(this.dir, "events.jsonl"); }
  get statePath(): string { return join(this.dir, "state.json"); }
  get lockPath(): string { return join(this.dir, "state.lock"); }
  get attachmentsDir(): string { return join(this.dir, "attachments"); }
  get promptSnapshotsDir(): string { return join(this.dir, "prompt-snapshots"); }
  get agentsDir(): string { return join(this.dir, "agents"); }
  get agentRevisionsDir(): string { return join(this.dir, "agent-revisions"); }
  get runsDir(): string { return join(this.dir, "runs"); }
  get messagesDir(): string { return join(this.dir, "messages"); }
  get invocationsDir(): string { return join(this.dir, "invocations"); }
  get invocationManifestsDir(): string { return join(this.invocationsDir, "manifests"); }

  async init(): Promise<void> { await mkdir(this.dir, { recursive: true }); await mkdir(this.attachmentsDir, { recursive: true }); await mkdir(this.promptSnapshotsDir, { recursive: true }); await mkdir(this.agentsDir, { recursive: true }); await mkdir(this.agentRevisionsDir, { recursive: true }); await mkdir(this.runsDir, { recursive: true }); await mkdir(this.messagesDir, { recursive: true }); await mkdir(this.invocationsDir, { recursive: true }); await mkdir(this.invocationManifestsDir, { recursive: true }); if (!existsSync(this.statePath)) await this.saveState(emptyMeshState()); }
  async loadState(): Promise<MeshState> { await this.init(); const parsed = parseStoredState(await readFile(this.statePath, "utf8")); const raw = parsed.raw; const state = { ...emptyMeshState(), ...raw, messages: raw.messages ?? {}, agentMessages: raw.agentMessages ?? {}, invocations: raw.invocations ?? {}, backgroundInvocations: raw.backgroundInvocations ?? {}, gateDecisions: raw.gateDecisions ?? {}, flowGraphs: raw.flowGraphs ?? {}, relations: raw.relations ?? {}, attentionItems: raw.attentionItems ?? {}, typedRegistry: { agents: raw.typedRegistry?.agents ?? {}, prompts: raw.typedRegistry?.prompts ?? {}, policies: raw.typedRegistry?.policies ?? {} }, typedAgentRevisions: raw.typedAgentRevisions ?? {}, attachments: raw.attachments ?? {}, inquiries: raw.inquiries ?? {} }; delete (state as any).annotations; delete (state as any).learningCandidates; delete (state as any).learningProposals; if (parsed.repaired || raw.relations === undefined || raw.attentionItems === undefined || raw.backgroundInvocations === undefined || raw.annotations !== undefined || raw.learningCandidates !== undefined || raw.learningProposals !== undefined) await this.saveState(state); return state; }
  async saveState(state: MeshState): Promise<void> { await mkdir(this.dir, { recursive: true }); const tempPath = join(this.dir, `.state.${process.pid}.${randomUUID()}.tmp`); await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 }); await rename(tempPath, this.statePath); }
  private async withFileLock<T>(label: string, fn: () => Promise<T>): Promise<T> {
    await mkdir(this.dir, { recursive: true });
    const started = Date.now();
    while (true) {
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(this.lockPath, "wx", 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid, label, createdAt: now() }));
        await handle.close();
        try { return await fn(); }
        finally { await rm(this.lockPath, { force: true }); }
      } catch (error) {
        await handle?.close().catch(() => undefined);
        const code = (error as { code?: string }).code;
        if (code !== "EEXIST") throw error;
        if (Date.now() - started > 30_000) throw new Error(`Timed out waiting for PAM JSON store lock: ${this.lockPath}`);
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }
  }
  async updateState<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T> { const run = this.updateQueue.then(() => this.withFileLock(label, async () => { const state = await this.loadState(); const result = await fn(state); await this.saveState(state); return result; })); this.updateQueue = run.then(() => undefined, () => undefined); return run; }
  async appendMeshEvent(event: MeshEvent): Promise<void> { await this.init(); await appendFile(this.eventsPath, `${JSON.stringify(event)}\n`); }
  async readMeshEvents(filter: MeshEventFilter = {}): Promise<MeshEvent[]> { await this.init(); const text = await readFile(this.eventsPath, "utf8").catch(() => ""); let events = text.split("\n").filter(Boolean).map(line => JSON.parse(line) as MeshEvent); if (filter.eventType) events = events.filter(event => event.eventType === filter.eventType); if (filter.limit !== undefined) events = events.slice(-filter.limit); return events; }
  async replay(): Promise<MeshState> { await this.init(); const state = emptyMeshState(); for (const event of await this.readMeshEvents()) applyMeshEvent(state, event, this.cwd, ref => this.readPromptSnapshot(ref)); return state; }
  readPromptSnapshot(ref: unknown): string | undefined { const r = ref && typeof ref === "object" ? ref as Record<string, unknown> : {}; if (typeof r.path !== "string" || typeof r.sha256 !== "string") return undefined; const value = readFileSync(r.path, "utf8"); return sha256Text(value) === r.sha256 ? value : undefined; }
  async getStatusSnapshot(): Promise<StatusSnapshot> { const state = await this.loadState(); const count = <T extends { status: string }>(items: Record<string, T> | undefined) => Object.values(items ?? {}).reduce<Record<string, number>>((acc, item) => { acc[item.status] = (acc[item.status] ?? 0) + 1; return acc; }, {}); return { runs: count(state.runs), tasks: count(state.tasks), invocations: count(state.invocations), backgroundInvocations: count(state.backgroundInvocations), attentionOpen: Object.values(state.attentionItems ?? {}).filter(item => item.status !== "resolved").length, updatedAt: now() }; }
  async listAttentionItems(options: { includeResolved?: boolean; limit?: number } = {}): Promise<AttentionItem[]> { const state = await this.loadState(); const severityRank: Record<AttentionItem["severity"], number> = { info: 0, warn: 1, error: 2, critical: 3 }; let items = Object.values(state.attentionItems ?? {}); if (!options.includeResolved) items = items.filter(item => item.status !== "resolved"); items.sort((a, b) => severityRank[b.severity] - severityRank[a.severity] || b.updatedAt.localeCompare(a.updatedAt)); return options.limit === undefined ? items : items.slice(0, options.limit); }
  async listCompletionRefs(options: { limit?: number } = {}): Promise<CompletionRef[]> { const state = await this.loadState(); const refs: CompletionRef[] = []; const push = (type: string, id: string, label = id) => refs.push({ type, id, label }); Object.values(state.agents).forEach(agent => push("agent", agent.agentId, agent.displayName ?? agent.role ?? agent.agentId)); Object.keys(state.runs).forEach(id => push("run", id)); Object.keys(state.tasks).forEach(id => push("task", id)); Object.keys(state.invocations ?? {}).forEach(id => push("invocation", id)); Object.keys(state.attentionItems ?? {}).forEach(id => push("attention", id)); return options.limit === undefined ? refs : refs.slice(0, options.limit); }
}
