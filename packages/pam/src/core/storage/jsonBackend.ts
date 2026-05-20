import { appendFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isAbsolute, join } from "node:path";
import type { AttentionItem, MeshEvent, MeshState } from "../../types";
import { applyMeshEvent } from "./eventLog";
import { DEFAULT_STORE_DIR, SCHEMA_VERSION, now, parseStoredState, sha256Text } from "./storeCore";
import type { CompletionRef, MeshEventFilter, PamStoreBackend, StatusSnapshot } from "./backend";

const DEFAULT_LOCK_TIMEOUT_MS = 30_000;
const DEFAULT_STALE_LOCK_MS = 5 * 60_000;

type LockInfo = { pid?: number; label?: string; createdAt?: string; hostname?: string };

function isProcessAlive(pid: number | undefined): boolean {
  if (!pid || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as { code?: string }).code === "EPERM"; }
}

export function emptyMeshState(): MeshState {
  return { schemaVersion: SCHEMA_VERSION, agents: {}, tasks: {}, runs: {}, inbox: [], outbox: [], messages: {}, agentMessages: {}, invocations: {}, backgroundInvocations: {}, gateDecisions: {}, flowGraphs: {}, relations: {}, attentionItems: {}, typedRegistry: { agents: {}, prompts: {}, policies: {} }, typedAgentRevisions: {}, artifacts: {}, attachments: {}, inquiries: {} };
}

function normalizeMeshState(raw: any): MeshState {
  return {
    schemaVersion: raw?.schemaVersion ?? SCHEMA_VERSION,
    agents: raw?.agents ?? {},
    tasks: raw?.tasks ?? {},
    runs: raw?.runs ?? {},
    inbox: raw?.inbox ?? [],
    outbox: raw?.outbox ?? [],
    messages: raw?.messages ?? {},
    agentMessages: raw?.agentMessages ?? {},
    invocations: raw?.invocations ?? {},
    backgroundInvocations: raw?.backgroundInvocations ?? {},
    gateDecisions: raw?.gateDecisions ?? {},
    flowGraphs: raw?.flowGraphs ?? {},
    relations: raw?.relations ?? {},
    attentionItems: raw?.attentionItems ?? {},
    typedRegistry: { agents: raw?.typedRegistry?.agents ?? {}, prompts: raw?.typedRegistry?.prompts ?? {}, policies: raw?.typedRegistry?.policies ?? {} },
    typedAgentRevisions: raw?.typedAgentRevisions ?? {},
    artifacts: raw?.artifacts ?? {},
    attachments: raw?.attachments ?? {},
    inquiries: raw?.inquiries ?? {}
  };
}

export class JsonMeshStoreBackend implements PamStoreBackend {
  readonly kind = "json" as const;
  readonly capabilities = {
    transactional: false,
    projectionTables: false,
    staleLockRecovery: true
  };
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
  async loadState(): Promise<MeshState> { await this.init(); const parsed = parseStoredState(await readFile(this.statePath, "utf8")); const state = normalizeMeshState(parsed.raw); if (parsed.repaired) await this.saveState(state); return state; }
  async saveState(state: MeshState): Promise<void> { await mkdir(this.dir, { recursive: true }); const tempPath = join(this.dir, `.state.${process.pid}.${randomUUID()}.tmp`); await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 }); await rename(tempPath, this.statePath); }
  private async readLockInfo(): Promise<LockInfo | undefined> {
    try {
      const text = await readFile(this.lockPath, "utf8");
      const parsed = JSON.parse(text) as LockInfo;
      return parsed && typeof parsed === "object" ? parsed : undefined;
    } catch { return undefined; }
  }

  private async lockAgeMs(info: LockInfo | undefined): Promise<number | undefined> {
    const fromInfo = info?.createdAt ? Date.parse(info.createdAt) : NaN;
    if (Number.isFinite(fromInfo)) return Date.now() - fromInfo;
    try { return Date.now() - (await stat(this.lockPath)).mtimeMs; }
    catch { return undefined; }
  }

  private async maybeBreakStaleLock(): Promise<boolean> {
    const info = await this.readLockInfo();
    const ageMs = await this.lockAgeMs(info);
    const staleMs = Number(process.env.PAM_JSON_LOCK_STALE_MS ?? DEFAULT_STALE_LOCK_MS);
    const ownerDead = info?.pid !== undefined && !isProcessAlive(info.pid);
    const oldEnough = ageMs !== undefined && ageMs > staleMs;
    if (!ownerDead && !oldEnough) return false;
    await rm(this.lockPath, { force: true });
    return true;
  }

  private async withFileLock<T>(label: string, fn: () => Promise<T>): Promise<T> {
    await mkdir(this.dir, { recursive: true });
    const started = Date.now();
    const timeoutMs = Number(process.env.PAM_JSON_LOCK_TIMEOUT_MS ?? DEFAULT_LOCK_TIMEOUT_MS);
    while (true) {
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(this.lockPath, "wx", 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid, label, createdAt: now(), hostname: process.env.HOSTNAME }));
        await handle.close();
        try { return await fn(); }
        finally { await rm(this.lockPath, { force: true }); }
      } catch (error) {
        await handle?.close().catch(() => undefined);
        const code = (error as { code?: string }).code;
        if (code !== "EEXIST") throw error;
        if (await this.maybeBreakStaleLock()) continue;
        if (Date.now() - started > timeoutMs) {
          const info = await this.readLockInfo();
          const ageMs = await this.lockAgeMs(info);
          const owner = info ? ` owner pid=${info.pid ?? "unknown"} label=${info.label ?? "unknown"} ageMs=${ageMs ?? "unknown"}` : " owner=unknown";
          throw new Error(`Timed out waiting for PAM JSON store lock: ${this.lockPath};${owner}`);
        }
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

  async getHealth(): Promise<import("./backend").PamStoreBackendHealth> {
    try {
      const state = await this.loadState();
      const lockInfo = await this.readLockInfo();
      const lockAge = lockInfo ? await this.lockAgeMs(lockInfo) : undefined;
      return {
        backend: "json",
        initialized: true,
        statePath: this.statePath,
        lockPath: this.lockPath,
        runtimeCounts: {
          runs: Object.keys(state.runs).length,
          tasks: Object.keys(state.tasks).length,
          agents: Object.keys(state.agents).length,
          invocations: Object.keys(state.invocations ?? {}).length,
          backgroundInvocations: Object.keys(state.backgroundInvocations ?? {}).length,
          attentionItems: Object.keys(state.attentionItems ?? {}).length
        },
        ...(lockAge !== undefined && { lockAgeMs: lockAge })
      };
    } catch (error) {
      return {
        backend: "json",
        initialized: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Row-oriented upserts for JSON backend: delegate to updateState for compatibility.
   */
  async upsertRun(run: import("../../types").MeshRun): Promise<void> {
    await this.updateState("json.upsertRun", state => {
      state.runs[run.runId] = run;
    });
  }

  async upsertTask(task: import("../../types").MeshTask): Promise<void> {
    await this.updateState("json.upsertTask", state => {
      state.tasks[task.taskId] = task;
    });
  }

  async upsertInvocation(inv: import("../../types").AgentInvocation): Promise<void> {
    await this.updateState("json.upsertInvocation", state => {
      state.invocations[inv.invocationId] = inv;
    });
  }

  async upsertBackgroundInvocation(bg: import("../../types").BackgroundInvocation): Promise<void> {
    await this.updateState("json.upsertBackgroundInvocation", state => {
      state.backgroundInvocations[bg.backgroundId] = bg;
    });
  }
}
