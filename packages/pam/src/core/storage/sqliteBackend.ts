import { mkdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import type { AttentionItem, InvocationManifest, Json, MeshEvent, MeshState } from "../../types";
import type { CompletionRef, MeshEventFilter, PamStoreBackend, StatusSnapshot } from "./backend";
import { DEFAULT_STORE_DIR, now } from "./storeCore";
import { emptyMeshState } from "./jsonBackend";
import { createPamExecutionEvent, dedupePamExecutionEvents, matchesPamExecutionEventFilter, type PamExecutionEvent, type PamExecutionEventFilter, type PamExecutionEventType, type PamExecutionLogAppendOptions } from "../../kernel/events";

type Statement = { run: (...args: unknown[]) => unknown; get: (...args: unknown[]) => any; all: (...args: unknown[]) => any[] };
type SyncDatabase = { exec: (sql: string) => unknown; prepare: (sql: string) => Statement; close?: () => unknown };

export const DEFAULT_SQLITE_PATH = join(DEFAULT_STORE_DIR, "pam.sqlite");
export const SQLITE_SCHEMA_VERSION = "0.2.0";

function sqlitePathFromEnv(root: string, cwd: string): string {
  const configured = process.env.PAM_SQLITE_PATH;
  if (configured) return configured.startsWith("~") ? join(homedir(), configured.slice(1)) : isAbsolute(configured) ? configured : join(cwd, configured);
  const dir = isAbsolute(root) ? root : join(cwd, root);
  return join(dir, "pam.sqlite");
}

async function openSqlite(path: string): Promise<SyncDatabase> {
  try {
    const mod: any = await import("node:sqlite");
    if (mod.DatabaseSync) return new mod.DatabaseSync(path);
  } catch { /* optional runtime */ }
  try {
    const mod: any = await import("bun:sqlite");
    if (mod.Database) return new mod.Database(path);
  } catch { /* optional runtime */ }
  throw new Error("PAM SQLite backend requested, but no supported SQLite runtime is available (tried node:sqlite and bun:sqlite)");
}

function normalizeState(raw: any): MeshState {
  return {
    schemaVersion: raw?.schemaVersion ?? emptyMeshState().schemaVersion,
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

function countRows(rows: Array<{ status: string; count: number }>): Record<string, number> {
  return Object.fromEntries(rows.map(row => [row.status, Number(row.count)]));
}

function severityRank(severity: AttentionItem["severity"]): number { return { info: 0, warn: 1, error: 2, critical: 3 }[severity]; }

export class SqliteMeshStoreBackend implements PamStoreBackend {
  readonly kind = "sqlite" as const;
  readonly capabilities = {
    transactional: true,
    projectionTables: true,
    staleLockRecovery: false
  };
  private db?: SyncDatabase;
  private updateQueue: Promise<unknown> = Promise.resolve();
  public sqlitePath: string;
  private slowThresholdMs = (() => {
    const env = process.env.PAM_STORE_SLOW_MS;
    return env ? Number(env) : 100; // Default: warn if > 100ms
  })();

  constructor(public root: string = DEFAULT_STORE_DIR, public cwd: string = process.cwd(), sqlitePath = sqlitePathFromEnv(root, cwd)) {
    this.sqlitePath = sqlitePath;
  }

  private async measureOperation<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      const elapsed = Date.now() - start;
      if (elapsed > this.slowThresholdMs && process.env.PAM_STORE_SLOW_WARN !== "0") {
        console.warn(`[PAM-STORE-SLOW] ${label}: ${elapsed}ms (threshold: ${this.slowThresholdMs}ms)`);
      }
    }
  }

  private async database(): Promise<SyncDatabase> {
    if (!this.db) {
      await mkdir(dirname(this.sqlitePath), { recursive: true });
      this.db = await openSqlite(this.sqlitePath);
      const busyTimeoutMs = process.env.PAM_SQLITE_BUSY_TIMEOUT_MS ? Number(process.env.PAM_SQLITE_BUSY_TIMEOUT_MS) : 5000;
      if (Number.isFinite(busyTimeoutMs) && busyTimeoutMs > 0) {
        this.db.exec(`pragma busy_timeout = ${busyTimeoutMs}`);
      }
      this.db.exec("pragma journal_mode = wal");
      this.db.exec("pragma foreign_keys = on");
    }
    return this.db;
  }

  async init(): Promise<void> {
    const db = await this.database();
    db.exec(`
      create table if not exists schema_meta (key text primary key, value text not null);
      -- Compatibility/deprecation layer: state_snapshots remains the v1 full-state source for
      -- loadState(), export/rollback, and not-yet-normalized MeshState categories. Do not remove
      -- until all reads can reconstruct state from normalized tables and migration export is table-backed.
      create table if not exists state_snapshots (id integer primary key check (id = 1), raw_json text not null, updated_at text not null);
      create table if not exists mesh_events (event_id text primary key, event_type text not null, generated_at text, raw_json text not null);
      create table if not exists pam_execution_events (event_id text primary key, event_type text not null, timestamp text not null, program_run_id text, node_run_id text, run_id text, task_id text, invocation_id text, entry_id text, raw_json text not null);
      create table if not exists manifest_index (invocation_id text primary key, run_id text, task_id text, agent_id text, requested_agent_id text, revision_id text, policy_id text, path text not null, sha256 text, created_at text, raw_json text not null);
      create table if not exists replay_input_index (invocation_id text primary key, run_id text, task_id text, agent_id text, requested_agent_id text, revision_id text, replay_mode text, path text not null, sha256 text, created_at text, raw_json text not null);
      create table if not exists prompt_snapshot_index (path text primary key, kind text, owner_id text, sha256 text, size_bytes integer, created_at text);
      create table if not exists agent_revision_source_index (path text primary key, revision_id text, agent_id text, sha256 text, size_bytes integer, created_at text, raw_json text);
      create table if not exists artifact_file_index (artifact_id text primary key, artifact_type text, path text, sha256 text, size_bytes integer, mime_type text, owner_type text, owner_id text, raw_json text);
      create table if not exists runs (run_id text primary key, status text not null, updated_at text, raw_json text not null);
      create table if not exists tasks (task_id text primary key, run_id text, agent_id text, status text not null, updated_at text, raw_json text not null);
      create table if not exists invocations (invocation_id text primary key, run_id text, task_id text, agent_id text, status text not null, updated_at text, raw_json text not null);
      create table if not exists background_invocations (background_id text primary key, invocation_id text, run_id text, task_id text, agent_id text, status text not null, updated_at text, raw_json text not null);
      create table if not exists attention_items (item_id text primary key, severity text not null, severity_rank integer not null, status text not null, kind text not null, title text not null, summary text, updated_at text, raw_json text not null);
      create table if not exists completion_refs (ref_type text not null, ref_id text not null, label text not null, primary key (ref_type, ref_id));
      create table if not exists migration_runs (migration_id text primary key, source_state_sha256 text, source_events_sha256 text, started_at text not null, completed_at text, status text not null, report_json text);
      create index if not exists idx_runs_status_updated on runs(status, updated_at desc);
      create index if not exists idx_tasks_run_status_updated on tasks(run_id, status, updated_at desc);
      create index if not exists idx_invocations_run_status_updated on invocations(run_id, status, updated_at desc);
      create index if not exists idx_attention_status_severity_updated on attention_items(status, severity_rank desc, updated_at desc);
      create index if not exists idx_execution_event_type_time on mesh_events(event_type, generated_at);
      create index if not exists idx_pam_execution_event_type_time on pam_execution_events(event_type, timestamp);
      create index if not exists idx_pam_execution_program_node on pam_execution_events(program_run_id, node_run_id);
      create index if not exists idx_manifest_run_task_agent on manifest_index(run_id, task_id, agent_id);
      create index if not exists idx_manifest_policy_revision on manifest_index(policy_id, revision_id);
      create index if not exists idx_replay_run_task_agent on replay_input_index(run_id, task_id, agent_id);
      create index if not exists idx_replay_mode_created on replay_input_index(replay_mode, created_at);
    `);
    db.prepare("insert or replace into schema_meta(key, value) values (?, ?)").run("schemaVersion", SQLITE_SCHEMA_VERSION);
    db.prepare("insert or replace into schema_meta(key, value) values (?, ?)").run("schemaUpdatedAt", now());
    if (!db.prepare("select raw_json from state_snapshots where id = 1").get()) {
      const state = emptyMeshState();
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(JSON.stringify(state), now());
      this.syncProjections(db, state);
    }
  }

  async loadState(): Promise<MeshState> {
    // Compatibility/deprecation note: loadState is snapshot-backed in v1. Prefer native
    // projection queries for hot paths and migrate this to normalized reconstruction later.
    await this.init();
    const row = (await this.database()).prepare("select raw_json from state_snapshots where id = 1").get();
    return normalizeState(row ? JSON.parse(row.raw_json) : emptyMeshState());
  }

  private syncProjections(db: SyncDatabase, state: MeshState): void {
    db.exec("delete from runs; delete from tasks; delete from invocations; delete from background_invocations; delete from attention_items; delete from completion_refs;");
    const runStmt = db.prepare("insert into runs(run_id,status,updated_at,raw_json) values (?,?,?,?)");
    for (const run of Object.values(state.runs)) runStmt.run(run.runId, run.status, run.updatedAt, JSON.stringify(run));
    const taskStmt = db.prepare("insert into tasks(task_id,run_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?)");
    for (const task of Object.values(state.tasks)) taskStmt.run(task.taskId, task.runId, task.agentId, task.status, task.updatedAt, JSON.stringify(task));
    const invStmt = db.prepare("insert into invocations(invocation_id,run_id,task_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?,?)");
    for (const inv of Object.values(state.invocations ?? {})) invStmt.run(inv.invocationId, inv.runId, inv.taskId, inv.targetAgentId, inv.status, inv.updatedAt, JSON.stringify(inv));
    const bgStmt = db.prepare("insert into background_invocations(background_id,invocation_id,run_id,task_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?,?,?)");
    for (const bg of Object.values(state.backgroundInvocations ?? {})) bgStmt.run(bg.backgroundId, bg.invocationId, bg.runId, bg.taskId, bg.agentId, bg.status, bg.updatedAt, JSON.stringify(bg));
    const attnStmt = db.prepare("insert into attention_items(item_id,severity,severity_rank,status,kind,title,summary,updated_at,raw_json) values (?,?,?,?,?,?,?,?,?)");
    for (const item of Object.values(state.attentionItems ?? {})) attnStmt.run(item.itemId, item.severity, severityRank(item.severity), item.status, item.kind, item.title, item.summary, item.updatedAt, JSON.stringify(item));
    const refStmt = db.prepare("insert into completion_refs(ref_type,ref_id,label) values (?,?,?)");
    for (const agent of Object.values(state.agents)) refStmt.run("agent", agent.agentId, agent.displayName ?? agent.role ?? agent.agentId);
    for (const id of Object.keys(state.runs)) refStmt.run("run", id, id);
    for (const id of Object.keys(state.tasks)) refStmt.run("task", id, id);
    for (const id of Object.keys(state.invocations ?? {})) refStmt.run("invocation", id, id);
    for (const id of Object.keys(state.attentionItems ?? {})) refStmt.run("attention", id, id);
  }

  async saveState(state: MeshState): Promise<void> {
    await this.init();
    const db = await this.database();
    db.exec("begin immediate");
    try {
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(JSON.stringify(state), now());
      this.syncProjections(db, state);
      db.exec("commit");
    } catch (error) { db.exec("rollback"); throw error; }
  }

  async updateState<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T> { 
    const run = this.updateQueue.then(async () => {
      return this.measureOperation(`updateState(${label})`, async () => {
        const state = await this.loadState();
        const result = await fn(state);
        await this.saveState(state);
        return result;
      });
    });
    this.updateQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  async appendMeshEvent(event: MeshEvent): Promise<void> { await this.init(); (await this.database()).prepare("insert or replace into mesh_events(event_id,event_type,generated_at,raw_json) values (?,?,?,?)").run(event.eventId, event.eventType, event.generatedAt, JSON.stringify(event)); }
  async readMeshEvents(filter: MeshEventFilter = {}): Promise<MeshEvent[]> { await this.init(); const where = filter.eventType ? "where event_type = ?" : ""; const limit = filter.limit === undefined ? "" : `limit ${Number(filter.limit)}`; const rows = (await this.database()).prepare(`select raw_json from mesh_events ${where} order by rowid ${limit}`).all(...(filter.eventType ? [filter.eventType] : [])); return rows.map(row => JSON.parse(row.raw_json)); }

  async appendPamExecutionEvent<TPayload extends Json = Json>(eventType: PamExecutionEventType, payload?: TPayload, options: PamExecutionLogAppendOptions<TPayload> = {}) {
    await this.init();
    if (options.eventId) {
      const existing = (await this.readPamExecutionEvents({ eventIds: [options.eventId] }))[0];
      if (existing?.entryRef) return existing.entryRef;
    }
    const event = createPamExecutionEvent(eventType, { ...options, payload: (payload ?? options.payload ?? null) as TPayload, entryRef: { backend: "sqlite", entryId: options.eventId ?? "", ...options.entryRef } });
    event.entryRef = { ...event.entryRef, backend: "sqlite", entryId: event.entryRef?.entryId || event.eventId, customType: eventType };
    const c = event.causality ?? {};
    (await this.database()).prepare("insert or replace into pam_execution_events(event_id,event_type,timestamp,program_run_id,node_run_id,run_id,task_id,invocation_id,entry_id,raw_json) values (?,?,?,?,?,?,?,?,?,?)").run(event.eventId, event.eventType, event.timestamp, c.programRunId, c.nodeRunId, c.runId, c.taskId, c.invocationId, event.entryRef.entryId, JSON.stringify(event));
    return event.entryRef;
  }

  async importPamExecutionEvent(event: PamExecutionEvent): Promise<void> {
    await this.init();
    const c = event.causality ?? {};
    (await this.database()).prepare("insert or replace into pam_execution_events(event_id,event_type,timestamp,program_run_id,node_run_id,run_id,task_id,invocation_id,entry_id,raw_json) values (?,?,?,?,?,?,?,?,?,?)").run(event.eventId, event.eventType, event.timestamp, c.programRunId, c.nodeRunId, c.runId, c.taskId, c.invocationId, event.entryRef?.entryId, JSON.stringify(event));
  }

  async readPamExecutionEvents(filter: PamExecutionEventFilter = {}): Promise<PamExecutionEvent[]> {
    await this.init();
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (filter.eventTypes?.length) { clauses.push(`event_type in (${filter.eventTypes.map(() => "?").join(",")})`); args.push(...filter.eventTypes); }
    if (filter.eventTypePrefix) { clauses.push("event_type like ?"); args.push(`${filter.eventTypePrefix}%`); }
    if (filter.programRunId) { clauses.push("program_run_id = ?"); args.push(filter.programRunId); }
    if (filter.nodeRunId) { clauses.push("node_run_id = ?"); args.push(filter.nodeRunId); }
    if (filter.eventIds?.length) { clauses.push(`event_id in (${filter.eventIds.map(() => "?").join(",")})`); args.push(...filter.eventIds); }
    const where = clauses.length ? `where ${clauses.join(" and ")}` : "";
    const rows = (await this.database()).prepare(`select raw_json from pam_execution_events ${where} order by timestamp, event_id`).all(...args);
    return dedupePamExecutionEvents(rows.map(row => JSON.parse(row.raw_json) as PamExecutionEvent)).filter(event => matchesPamExecutionEventFilter(event, filter));
  }

  async indexManifest(manifest: InvocationManifest, path: string, sha256?: string): Promise<void> {
    await this.init();
    (await this.database()).prepare("insert or replace into manifest_index(invocation_id,run_id,task_id,agent_id,requested_agent_id,revision_id,policy_id,path,sha256,created_at,raw_json) values (?,?,?,?,?,?,?,?,?,?,?)").run(manifest.invocationId, manifest.runId, manifest.taskId, manifest.agentId, manifest.requestedAgentId, manifest.revisionId, manifest.policyId, path, sha256, manifest.createdAt, JSON.stringify(manifest));
  }

  async indexReplayInput(input: Record<string, any>, path: string, sha256?: string): Promise<void> {
    await this.init();
    (await this.database()).prepare("insert or replace into replay_input_index(invocation_id,run_id,task_id,agent_id,requested_agent_id,revision_id,replay_mode,path,sha256,created_at,raw_json) values (?,?,?,?,?,?,?,?,?,?,?)").run(input.invocationId, input.runId, input.taskId, input.agentId ?? input.targetAgentId, input.requestedAgentId, input.revisionId, input.replayMode ?? input.mode, path, sha256, input.createdAt, JSON.stringify(input));
  }

  async indexPromptSnapshot(snapshot: { path: string; kind?: string; ownerId?: string; sha256?: string; sizeBytes?: number; createdAt?: string | null }): Promise<void> {
    await this.init();
    (await this.database()).prepare("insert or replace into prompt_snapshot_index(path,kind,owner_id,sha256,size_bytes,created_at) values (?,?,?,?,?,?)").run(snapshot.path, snapshot.kind, snapshot.ownerId, snapshot.sha256, snapshot.sizeBytes, snapshot.createdAt ?? null);
  }

  async indexAgentRevisionSource(source: { path: string; revisionId?: string; agentId?: string; sha256?: string; sizeBytes?: number; createdAt?: string | null; rawJson?: unknown }): Promise<void> {
    await this.init();
    (await this.database()).prepare("insert or replace into agent_revision_source_index(path,revision_id,agent_id,sha256,size_bytes,created_at,raw_json) values (?,?,?,?,?,?,?)").run(source.path, source.revisionId, source.agentId, source.sha256, source.sizeBytes, source.createdAt ?? null, source.rawJson === undefined ? null : JSON.stringify(source.rawJson));
  }

  async indexArtifactFile(file: { artifactId: string; artifactType?: string; path?: string; sha256?: string; sizeBytes?: number; mimeType?: string; ownerType?: string; ownerId?: string; rawJson?: unknown }): Promise<void> {
    await this.init();
    (await this.database()).prepare("insert or replace into artifact_file_index(artifact_id,artifact_type,path,sha256,size_bytes,mime_type,owner_type,owner_id,raw_json) values (?,?,?,?,?,?,?,?,?)").run(file.artifactId, file.artifactType, file.path, file.sha256, file.sizeBytes, file.mimeType, file.ownerType, file.ownerId, file.rawJson === undefined ? null : JSON.stringify(file.rawJson));
  }

  async getIndexedCounts(): Promise<Record<string, number>> {
    await this.init();
    const db = await this.database();
    const count = (table: string) => Number(db.prepare(`select count(*) as count from ${table}`).get()?.count ?? 0);
    return { runs: count("runs"), tasks: count("tasks"), invocations: count("invocations"), backgroundInvocations: count("background_invocations"), attentionItems: count("attention_items"), meshEvents: count("mesh_events"), pamExecutionEvents: count("pam_execution_events"), manifests: count("manifest_index"), replayInputs: count("replay_input_index"), promptSnapshots: count("prompt_snapshot_index"), agentRevisionSources: count("agent_revision_source_index"), artifactFiles: count("artifact_file_index") };
  }

  async getStatusSnapshot(): Promise<StatusSnapshot> { await this.init(); const db = await this.database(); return { runs: countRows(db.prepare("select status, count(*) as count from runs group by status").all()), tasks: countRows(db.prepare("select status, count(*) as count from tasks group by status").all()), invocations: countRows(db.prepare("select status, count(*) as count from invocations group by status").all()), backgroundInvocations: countRows(db.prepare("select status, count(*) as count from background_invocations group by status").all()), attentionOpen: Number(db.prepare("select count(*) as count from attention_items where status != 'resolved'").get()?.count ?? 0), updatedAt: now() }; }
  async listAttentionItems(options: { includeResolved?: boolean; limit?: number } = {}): Promise<AttentionItem[]> { await this.init(); const where = options.includeResolved ? "" : "where status != 'resolved'"; const limit = options.limit === undefined ? "" : `limit ${Number(options.limit)}`; return (await this.database()).prepare(`select raw_json from attention_items ${where} order by severity_rank desc, updated_at desc ${limit}`).all().map(row => JSON.parse(row.raw_json)); }
  async listCompletionRefs(options: { limit?: number } = {}): Promise<CompletionRef[]> { await this.init(); const limit = options.limit === undefined ? "" : `limit ${Number(options.limit)}`; return (await this.database()).prepare(`select ref_id as id, ref_type as type, label from completion_refs order by ref_type, ref_id ${limit}`).all(); }

  async getHealth(): Promise<import("./backend").PamStoreBackendHealth> {
    try {
      await this.init();
      const db = await this.database();
      const schemaVersion = db.prepare("select value from schema_meta where key = 'schemaVersion'").get()?.value;
      const journalMode = db.prepare("pragma journal_mode").get()?.journal_mode;
      const busyTimeoutResult = db.prepare("pragma busy_timeout").get();
      const busyTimeoutMs = busyTimeoutResult?.timeout ? Number(busyTimeoutResult.timeout) : undefined;
      const counts = await this.getIndexedCounts();
      return {
        backend: "sqlite",
        initialized: true,
        schemaVersion: schemaVersion ?? "unknown",
        sqlitePath: this.sqlitePath,
        walEnabled: journalMode === "wal",
        busyTimeoutMs,
        runtimeCounts: {
          runs: counts.runs,
          tasks: counts.tasks,
          invocations: counts.invocations,
          backgroundInvocations: counts.backgroundInvocations,
          meshEvents: counts.meshEvents
        }
      };
    } catch (error) {
      return {
        backend: "sqlite",
        initialized: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Upsert a single run row into the runs table.
   * Updates state_snapshots to keep compatibility.
   */
  async upsertRun(run: import("../../types").MeshRun): Promise<void> {
    await this.init();
    const db = await this.database();
    db.exec("begin immediate");
    try {
      db.prepare("insert or replace into runs(run_id,status,updated_at,raw_json) values (?,?,?,?)").run(
        run.runId,
        run.status,
        run.updatedAt,
        JSON.stringify(run)
      );
      // Refresh state_snapshots for compatibility
      const state = await this.loadState();
      state.runs[run.runId] = run;
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(
        JSON.stringify(state),
        (new Date()).toISOString()
      );
      db.exec("commit");
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  /**
   * Upsert a single task row into the tasks table.
   * Updates state_snapshots to keep compatibility.
   */
  async upsertTask(task: import("../../types").MeshTask): Promise<void> {
    await this.init();
    const db = await this.database();
    db.exec("begin immediate");
    try {
      db.prepare("insert or replace into tasks(task_id,run_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?)").run(
        task.taskId,
        task.runId,
        task.agentId,
        task.status,
        task.updatedAt,
        JSON.stringify(task)
      );
      // Refresh state_snapshots for compatibility
      const state = await this.loadState();
      state.tasks[task.taskId] = task;
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(
        JSON.stringify(state),
        (new Date()).toISOString()
      );
      db.exec("commit");
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  /**
   * Upsert a single invocation row.
   */
  async upsertInvocation(inv: import("../../types").AgentInvocation): Promise<void> {
    await this.init();
    const db = await this.database();
    db.exec("begin immediate");
    try {
      db.prepare("insert or replace into invocations(invocation_id,run_id,task_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?,?)").run(
        inv.invocationId,
        inv.runId,
        inv.taskId,
        inv.targetAgentId,
        inv.status,
        inv.updatedAt,
        JSON.stringify(inv)
      );
      const state = await this.loadState();
      state.invocations[inv.invocationId] = inv;
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(
        JSON.stringify(state),
        (new Date()).toISOString()
      );
      db.exec("commit");
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  /**
   * Upsert a single background invocation row.
   */
  async upsertBackgroundInvocation(bg: import("../../types").BackgroundInvocation): Promise<void> {
    await this.init();
    const db = await this.database();
    db.exec("begin immediate");
    try {
      db.prepare("insert or replace into background_invocations(background_id,invocation_id,run_id,task_id,agent_id,status,updated_at,raw_json) values (?,?,?,?,?,?,?,?)").run(
        bg.backgroundId,
        bg.invocationId,
        bg.runId,
        bg.taskId,
        bg.agentId,
        bg.status,
        bg.updatedAt,
        JSON.stringify(bg)
      );
      const state = await this.loadState();
      state.backgroundInvocations[bg.backgroundId] = bg;
      db.prepare("insert or replace into state_snapshots(id, raw_json, updated_at) values (1, ?, ?)").run(
        JSON.stringify(state),
        (new Date()).toISOString()
      );
      db.exec("commit");
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  async importJsonStoreIfEmpty(statePath = join(isAbsolute(this.root) ? this.root : join(this.cwd, this.root), "state.json")): Promise<boolean> {
    await this.init();
    const hasRows = (await this.database()).prepare("select count(*) as count from runs").get()?.count || (await this.database()).prepare("select count(*) as count from tasks").get()?.count;
    if (hasRows) return false;
    const text = await readFile(statePath, "utf8").catch(() => "");
    if (!text.trim()) return false;
    await this.saveState(normalizeState(JSON.parse(text)));
    return true;
  }

  /**
   * Record a migration run for idempotency and audit
   */
  async recordMigrationRun(options: {
    migrationId: string;
    sourceStateSha256?: string;
    sourceEventsSha256?: string;
    status: "pending" | "completed" | "failed";
    reportJson?: Record<string, unknown>;
  }): Promise<void> {
    await this.init();
    const db = await this.database();
    const now_ts = new Date().toISOString();
    const completedAt = options.status === "pending" ? null : now_ts;
    db.prepare(
      "insert or replace into migration_runs (migration_id, source_state_sha256, source_events_sha256, started_at, completed_at, status, report_json) values (?, ?, ?, ?, ?, ?, ?)"
    ).run(
      options.migrationId,
      options.sourceStateSha256 ?? null,
      options.sourceEventsSha256 ?? null,
      options.status === "pending" ? now_ts : new Date().toISOString(),
      completedAt,
      options.status,
      options.reportJson ? JSON.stringify(options.reportJson) : null
    );
  }

  /**
   * Get migration run history
   */
  async getMigrationHistory(limit: number = 100): Promise<Array<{
    migrationId: string;
    sourceStateSha256?: string;
    sourceEventsSha256?: string;
    startedAt: string;
    completedAt?: string;
    status: string;
  }>> {
    await this.init();
    const db = await this.database();
    return db
      .prepare(
        "select migration_id, source_state_sha256, source_events_sha256, started_at, completed_at, status from migration_runs order by started_at desc limit ?"
      )
      .all(limit)
      .map(row => ({
        migrationId: row.migration_id,
        sourceStateSha256: row.source_state_sha256 ?? undefined,
        sourceEventsSha256: row.source_events_sha256 ?? undefined,
        startedAt: row.started_at,
        completedAt: row.completed_at ?? undefined,
        status: row.status
      }));
  }
}
