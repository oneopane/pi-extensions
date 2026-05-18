import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, SqliteMeshStoreBackend } from "../src/store";
import { SqlitePamExecutionLog } from "../src/kernel";
import { migrateJsonStoreToSqlite } from "../src/core/storage/sqliteMigration";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { getPamStore } from "../src/registerSupport";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-store-test-")); return new MeshStore(join(root, "store"), root); }

describe("mesh store durability", () => {
  test("load repairs state files with stale trailing data after a valid JSON object", async () => {
    const store = await tempStore();
    await store.init();
    const state = await store.load();
    state.agents["repair-agent"] = { agentId: "repair-agent", role: "custom", status: "enabled", session: { sessionId: "repair-agent", sessionDir: "", bindingStatus: "missing", interactable: false }, cwd: store.cwd, maxDepth: 3, remainingDepth: 3, createdAt: "2026-05-15T00:00:00.000Z", updatedAt: "2026-05-15T00:00:00.000Z" };
    await store.save(state);
    const valid = await readFile(store.statePath, "utf8");
    await writeFile(store.statePath, `${valid}typedAgentRevisions": {}}\n}\n`);

    const repaired = await store.load();
    expect(repaired.agents["repair-agent"]?.role).toBe("custom");
    const repairedText = await readFile(store.statePath, "utf8");
    expect(() => JSON.parse(repairedText)).not.toThrow();
    expect(repairedText.endsWith("}\n")).toBe(true);
  });

  test("update serializes concurrent mutations", async () => {
    const store = await tempStore();
    await Promise.all(Array.from({ length: 8 }, (_, index) => store.update(`counter-${index}`, async state => {
      const current = Number((state.runs.counter as any)?.count ?? 0);
      await new Promise(resolve => setTimeout(resolve, 2));
      (state.runs as any).counter = { count: current + 1 };
    })));
    expect((await store.load()).runs.counter as any).toEqual({ count: 8 });
  });

  test("extension runtime store helper reuses one update queue per root and cwd", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-runtime-store-test-"));
    const first = getPamStore(join(root, "store"), root);
    const second = getPamStore(join(root, "store"), root);
    expect(second).toBe(first);

    await Promise.all(Array.from({ length: 8 }, (_, index) => second.update(`singleton-counter-${index}`, async state => {
      const current = Number((state.runs.singletonCounter as any)?.count ?? 0);
      await new Promise(resolve => setTimeout(resolve, 2));
      (state.runs as any).singletonCounter = { count: current + 1 };
    })));
    expect((await first.load()).runs.singletonCounter as any).toEqual({ count: 8 });
  });

  test("load initializes and repairs relation and attention containers", async () => {
    const store = await tempStore();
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
    const jsonStore = new MeshStore(join(root, "store"), root);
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
    const jsonStore = new MeshStore(join(root, "store"), root);
    await jsonStore.update("seed", state => { state.runs["run-dry"] = { runId: "run-dry", status: "queued", rootTaskIds: [], createdAt: "2026-05-17T00:00:00.000Z", updatedAt: "2026-05-17T00:00:00.000Z" }; });
    const sqlitePath = join(root, "dry.sqlite");
    const report = await migrateJsonStoreToSqlite({ root: join(root, "store"), cwd: root, sqlitePath, outDir: join(root, "reports"), dryRun: true });
    expect(report.counts.runs).toBe(1);
    expect(report.sourceStats.stateSnapshot.indexed).toBe(1);
    expect(report.reportPath).toBeTruthy();
    expect(existsSync(sqlitePath)).toBe(false);
  });

  test("sqlite migration reports skipped and malformed sources by category", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-sqlite-reporting-test-"));
    const jsonStore = new MeshStore(join(root, "store"), root);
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
});
