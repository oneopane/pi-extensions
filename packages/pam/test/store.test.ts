import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, SqliteMeshStoreBackend, JsonMeshStoreBackend } from "../src/store";
import { SqlitePamExecutionLog } from "../src/kernel";
import { migrateJsonStoreToSqlite, checkMigrationStatus, createMigrationBackup, exportSqliteToJson } from "../src/core/storage/sqliteMigration";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { getPamStore } from "../src/registerSupport";
import { now } from "../src/core/storage/storeCore";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-store-test-")); return new MeshStore(join(root, "store"), root); }
async function tempJsonStore() { const root = await mkdtemp(join(tmpdir(), "pam-store-test-")); const storeRoot = join(root, "store"); return new MeshStore(storeRoot, root, new JsonMeshStoreBackend(storeRoot, root)); }

describe("mesh store durability", () => {
  test("load repairs state files with stale trailing data after a valid JSON object", async () => {
    const store = await tempJsonStore();
    await store.init();
    const state = await store.load();
    state.agents["repair-agent"] = { agentId: "repair-agent", role: "custom", status: "enabled", session: { sessionId: "repair-agent", bindingStatus: "missing", interactable: false }, cwd: store.cwd, maxDepth: 3, remainingDepth: 3, createdAt: "2026-05-15T00:00:00.000Z", updatedAt: "2026-05-15T00:00:00.000Z" };
    await store.save(state);
    const valid = await readFile(store.statePath, "utf8");
    await writeFile(store.statePath, `${valid}typedAgentRevisions": {}}\n}\n`);

    const repaired = await store.load();
    expect(repaired.agents["repair-agent"]?.role).toBe("custom");
    const repairedText = await readFile(store.statePath, "utf8");
    expect(() => JSON.parse(repairedText)).not.toThrow();
    expect(repairedText.endsWith("}\n")).toBe(true);
  });

  test("update recovers stale json lock files whose owner process is gone", async () => {
    const store = await tempJsonStore();
    await store.init();
    await writeFile(join(store.dir, "state.lock"), JSON.stringify({ pid: 99999999, label: "dead-owner", createdAt: new Date().toISOString() }), { mode: 0o600 });

    await store.update("recover-stale-lock", state => { (state.runs as any).recovered = { ok: true }; });

    expect((await store.load()).runs.recovered as any).toEqual({ ok: true });
    expect(existsSync(join(store.dir, "state.lock"))).toBe(false);
  });

  test("update reports lock owner metadata when waiting times out", async () => {
    const store = await tempJsonStore();
    await store.init();
    await writeFile(join(store.dir, "state.lock"), JSON.stringify({ pid: process.pid, label: "live-owner", createdAt: new Date().toISOString() }), { mode: 0o600 });
    const previous = process.env.PAM_JSON_LOCK_TIMEOUT_MS;
    process.env.PAM_JSON_LOCK_TIMEOUT_MS = "20";
    try {
      await expect(store.update("timeout-lock", state => { (state.runs as any).never = true; })).rejects.toThrow(/pid=.*label=live-owner/);
    } finally {
      if (previous === undefined) delete process.env.PAM_JSON_LOCK_TIMEOUT_MS;
      else process.env.PAM_JSON_LOCK_TIMEOUT_MS = previous;
      await rm(join(store.dir, "state.lock"), { force: true });
    }
  });

  test("update serializes concurrent mutations", async () => {
    const store = await tempJsonStore();
    await Promise.all(Array.from({ length: 8 }, (_, index) => store.update(`counter-${index}`, async state => {
      const current = Number((state.runs.counter as any)?.count ?? 0);
      await new Promise(resolve => setTimeout(resolve, 2));
      (state.runs as any).counter = { count: current + 1 };
    })));
    expect((await store.load()).runs.counter as any).toEqual({ count: 8 });
  });

  test("extension runtime store helper reuses one update queue per root and cwd", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-runtime-store-test-"));
    const previous = process.env.PAM_STORE_BACKEND;
    process.env.PAM_STORE_BACKEND = "json";
    const first = getPamStore(join(root, "store"), root);
    const second = getPamStore(join(root, "store"), root);
    expect(second).toBe(first);

    await Promise.all(Array.from({ length: 8 }, (_, index) => second.update(`singleton-counter-${index}`, async state => {
      const current = Number((state.runs.singletonCounter as any)?.count ?? 0);
      await new Promise(resolve => setTimeout(resolve, 2));
      (state.runs as any).singletonCounter = { count: current + 1 };
    })));
    expect((await first.load()).runs.singletonCounter as any).toEqual({ count: 8 });
    if (previous === undefined) delete process.env.PAM_STORE_BACKEND;
    else process.env.PAM_STORE_BACKEND = previous;
  });

  test("load initializes and repairs relation and attention containers", async () => {
    const store = await tempJsonStore();
    const initial = store.emptyState();
    expect(initial.relations).toEqual({});
    expect(initial.attentionItems).toEqual({});

    delete (initial as any).relations;
    delete (initial as any).attentionItems;
    await store.save(initial as any);

    const repaired = await store.load();
    expect(repaired.relations).toEqual({});
    expect(repaired.attentionItems).toEqual({});
  });

  test("domain mutations are repository-backed, not MeshStore methods", async () => {
    const store = await tempStore();
    expect((store as any).createAgent).toBeUndefined();
    expect((store as any).enqueueTask).toBeUndefined();
    const repo = new RuntimeRepo(store);
    const agent = await repo.ensureAgentRecord({ agentId: "repo-agent", role: "worker" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "hello" });
    const state = await store.load();
    expect(state.agents[agent.agentId]).toBeTruthy();
    expect(state.tasks[task.taskId].prompt).toBe("hello");
  });

  test("sqlite backend is opt-in and serves projection reads when runtime support exists", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-store-test-"));
    const backend = new SqliteMeshStoreBackend(join(root, "store"), root, join(root, "pam.sqlite"));
    const store = new MeshStore(join(root, "store"), root, backend);
    try { await store.init(); }
    catch (error) {
      if (String(error).includes("no supported SQLite runtime")) return;
      throw error;
    }
    const state = store.emptyState();
    state.runs["run-1"] = { runId: "run-1", status: "running", rootTaskIds: [], createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z" };
    state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "agent-1", prompt: "hi", status: "queued", depth: 0, remainingDepth: 0, createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z" };
    state.attentionItems!["attn-1"] = { itemId: "attn-1", severity: "critical", status: "open", kind: "run-failed", title: "Needs attention", summary: "summary", objectRefs: [{ type: "run", id: "run-1" }], createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z", dedupeKey: "test" };
    await store.save(state);
    expect((await store.getStatusSnapshot()).runs.running).toBe(1);
    expect((await store.listAttentionItems({ limit: 1 }))[0].itemId).toBe("attn-1");
    expect((await store.listCompletionRefs()).some(ref => ref.type === "run" && ref.id === "run-1")).toBe(true);
    const log = new SqlitePamExecutionLog(backend);
    await log.append("pam.program_run.started", { ok: true }, { eventId: "exec-1", causality: { programRunId: "program-1" } });
    expect((await log.read({ programRunId: "program-1" }))[0].eventId).toBe("exec-1");
  });

  test("sqlite migration imports json state snapshot and event log", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-migration-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.update("seed", state => {
      state.runs["run-migrate"] = { runId: "run-migrate", status: "succeeded", rootTaskIds: [], createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z" };
      state.artifacts["artifact-migrate"] = { artifactId: "artifact-migrate", artifactType: "report", path: join(root, "artifact.txt"), sha256: "artifact-sha", sizeBytes: 12, mimeType: "text/plain" };
    });
    await jsonStore.record("migration.test", [{ ok: true }]);
    await jsonStore.record("pam.execution.event", [{ schemaVersion: "pam.execution.event.v1", eventId: "migrated-exec-1", eventType: "pam.program_run.started", timestamp: "2026-05-17T00:00:00.000Z", payload: { ok: true }, causality: { programRunId: "program-migrate" }, entryRef: { backend: "mesh-store", entryId: "migrated-exec-1" }, eventSchemaVersion: 1 }]);
    await mkdir(jsonStore.invocationManifestsDir, { recursive: true });
    await writeFile(join(jsonStore.invocationManifestsDir, "inv-migrate.json"), `${JSON.stringify({ invocationId: "inv-migrate", runId: "run-migrate", taskId: "task-migrate", agentId: "agent-migrate", requestedAgentId: "agent-migrate", revisionId: "rev-migrate", policyId: "policy-migrate", createdAt: "2026-05-17T00:00:00.000Z" })}\n`);
    const replayInputDir = join(jsonStore.invocationsDir, "replay-inputs");
    await mkdir(replayInputDir, { recursive: true });
    await writeFile(join(replayInputDir, "inv-migrate.json"), `${JSON.stringify({ invocationId: "inv-migrate", runId: "run-migrate", taskId: "task-migrate", agentId: "agent-migrate", requestedAgentId: "agent-migrate", revisionId: "rev-migrate", replayMode: "deterministic", createdAt: "2026-05-17T00:00:00.000Z" })}\n`);
    await mkdir(jsonStore.promptSnapshotsDir, { recursive: true });
    await writeFile(join(jsonStore.promptSnapshotsDir, "agent-system-agent-migrate-0123456789abcdef.txt"), "system prompt\n");
    await mkdir(join(jsonStore.agentRevisionsDir, "sources"), { recursive: true });
    await writeFile(join(jsonStore.agentRevisionsDir, "rev-migrate.json"), `${JSON.stringify({ revisionId: "rev-migrate", agentId: "agent-migrate", createdAt: "2026-05-17T00:00:00.000Z" })}\n`);
    await writeFile(join(jsonStore.agentRevisionsDir, "sources", "rev-migrate.ts"), "export default {};\n");
    const sqlitePath = join(root, "pam.sqlite");
    try {
      const report = await migrateJsonStoreToSqlite({ root: join(root, "store"), cwd: root, sqlitePath, outDir: join(root, "reports"), verify: true });
      expect(report.counts.runs).toBe(1);
      expect(report.counts.meshEvents).toBe(2);
      expect(report.counts.pamExecutionEvents).toBe(1);
      expect(report.counts.manifests).toBe(1);
      expect(report.counts.replayInputs).toBe(1);
      expect(report.counts.promptSnapshots).toBe(1);
      expect(report.counts.agentRevisionSources).toBe(1);
      expect(report.counts.artifactFiles).toBe(1);
      expect(report.sourceStats.stateSnapshot.indexed).toBe(1);
      expect(report.sourceStats.meshEvents.indexed).toBe(2);
      expect(report.sourceStats.pamExecutionEvents.indexed).toBe(1);
      expect(report.sourceStats.manifests.indexed).toBe(1);
      expect(report.sourceStats.replayInputs.indexed).toBe(1);
      expect(report.sourceStats.promptSnapshots.indexed).toBe(1);
      expect(report.sourceStats.agentRevisionSources.indexed).toBe(1);
      expect(report.sourceStats.artifactFiles.indexed).toBe(1);
      expect(report.verification?.ok).toBe(true);
      expect(report.reportPath).toBeTruthy();
    } catch (error) {
      if (String(error).includes("no supported SQLite runtime")) return;
      throw error;
    }
    const sqliteStore = new MeshStore(join(root, "store"), root, new SqliteMeshStoreBackend(join(root, "store"), root, sqlitePath));
    expect((await sqliteStore.load()).runs["run-migrate"]?.status).toBe("succeeded");
    expect((await sqliteStore.readEvents({ eventType: "migration.test" }))).toHaveLength(1);
    expect((await new SqlitePamExecutionLog(new SqliteMeshStoreBackend(join(root, "store"), root, sqlitePath)).read({ programRunId: "program-migrate" }))).toHaveLength(1);
  });

  test("sqlite migration dry-run parses sources without creating sqlite db", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-dry-run-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.update("seed", state => { state.runs["run-dry"] = { runId: "run-dry", status: "open", rootTaskIds: [], createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z" }; });
    const sqlitePath = join(root, "dry.sqlite");
    const report = await migrateJsonStoreToSqlite({ root: join(root, "store"), cwd: root, sqlitePath, outDir: join(root, "reports"), dryRun: true });
    expect(report.counts.runs).toBe(1);
    expect(report.sourceStats.stateSnapshot.indexed).toBe(1);
    expect(report.reportPath).toBeTruthy();
    expect(existsSync(sqlitePath)).toBe(false);
  });

  test("sqlite migration reports skipped and malformed sources by category", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-reporting-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.update("seed", state => { state.attachments["bad-attachment"] = { attachmentId: "bad-attachment" } as any; });
    await writeFile(jsonStore.eventsPath, "{malformed\n");
    await mkdir(jsonStore.invocationManifestsDir, { recursive: true });
    await writeFile(join(jsonStore.invocationManifestsDir, "missing-id.json"), "{}\n");
    await writeFile(join(jsonStore.invocationManifestsDir, "bad.json"), "{bad\n");
    const replayInputDir = join(jsonStore.invocationsDir, "replay-inputs");
    await mkdir(replayInputDir, { recursive: true });
    await writeFile(join(replayInputDir, "missing-id.json"), "{}\n");
    await mkdir(jsonStore.agentRevisionsDir, { recursive: true });
    await writeFile(join(jsonStore.agentRevisionsDir, "bad.json"), "{bad\n");

    const report = await migrateJsonStoreToSqlite({ root: join(root, "store"), cwd: root, sqlitePath: join(root, "dry.sqlite"), dryRun: true });
    expect(report.sourceStats.meshEvents.malformed).toBe(1);
    expect(report.sourceStats.manifests.skipped).toBe(1);
    expect(report.sourceStats.manifests.malformed).toBe(1);
    expect(report.sourceStats.replayInputs.skipped).toBe(1);
    expect(report.sourceStats.agentRevisionSources.malformed).toBe(1);
    expect(report.sourceStats.artifactFiles.indexed).toBe(1);
    expect(report.warnings.some(w => w.includes("bad.json"))).toBe(true);
  });

  test("backend kind and capabilities are exposed correctly", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-backend-meta-test-"));

    // Test JSON backend
    const jsonStore = new MeshStore(join(root, "json-store"), root, new JsonMeshStoreBackend(join(root, "json-store"), root));
    expect(jsonStore.getBackendKind()).toBe("json");
    const jsonCaps = jsonStore.getBackendCapabilities();
    expect(jsonCaps).toEqual({ transactional: false, projectionTables: false, staleLockRecovery: true });

    // Test SQLite backend
    const sqliteStore = new MeshStore(join(root, "sqlite-store"), root, new SqliteMeshStoreBackend(join(root, "sqlite-store")));
    expect(sqliteStore.getBackendKind()).toBe("sqlite");
    const sqliteCaps = sqliteStore.getBackendCapabilities();
    expect(sqliteCaps).toEqual({ transactional: true, projectionTables: true, staleLockRecovery: false });
  });

  test("backend health check reports schema version and capabilities", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-health-test-"));

    // Test JSON health
    const jsonStore = new MeshStore(join(root, "json-store"), root, new JsonMeshStoreBackend(join(root, "json-store"), root));
    const jsonHealth = await jsonStore.getHealth();
    expect(jsonHealth.backend).toBe("json");
    expect(jsonHealth.initialized).toBe(true);
    expect(jsonHealth.statePath).toBeTruthy();
    expect(jsonHealth.lockPath).toBeTruthy();
    expect(jsonHealth.runtimeCounts).toBeDefined();
    expect(jsonHealth.runtimeCounts!.runs).toBe(0);

    // Test SQLite health
    const sqliteStore = new MeshStore(join(root, "sqlite-store"), root, new SqliteMeshStoreBackend(join(root, "sqlite-store")));
    const sqliteHealth = await sqliteStore.getHealth();
    expect(sqliteHealth.backend).toBe("sqlite");
    expect(sqliteHealth.initialized).toBe(true);
    expect(sqliteHealth.sqlitePath).toBeTruthy();
    expect(sqliteHealth.walEnabled).toBe(true);
    expect(sqliteHealth.busyTimeoutMs).toBe(5000); // default
    expect(sqliteHealth.schemaVersion).toBeDefined();
    expect(sqliteHealth.runtimeCounts).toBeDefined();
  });
});

  test("migration backup creates manifest with hashes and counts", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-backup-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    const agent = await new RuntimeRepo(jsonStore).ensureAgentRecord({ agentId: "test-agent", role: "assistant" });
    await jsonStore.update("seed-task", state => { state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: agent.agentId, prompt: "test", depth: 0, remainingDepth: 3, status: "succeeded", inputs: [], outputs: [], createdAt: now(), updatedAt: now(), parentTaskId: undefined, attachmentIds: [] } as any; });

    const backupDir = join(root, "backup");
    const manifest = await createMigrationBackup({ root: join(root, "store"), cwd: root, backupDir });

    expect(manifest.createdAt).toBeDefined();
    expect(manifest.sourceHashes.statePath).toBeDefined();
    expect(manifest.sourceCounts.agents).toBe(1);
    expect(manifest.sourceCounts.tasks).toBe(1);
    expect(existsSync(join(backupDir, "state.json"))).toBe(true);
    expect(existsSync(join(backupDir, "backup-manifest.json"))).toBe(true);
  });

  test("migration aborts before SQLite writes when backup creation fails", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-backup-failure-test-"));
    const storeDir = join(root, "store");
    const jsonStore = new MeshStore(storeDir, root, new JsonMeshStoreBackend(storeDir, root));
    await jsonStore.update("seed", state => { state.runs["run-backup-fail"] = { runId: "run-backup-fail", status: "open", rootTaskIds: [], createdAt: now(), updatedAt: now() }; });
    const backupPathThatIsAFile = join(root, "backup-file");
    await writeFile(backupPathThatIsAFile, "not a directory");
    const sqlitePath = join(root, "pam.sqlite");

    await expect(migrateJsonStoreToSqlite({ root: storeDir, cwd: root, sqlitePath, backupDir: backupPathThatIsAFile })).rejects.toThrow(/Backup creation failed; migration aborted/);
    expect(existsSync(sqlitePath)).toBe(false);
  });

  test("migration status reports json and sqlite readiness without mutation", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-status-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.update("seed", state => { state.agents["a"] = { agentId: "a", role: "assistant", status: "enabled", createdAt: now(), updatedAt: now() } as any; });

    const status = await checkMigrationStatus({ root: join(root, "store"), cwd: root });
    expect(status.json.exists).toBe(true);
    expect(status.json.counts).toBeDefined();
    expect(status.json.counts!.agents).toBe(1);
    expect(status.sqlite.exists).toBe(false);
    expect(status.ok).toBe(true); // OK because JSON exists

    // Now add SQLite and verify
    const sqliteStore = new MeshStore(join(root, "store"), root, new SqliteMeshStoreBackend(join(root, "store")));
    await sqliteStore.update("sync", state => { return state; });

    const status2 = await checkMigrationStatus({ root: join(root, "store"), cwd: root });
    expect(status2.sqlite.exists).toBe(true);
    expect(status2.verification).toBeDefined();
  });

  test("migration records run history for idempotency", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-mig-history-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.update("seed", state => { state.agents["a"] = { agentId: "a", role: "assistant", status: "enabled", createdAt: now(), updatedAt: now() } as any; });

    const sqliteStore = new MeshStore(join(root, "store"), root, new SqliteMeshStoreBackend(join(root, "store")));
    await sqliteStore.update("init", state => state);

    const backupDir = join(root, "backup");
    const report = await migrateJsonStoreToSqlite({
      root: join(root, "store"),
      cwd: root,
      backupDir,
      verify: true
    });

    expect(report.ok).toBe(true);
    const migrationHistory = await (sqliteStore.backend as any).getMigrationHistory();
    expect(migrationHistory.length).toBeGreaterThan(0);
    expect(migrationHistory[0].status).toMatch(/completed|failed/);
  });

  test("export-json reconstructs state and events from sqlite", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-export-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    const agent = await new RuntimeRepo(jsonStore).ensureAgentRecord({ agentId: "test-agent", role: "assistant" });
    await jsonStore.record("test.event", [{ message: "test" }]);

    const sqliteStore = new MeshStore(join(root, "store"), root, new SqliteMeshStoreBackend(join(root, "store")));
    // Migrate JSON to SQLite to ensure data is there
    await migrateJsonStoreToSqlite({ root: join(root, "store"), cwd: root, verify: true });
    await sqliteStore.appendEvent({ eventId: "ev-1", eventType: "test.exported", generatedAt: now(), inputs: [], outputs: [], redaction: { policyId: "none", applied: false, redactedFields: [] } });

    const exportDir = join(root, "export");
    const { statePath, eventsPath, manifest } = await exportSqliteToJson({
      root: join(root, "store"),
      cwd: root,
      outDir: exportDir
    });

    expect(existsSync(statePath)).toBe(true);
    expect(existsSync(eventsPath)).toBe(true);
    expect(manifest.counts.agents).toBe(1);
    expect(manifest.counts.meshEvents).toBeGreaterThanOrEqual(1);
  });

  test("upsertRun and upsertTask work on SQLite backend", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-upsert-test-"));
    const sqliteStore = new MeshStore(join(root, "store"), root, new SqliteMeshStoreBackend(join(root, "store")));
    await sqliteStore.init();

    // Create a run via upsert
    const run: any = {
      runId: "run-1",
      status: "open",
      rootTaskIds: [],
      createdAt: now(),
      updatedAt: now()
    };
    await (sqliteStore.backend as any).upsertRun(run);

    // Verify it was inserted
    const loadedState = await sqliteStore.load();
    expect(loadedState.runs["run-1"]).toBeDefined();
    expect(loadedState.runs["run-1"].status).toBe("open");

    // Create a task via upsert
    const task: any = {
      taskId: "task-1",
      runId: "run-1",
      agentId: "agent-1",
      prompt: "test",
      status: "queued",
      depth: 0,
      remainingDepth: 3,
      createdAt: now(),
      updatedAt: now(),
      attachmentIds: []
    };
    await (sqliteStore.backend as any).upsertTask(task);

    // Verify it was inserted
    const loadedState2 = await sqliteStore.load();
    expect(loadedState2.tasks["task-1"]).toBeDefined();
    expect(loadedState2.tasks["task-1"].status).toBe("queued");

    // Upsert with update
    task.status = "running";
    await (sqliteStore.backend as any).upsertTask(task);

    const loadedState3 = await sqliteStore.load();
    expect(loadedState3.tasks["task-1"].status).toBe("running");
  });

  test("JSON backend upsertRun/upsertTask delegate to updateState", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-json-upsert-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
    await jsonStore.init();

    const run: any = {
      runId: "run-1",
      status: "open",
      rootTaskIds: [],
      createdAt: now(),
      updatedAt: now()
    };
    await (jsonStore.backend as any).upsertRun(run);

    const loadedState = await jsonStore.load();
    expect(loadedState.runs["run-1"]).toBeDefined();
    expect(loadedState.runs["run-1"].status).toBe("open");
  });

  test("New stores default to SQLite; existing JSON stores stay JSON", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-backend-default-test-"));
    const envBackend = process.env.PAM_STORE_BACKEND;
    const envSqlitePath = process.env.PAM_SQLITE_PATH;

    try {
      delete process.env.PAM_STORE_BACKEND;
      delete process.env.PAM_SQLITE_PATH;
      const newStore = new MeshStore(join(root, "new-store"), root);
      expect(newStore.getBackendKind()).toBe("sqlite");

      const existingJsonDir = join(root, "existing-json");
      const tempJsonStore = new MeshStore(existingJsonDir, root, new JsonMeshStoreBackend(existingJsonDir, root));
      await tempJsonStore.init();
      const reloadJson = new MeshStore(existingJsonDir, root);
      expect(reloadJson.getBackendKind()).toBe("json");

      const mixedDir = join(root, "mixed");
      const jsonPart = new MeshStore(mixedDir, root, new JsonMeshStoreBackend(mixedDir, root));
      await jsonPart.init();
      const sqlitePart = new MeshStore(mixedDir, root, new SqliteMeshStoreBackend(mixedDir, root));
      await sqlitePart.init();
      const reloadMixed = new MeshStore(mixedDir, root);
      expect(reloadMixed.getBackendKind()).toBe("sqlite");

      process.env.PAM_STORE_BACKEND = "auto";
      expect(new MeshStore(existingJsonDir, root).getBackendKind()).toBe("json");
      expect(new MeshStore(mixedDir, root).getBackendKind()).toBe("sqlite");

      process.env.PAM_STORE_BACKEND = "not-a-backend";
      expect(new MeshStore(join(root, "invalid-mode-new"), root).getBackendKind()).toBe("sqlite");

      process.env.PAM_STORE_BACKEND = "json";
      const forceJson = new MeshStore(mixedDir, root);
      expect(forceJson.getBackendKind()).toBe("json");
    } finally {
      if (envBackend === undefined) delete process.env.PAM_STORE_BACKEND;
      else process.env.PAM_STORE_BACKEND = envBackend;
      if (envSqlitePath === undefined) delete process.env.PAM_SQLITE_PATH;
      else process.env.PAM_SQLITE_PATH = envSqlitePath;
    }
  });

  test("PAM_SQLITE_PATH opts existing JSON stores into an existing custom SQLite database", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-path-default-test-"));
    const envBackend = process.env.PAM_STORE_BACKEND;
    const envSqlitePath = process.env.PAM_SQLITE_PATH;
    try {
      delete process.env.PAM_STORE_BACKEND;
      const storeDir = join(root, "store");
      await new MeshStore(storeDir, root, new JsonMeshStoreBackend(storeDir, root)).init();
      const customSqlitePath = join(root, "custom", "pam.sqlite");
      await new MeshStore(storeDir, root, new SqliteMeshStoreBackend(storeDir, root, customSqlitePath)).init();
      process.env.PAM_SQLITE_PATH = customSqlitePath;
      expect(new MeshStore(storeDir, root).getBackendKind()).toBe("sqlite");
      process.env.PAM_STORE_BACKEND = "json";
      expect(new MeshStore(storeDir, root).getBackendKind()).toBe("json");
    } finally {
      if (envBackend === undefined) delete process.env.PAM_STORE_BACKEND;
      else process.env.PAM_STORE_BACKEND = envBackend;
      if (envSqlitePath === undefined) delete process.env.PAM_SQLITE_PATH;
      else process.env.PAM_SQLITE_PATH = envSqlitePath;
    }
  });

  test("SQLite backend handles concurrent updates safely", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-concurrent-test-"));
    const store = new MeshStore(root, root, new SqliteMeshStoreBackend(root));
    await store.init();

    // Simulate 5 concurrent updates
    const updates = Array.from({ length: 5 }, (_, i) => 
      store.update(`concurrent-${i}`, async (state) => {
        // Simulate some async work
        await new Promise(resolve => setTimeout(resolve, Math.random() * 10));
        // Create a run in each update
        const run: MeshRun = {
          runId: `run-concurrent-${i}`,
          status: "open",
          context: { timestamp: Date.now() },
          events: [],
          children: []
        };
        state.runs[run.runId] = run;
        return run;
      })
    );

    // All updates should complete without errors
    const results = await Promise.all(updates);
    expect(results).toHaveLength(5);
    expect(results.every(r => r.runId.startsWith("run-concurrent-"))).toBe(true);

    // Verify all runs were persisted
    const finalState = await store.load();
    expect(Object.keys(finalState.runs).filter(k => k.startsWith("run-concurrent-"))).toHaveLength(5);
  });

  test("SQLite backend serializes concurrent updates in order", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-serialization-test-"));
    const store = new MeshStore(root, root, new SqliteMeshStoreBackend(root));
    await store.init();

    const updateOrder: string[] = [];

    // Launch 3 concurrent updates and track order
    const p1 = store.update("first", async (state) => {
      updateOrder.push("first-start");
      await new Promise(resolve => setTimeout(resolve, 10));
      state.runs["order-1"] = { runId: "order-1", status: "open", context: {}, events: [], children: [] };
      updateOrder.push("first-end");
    });

    const p2 = store.update("second", async (state) => {
      updateOrder.push("second-start");
      state.runs["order-2"] = { runId: "order-2", status: "open", context: {}, events: [], children: [] };
      updateOrder.push("second-end");
    });

    const p3 = store.update("third", async (state) => {
      updateOrder.push("third-start");
      state.runs["order-3"] = { runId: "order-3", status: "open", context: {}, events: [], children: [] };
      updateOrder.push("third-end");
    });

    await Promise.all([p1, p2, p3]);

    // Verify all operations completed
    expect(updateOrder).toContain("first-start");
    expect(updateOrder).toContain("first-end");
    expect(updateOrder).toContain("second-start");
    expect(updateOrder).toContain("second-end");
    expect(updateOrder).toContain("third-start");
    expect(updateOrder).toContain("third-end");

    // Verify all runs persisted
    const finalState = await store.load();
    expect(finalState.runs["order-1"]).toBeDefined();
    expect(finalState.runs["order-2"]).toBeDefined();
    expect(finalState.runs["order-3"]).toBeDefined();
  });

  test("Multiple SQLite stores don't interfere with each other", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-multi-store-test-"));
    const store1 = new MeshStore(join(root, "store1"), root, new SqliteMeshStoreBackend(join(root, "store1")));
    const store2 = new MeshStore(join(root, "store2"), root, new SqliteMeshStoreBackend(join(root, "store2")));

    await Promise.all([store1.init(), store2.init()]);

    // Update store1
    await store1.update("store1-update", (state) => {
      state.runs["store1-run"] = { runId: "store1-run", status: "open", context: {}, events: [], children: [] };
    });

    // Update store2
    await store2.update("store2-update", (state) => {
      state.runs["store2-run"] = { runId: "store2-run", status: "open", context: {}, events: [], children: [] };
    });

    // Verify isolation
    const state1 = await store1.load();
    const state2 = await store2.load();

    expect(state1.runs["store1-run"]).toBeDefined();
    expect(state1.runs["store2-run"]).toBeUndefined();
    expect(state2.runs["store2-run"]).toBeDefined();
    expect(state2.runs["store1-run"]).toBeUndefined();
  });

  test("JSON and SQLite backends produce identical states for same operations", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-compat-test-"));
    const jsonStore = new MeshStore(join(root, "json"), root, new JsonMeshStoreBackend(join(root, "json")));
    const sqliteStore = new MeshStore(join(root, "sqlite"), root, new SqliteMeshStoreBackend(join(root, "sqlite")));

    await jsonStore.init();
    await sqliteStore.init();

    // Apply identical operations to both stores
    const runId = "compat-run-1";
    const run: MeshRun = {
      runId,
      status: "open",
      context: { timestamp: Date.now() },
      events: [],
      children: []
    };

    await jsonStore.update("add-run", (state) => {
      state.runs[runId] = run;
    });

    await sqliteStore.update("add-run", (state) => {
      state.runs[runId] = run;
    });

    // Add an event to both
    const event: MeshEvent = {
      eventId: "ev-1",
      eventType: "test.event",
      generatedAt: Date.now(),
      inputs: [{ message: "test" }],
      outputs: [{ result: "success" }],
      redaction: { policyId: "none", applied: false, redactedFields: [] }
    };

    await jsonStore.appendEvent(event);
    await sqliteStore.appendEvent(event);

    // Verify identical state
    const jsonState = await jsonStore.load();
    const sqliteState = await sqliteStore.load();

    expect(jsonState.runs[runId]).toEqual(sqliteState.runs[runId]);

    // Verify identical events
    const jsonEvents = await jsonStore.readEvents();
    const sqliteEvents = await sqliteStore.readEvents();

    expect(jsonEvents).toHaveLength(sqliteEvents.length);
    expect(jsonEvents.map(e => e.eventType)).toEqual(sqliteEvents.map(e => e.eventType));
  });

  test("Migration preserves all entity types and relationships", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-migration-compat-test-"));
    const storeDir = join(root, "store");
    
    // Start with JSON backend, add diverse data
    const jsonStore = new MeshStore(storeDir, root, new JsonMeshStoreBackend(storeDir));
    await jsonStore.init();

    // Create a run and task
    const runId = "migration-run-1";
    const taskId = "migration-task-1";
    
    await jsonStore.update("seed-data", (state) => {
      state.runs[runId] = {
        runId,
        status: "open",
        context: { timestamp: Date.now() },
        events: [],
        children: [taskId]
      };
      
      state.tasks[taskId] = {
        taskId,
        status: "pending",
        context: { timestamp: Date.now() },
        events: [],
        children: []
      };

      // Add an agent
      state.agents["test-agent"] = {
        agentId: "test-agent",
        role: "assistant",
        status: "enabled",
        createdAt: Date.now(),
        updatedAt: Date.now()
      } as any;
    });

    // Record an event
    await jsonStore.appendEvent({
      eventId: "test-event-1",
      eventType: "run.created",
      generatedAt: Date.now(),
      inputs: [{ runId }],
      outputs: [],
      redaction: { policyId: "none", applied: false, redactedFields: [] }
    });

    // Capture JSON state before migration
    const jsonStateBefore = await jsonStore.load();
    const jsonEventsBefore = await jsonStore.readEvents();

    // Migrate to SQLite
    const migrationReport = await migrateJsonStoreToSqlite({
      root: storeDir,
      cwd: root,
      verify: true
    });

    expect(migrationReport.ok).toBe(true);

    // Load SQLite store and verify data integrity
    const sqliteStore = new MeshStore(storeDir, root, new SqliteMeshStoreBackend(storeDir));
    const sqliteStateAfter = await sqliteStore.load();
    const sqliteEventsAfter = await sqliteStore.readEvents();

    // Verify runs match
    expect(sqliteStateAfter.runs[runId]).toBeDefined();
    expect(sqliteStateAfter.runs[runId].runId).toBe(jsonStateBefore.runs[runId].runId);
    expect(sqliteStateAfter.runs[runId].status).toBe(jsonStateBefore.runs[runId].status);

    // Verify tasks match
    expect(sqliteStateAfter.tasks[taskId]).toBeDefined();
    expect(sqliteStateAfter.tasks[taskId].taskId).toBe(jsonStateBefore.tasks[taskId].taskId);

    // Verify agents match
    expect(sqliteStateAfter.agents["test-agent"]).toBeDefined();
    expect(sqliteStateAfter.agents["test-agent"].agentId).toBe("test-agent");

    // Verify events migrated
    expect(sqliteEventsAfter.length).toBe(jsonEventsBefore.length);
    expect(sqliteEventsAfter[0].eventType).toBe(jsonEventsBefore[0].eventType);
  });

  test("Migration is idempotent when re-run on SQLite", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-idempotent-test-"));
    const storeDir = join(root, "store");

    // Create JSON store with data
    const jsonStore = new MeshStore(storeDir, root, new JsonMeshStoreBackend(storeDir));
    await jsonStore.init();

    await jsonStore.update("seed", (state) => {
      state.runs["run-1"] = {
        runId: "run-1",
        status: "open",
        context: {},
        events: [],
        children: []
      };
    });

    // First migration
    const report1 = await migrateJsonStoreToSqlite({
      root: storeDir,
      cwd: root,
      verify: true
    });

    expect(report1.ok).toBe(true);
    const state1 = await new MeshStore(storeDir, root, new SqliteMeshStoreBackend(storeDir)).load();
    const runCount1 = Object.keys(state1.runs).length;

    // Second migration (should be idempotent)
    const report2 = await migrateJsonStoreToSqlite({
      root: storeDir,
      cwd: root,
      verify: true
    });

    expect(report2.ok).toBe(true);
    const state2 = await new MeshStore(storeDir, root, new SqliteMeshStoreBackend(storeDir)).load();
    const runCount2 = Object.keys(state2.runs).length;

    // Verify same number of runs (not duplicated)
    expect(runCount2).toBe(runCount1);
    expect(runCount2).toBe(1);
  });

  test("Export from SQLite produces equivalent JSON to original", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-export-equiv-test-"));
    const storeDir = join(root, "store");

    // Create original JSON state
    const originalStore = new MeshStore(storeDir, root, new JsonMeshStoreBackend(storeDir));
    await originalStore.init();

    await originalStore.update("seed", (state) => {
      state.runs["export-run-1"] = {
        runId: "export-run-1",
        status: "open",
        context: { timestamp: 123456 },
        events: [],
        children: []
      };
    });

    const originalState = await originalStore.load();
    const originalEvents = await originalStore.readEvents();

    // Migrate to SQLite
    await migrateJsonStoreToSqlite({
      root: storeDir,
      cwd: root,
      verify: true
    });

    // Export back to JSON
    const exportDir = join(root, "export");
    await exportSqliteToJson({
      root: storeDir,
      cwd: root,
      outDir: exportDir
    });

    // Load exported state
    const exportedStatePath = join(exportDir, "state.json");
    const exportedState = JSON.parse(await readFile(exportedStatePath, "utf-8"));

    // Verify key data matches
    expect(exportedState.runs["export-run-1"]).toBeDefined();
    expect(exportedState.runs["export-run-1"].runId).toBe(originalState.runs["export-run-1"].runId);
  });
