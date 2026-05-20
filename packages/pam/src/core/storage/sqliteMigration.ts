import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { MeshEvent } from "../../types";
import { assertPamExecutionEvent } from "../../kernel/events";
import { sha256File } from "./storeCore";
import { JsonMeshStoreBackend } from "./jsonBackend";
import { SqliteMeshStoreBackend } from "./sqliteBackend";

export interface SqliteMigrationOptions {
  root?: string;
  cwd?: string;
  sqlitePath?: string;
  outDir?: string;
  verify?: boolean;
  dryRun?: boolean;
  backupDir?: string;
}

export interface SqliteMigrationBackupManifest {
  createdAt: string;
  sourceHashes: { statePath: string; eventsPath: string };
  sourceCounts: Record<string, number>;
}

export interface SqliteMigrationStatus {
  ok: boolean;
  artifactType: "pamSqliteMigrationStatus";
  generatedAt: string;
  json: {
    exists: boolean;
    statePath?: string;
    eventsPath?: string;
    counts?: Record<string, number>;
    error?: string;
  };
  sqlite: {
    exists: boolean;
    sqlitePath?: string;
    schemaVersion?: string;
    counts?: Record<string, number>;
    error?: string;
  };
  verification?: {
    ok: boolean;
    mismatches: Array<{ key: string; json: number; sqlite: number }>;
  };
}

export interface SqliteMigrationCategoryReport {
  indexed: number;
  skipped: number;
  malformed: number;
  updated?: number;
  warnings: string[];
}

export interface SqliteMigrationReport {
  ok: boolean;
  artifactType: "pamSqliteMigrationReport";
  generatedAt: string;
  sqlitePath: string;
  sources: { statePath: string; eventsPath: string; manifestDir: string; replayInputDir: string; promptSnapshotDir: string; agentRevisionsDir: string };
  counts: { agents: number; runs: number; tasks: number; invocations: number; backgroundInvocations: number; attentionItems: number; meshEvents: number; pamExecutionEvents: number; manifests: number; replayInputs: number; promptSnapshots: number; agentRevisionSources: number; artifactFiles: number };
  sourceStats: Record<"stateSnapshot" | "meshEvents" | "pamExecutionEvents" | "manifests" | "replayInputs" | "promptSnapshots" | "agentRevisionSources" | "artifactFiles", SqliteMigrationCategoryReport>;
  warnings: string[];
  verification?: { ok: boolean; sqliteCounts: Record<string, number>; mismatches: Array<{ key: string; expected: number; actual: number }> };
  backupPath?: string;
  backupManifestPath?: string;
  reportPath?: string;
  reportSha256?: string;
}

const MAX_WARNINGS = 100;
const MAX_CATEGORY_WARNINGS = 20;

type MigrationCategory = SqliteMigrationReport["sourceStats"] extends Record<infer K, SqliteMigrationCategoryReport> ? K : never;

function emptyStats(): SqliteMigrationReport["sourceStats"] {
  return {
    stateSnapshot: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    meshEvents: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    pamExecutionEvents: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    manifests: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    replayInputs: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    promptSnapshots: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    agentRevisionSources: { indexed: 0, skipped: 0, malformed: 0, warnings: [] },
    artifactFiles: { indexed: 0, skipped: 0, malformed: 0, warnings: [] }
  };
}

function addWarning(stats: SqliteMigrationReport["sourceStats"], warnings: string[], category: MigrationCategory, message: string): void {
  const row = stats[category];
  if (row.warnings.length < MAX_CATEGORY_WARNINGS) row.warnings.push(message);
  else if (row.warnings.length === MAX_CATEGORY_WARNINGS) row.warnings.push(`Further ${String(category)} warnings omitted`);
  if (warnings.length < MAX_WARNINGS) warnings.push(message);
  else if (warnings.length === MAX_WARNINGS) warnings.push("Further migration warnings omitted");
}

async function readEvents(path: string, stats: SqliteMigrationReport["sourceStats"], warnings: string[]): Promise<MeshEvent[]> {
  const text = await readFile(path, "utf8").catch(() => "");
  const events: MeshEvent[] = [];
  let lineNo = 0;
  for (const line of text.split("\n")) {
    lineNo++;
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line) as MeshEvent); stats.meshEvents.indexed++; }
    catch (error) { stats.meshEvents.malformed++; addWarning(stats, warnings, "meshEvents", `Skipping malformed event line ${lineNo} in ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return events;
}

function parsePromptSnapshotName(name: string): { kind?: string; ownerId?: string } {
  const match = /^(agent-system|task)-(.+)-[a-f0-9]{16,}(?:\.txt)$/i.exec(name);
  return match ? { kind: match[1], ownerId: match[2] } : {};
}

async function listFiles(dir: string, suffix: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(entries.map(async entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(path, suffix);
    return entry.isFile() && entry.name.endsWith(suffix) ? [path] : [];
  }));
  return nested.flat();
}

export async function migrateJsonStoreToSqlite(options: SqliteMigrationOptions = {}): Promise<SqliteMigrationReport> {
  const cwd = options.cwd ?? process.cwd();
  const json = new JsonMeshStoreBackend(options.root, cwd);
  const sqlite = options.dryRun ? undefined : new SqliteMeshStoreBackend(options.root, cwd, options.sqlitePath);
  const warnings: string[] = [];
  const sourceStats = emptyStats();

  // Create backup if requested
  let backupPath: string | undefined;
  let backupManifestPath: string | undefined;
  if (options.backupDir && !options.dryRun) {
    try {
      await createMigrationBackup({
        root: options.root,
        cwd,
        backupDir: options.backupDir
      });
      backupPath = options.backupDir;
      backupManifestPath = join(options.backupDir, "backup-manifest.json");
    } catch (error) {
      throw new Error(`Backup creation failed; migration aborted before writing SQLite data: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  await json.init();
  await sqlite?.init();

  const state = await json.loadState();
  await sqlite?.saveState(state);
  sourceStats.stateSnapshot.indexed = existsSync(json.statePath) ? 1 : 0;
  sourceStats.stateSnapshot.skipped = existsSync(json.statePath) ? 0 : 1;

  const events = await readEvents(json.eventsPath, sourceStats, warnings);
  let pamExecutionEvents = 0;
  for (const event of events) {
    await sqlite?.appendMeshEvent(event);
    if (event.eventType !== "pam.execution.event") continue;
    for (const output of event.outputs ?? []) {
      try { await sqlite?.importPamExecutionEvent(assertPamExecutionEvent(output)); pamExecutionEvents++; sourceStats.pamExecutionEvents.indexed++; }
      catch { sourceStats.pamExecutionEvents.skipped++; }
    }
  }

  const manifests = await readdir(json.invocationManifestsDir).then(entries => entries.filter(name => name.endsWith(".json"))).catch(() => [] as string[]);
  let indexedManifests = 0;
  for (const name of manifests) {
    const path = join(json.invocationManifestsDir, name);
    try {
      const manifest = JSON.parse(await readFile(path, "utf8"));
      if (typeof manifest?.invocationId !== "string") { sourceStats.manifests.skipped++; addWarning(sourceStats, warnings, "manifests", `Skipping manifest without invocationId: ${path}`); continue; }
      await sqlite?.indexManifest(manifest, path, await sha256File(path));
      indexedManifests++;
      sourceStats.manifests.indexed++;
    } catch (error) { sourceStats.manifests.malformed++; addWarning(sourceStats, warnings, "manifests", `Skipping malformed manifest ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }

  const replayInputDir = join(json.invocationsDir, "replay-inputs");
  const replayInputs = await readdir(replayInputDir).then(entries => entries.filter(name => name.endsWith(".json"))).catch(() => [] as string[]);
  let indexedReplayInputs = 0;
  for (const name of replayInputs) {
    const path = join(replayInputDir, name);
    try {
      const input = JSON.parse(await readFile(path, "utf8"));
      if (typeof input?.invocationId !== "string") { sourceStats.replayInputs.skipped++; addWarning(sourceStats, warnings, "replayInputs", `Skipping replay input without invocationId: ${path}`); continue; }
      await sqlite?.indexReplayInput(input, path, await sha256File(path));
      indexedReplayInputs++;
      sourceStats.replayInputs.indexed++;
    } catch (error) { sourceStats.replayInputs.malformed++; addWarning(sourceStats, warnings, "replayInputs", `Skipping malformed replay input ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }

  const promptSnapshots = await readdir(json.promptSnapshotsDir).then(entries => entries.filter(name => name.endsWith(".txt"))).catch(() => [] as string[]);
  let indexedPromptSnapshots = 0;
  for (const name of promptSnapshots) {
    const path = join(json.promptSnapshotsDir, name);
    try {
      const info = await stat(path);
      const parsed = parsePromptSnapshotName(name);
      await sqlite?.indexPromptSnapshot({ path, ...parsed, sha256: await sha256File(path), sizeBytes: info.size, createdAt: info.birthtimeMs ? info.birthtime.toISOString() : null });
      indexedPromptSnapshots++;
      sourceStats.promptSnapshots.indexed++;
    } catch (error) { sourceStats.promptSnapshots.malformed++; addWarning(sourceStats, warnings, "promptSnapshots", `Skipping prompt snapshot ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }

  const revisionMetadata = new Map<string, any>();
  for (const path of await listFiles(json.agentRevisionsDir, ".json")) {
    try {
      const record = JSON.parse(await readFile(path, "utf8"));
      if (typeof record?.revisionId === "string") revisionMetadata.set(record.revisionId, record);
      else { sourceStats.agentRevisionSources.skipped++; addWarning(sourceStats, warnings, "agentRevisionSources", `Skipping agent revision metadata without revisionId: ${path}`); }
    } catch (error) { sourceStats.agentRevisionSources.malformed++; addWarning(sourceStats, warnings, "agentRevisionSources", `Skipping malformed agent revision metadata ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  let indexedAgentRevisionSources = 0;
  for (const path of await listFiles(json.agentRevisionsDir, ".ts")) {
    try {
      const revisionId = basename(path).replace(/\.ts$/, "");
      const record = revisionMetadata.get(revisionId);
      const info = await stat(path);
      await sqlite?.indexAgentRevisionSource({ path, revisionId, agentId: record?.agentId, sha256: await sha256File(path), sizeBytes: info.size, createdAt: record?.createdAt ?? (info.birthtimeMs ? info.birthtime.toISOString() : null), rawJson: record });
      indexedAgentRevisionSources++;
      sourceStats.agentRevisionSources.indexed++;
    } catch (error) { sourceStats.agentRevisionSources.malformed++; addWarning(sourceStats, warnings, "agentRevisionSources", `Skipping agent revision source ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  let indexedArtifactFiles = 0;
  const artifactRows = new Map<string, any>();
  for (const artifact of Object.values(state.artifacts ?? {}) as any[]) artifactRows.set(artifact.artifactId, artifact);
  for (const attachment of Object.values(state.attachments ?? {}) as any[]) artifactRows.set(attachment.artifactId ?? attachment.attachmentId, { ...attachment, artifactId: attachment.artifactId ?? attachment.attachmentId, artifactType: attachment.artifactType ?? "attachment" });
  for (const artifact of artifactRows.values()) {
    if (!artifact?.artifactId) { sourceStats.artifactFiles.skipped++; addWarning(sourceStats, warnings, "artifactFiles", "Skipping artifact/attachment metadata without artifactId"); continue; }
    await sqlite?.indexArtifactFile({ artifactId: artifact.artifactId, artifactType: artifact.artifactType, path: artifact.path, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes, mimeType: artifact.mimeType, ownerType: artifact.ownerType, ownerId: artifact.ownerId, rawJson: artifact });
    indexedArtifactFiles++;
    sourceStats.artifactFiles.indexed++;
  }
  if (!existsSync(json.statePath)) addWarning(sourceStats, warnings, "stateSnapshot", `Missing state snapshot: ${json.statePath}`);
  if (!existsSync(json.eventsPath)) addWarning(sourceStats, warnings, "meshEvents", `Missing event log: ${json.eventsPath}`);

  const report: SqliteMigrationReport = {
    ok: true,
    artifactType: "pamSqliteMigrationReport",
    generatedAt: new Date().toISOString(),
    sqlitePath: sqlite?.sqlitePath ?? options.sqlitePath ?? "dry-run",
    sources: { statePath: json.statePath, eventsPath: json.eventsPath, manifestDir: json.invocationManifestsDir, replayInputDir, promptSnapshotDir: json.promptSnapshotsDir, agentRevisionsDir: json.agentRevisionsDir },
    counts: {
      agents: Object.keys(state.agents).length,
      runs: Object.keys(state.runs).length,
      tasks: Object.keys(state.tasks).length,
      invocations: Object.keys(state.invocations ?? {}).length,
      backgroundInvocations: Object.keys(state.backgroundInvocations ?? {}).length,
      attentionItems: Object.keys(state.attentionItems ?? {}).length,
      meshEvents: events.length,
      pamExecutionEvents,
      manifests: indexedManifests,
      replayInputs: indexedReplayInputs,
      promptSnapshots: indexedPromptSnapshots,
      agentRevisionSources: indexedAgentRevisionSources,
      artifactFiles: indexedArtifactFiles
    },
    sourceStats,
    warnings
  };

  if (options.verify && sqlite) {
    const sqliteCounts = await sqlite.getIndexedCounts();
    const mismatches = Object.entries(report.counts).flatMap(([key, expected]) => key in sqliteCounts && sqliteCounts[key] !== expected ? [{ key, expected, actual: sqliteCounts[key] ?? 0 }] : []);
    report.verification = { ok: mismatches.length === 0, sqliteCounts, mismatches };
    if (mismatches.length) { report.ok = false; warnings.push(`SQLite verification found ${mismatches.length} count mismatch(es)`); }
  }

  if (backupPath) {
    report.backupPath = backupPath;
    report.backupManifestPath = backupManifestPath;
  }

  if (options.outDir) {
    await mkdir(options.outDir, { recursive: true });
    const path = join(options.outDir, `pam-sqlite-migration-${Date.now()}.json`);
    report.reportPath = path;
    await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
    report.reportSha256 = await sha256File(path);
  }

  // Record migration run for idempotency tracking
  if (!options.dryRun && sqlite) {
    try {
      const migrationId = `mig-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      const stateHash = existsSync(json.statePath) ? await sha256File(json.statePath) : undefined;
      const eventsHash = existsSync(json.eventsPath) ? await sha256File(json.eventsPath) : undefined;
      await sqlite.recordMigrationRun({
        migrationId,
        sourceStateSha256: stateHash,
        sourceEventsSha256: eventsHash,
        status: report.ok ? "completed" : "failed",
        reportJson: report as any
      });
    } catch (error) {
      warnings.push(`Failed to record migration run: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return report;
}

/**
 * Create a backup of JSON store files before migration
 */
export async function createMigrationBackup(options: {
  root?: string;
  cwd?: string;
  backupDir: string;
}): Promise<SqliteMigrationBackupManifest> {
  const cwd = options.cwd ?? process.cwd();
  const json = new JsonMeshStoreBackend(options.root, cwd);
  await json.init();

  // Create backup directory
  await mkdir(options.backupDir, { recursive: true });

  // Copy state.json
  let stateHash = "";
  if (existsSync(json.statePath)) {
    const backupStatePath = join(options.backupDir, "state.json");
    await writeFile(backupStatePath, await readFile(json.statePath, "utf8"), { mode: 0o600 });
    stateHash = await sha256File(backupStatePath);
  }

  // Copy events.jsonl
  let eventsHash = "";
  if (existsSync(json.eventsPath)) {
    const backupEventsPath = join(options.backupDir, "events.jsonl");
    await writeFile(backupEventsPath, await readFile(json.eventsPath, "utf8"), { mode: 0o600 });
    eventsHash = await sha256File(backupEventsPath);
  }

  // Get current counts for manifest
  const state = await json.loadState();
  const sourceCounts = {
    agents: Object.keys(state.agents).length,
    runs: Object.keys(state.runs).length,
    tasks: Object.keys(state.tasks).length,
    invocations: Object.keys(state.invocations ?? {}).length,
    backgroundInvocations: Object.keys(state.backgroundInvocations ?? {}).length,
    attentionItems: Object.keys(state.attentionItems ?? {}).length
  };

  const manifest: SqliteMigrationBackupManifest = {
    createdAt: new Date().toISOString(),
    sourceHashes: { statePath: stateHash, eventsPath: eventsHash },
    sourceCounts
  };

  // Write backup manifest
  const manifestPath = join(options.backupDir, "backup-manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });

  return manifest;
}

/**
 * Check migration status without performing migration
 */
export async function checkMigrationStatus(options: {
  root?: string;
  cwd?: string;
  sqlitePath?: string;
}): Promise<SqliteMigrationStatus> {
  const cwd = options.cwd ?? process.cwd();
  const json = new JsonMeshStoreBackend(options.root, cwd);
  const sqlite = new SqliteMeshStoreBackend(options.root, cwd, options.sqlitePath);

  const status: SqliteMigrationStatus = {
    ok: true,
    artifactType: "pamSqliteMigrationStatus",
    generatedAt: new Date().toISOString(),
    json: { exists: false },
    sqlite: { exists: false }
  };

  // Check JSON
  try {
    if (existsSync(json.statePath)) {
      await json.init();
      const state = await json.loadState();
      status.json = {
        exists: true,
        statePath: json.statePath,
        eventsPath: json.eventsPath,
        counts: {
          agents: Object.keys(state.agents).length,
          runs: Object.keys(state.runs).length,
          tasks: Object.keys(state.tasks).length,
          invocations: Object.keys(state.invocations ?? {}).length,
          backgroundInvocations: Object.keys(state.backgroundInvocations ?? {}).length,
          attentionItems: Object.keys(state.attentionItems ?? {}).length,
          meshEvents: (await readFile(json.eventsPath, "utf8").catch(() => "")).split("\n").filter(l => l.trim()).length
        }
      };
    }
  } catch (error) {
    status.json.error = error instanceof Error ? error.message : String(error);
    status.ok = false;
  }

  // Check SQLite
  try {
    if (existsSync(sqlite.sqlitePath)) {
      await sqlite.init();
      const health = await sqlite.getHealth();
      const counts = await sqlite.getIndexedCounts();
      status.sqlite = {
        exists: true,
        sqlitePath: sqlite.sqlitePath,
        schemaVersion: health.schemaVersion,
        counts
      };
    }
  } catch (error) {
    status.sqlite.error = error instanceof Error ? error.message : String(error);
    status.ok = false;
  }

  // Check verification if both exist
  if (status.json.exists && status.json.counts && status.sqlite.exists && status.sqlite.counts) {
    const mismatches: Array<{ key: string; json: number; sqlite: number }> = [];
    for (const [key, jsonCount] of Object.entries(status.json.counts)) {
      const sqliteCount = status.sqlite.counts[key] ?? 0;
      if (jsonCount !== sqliteCount) {
        mismatches.push({ key, json: jsonCount, sqlite: sqliteCount });
      }
    }
    status.verification = {
      ok: mismatches.length === 0,
      mismatches
    };
    if (mismatches.length > 0) {
      status.ok = false;
    }
  }

  return status;
}

/**
 * Export SQLite data back to JSON format for rollback or inspection
 */
export async function exportSqliteToJson(options: {
  root?: string;
  cwd?: string;
  sqlitePath?: string;
  outDir: string;
}): Promise<{ statePath: string; eventsPath: string; manifest: Record<string, any> }> {
  const cwd = options.cwd ?? process.cwd();
  const sqlite = new SqliteMeshStoreBackend(options.root, cwd, options.sqlitePath);
  await sqlite.init();

  // Create output directory
  await mkdir(options.outDir, { recursive: true });

  // Export state from state_snapshots
  const state = await sqlite.loadState();
  const statePath = join(options.outDir, "state.json");
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });

  // Export events from mesh_events table
  const events = await sqlite.readMeshEvents({ limit: undefined }); // undefined limit = all
  const eventsPath = join(options.outDir, "events.jsonl");
  const eventsLines = events.map(e => JSON.stringify(e)).join("\n");
  if (eventsLines) {
    await writeFile(eventsPath, `${eventsLines}\n`, { mode: 0o600 });
  } else {
    await writeFile(eventsPath, "", { mode: 0o600 });
  }

  // Create manifest
  const manifest = {
    exportedAt: new Date().toISOString(),
    sourceBackend: "sqlite",
    sqlitePath: sqlite.sqlitePath,
    statePath,
    eventsPath,
    counts: {
      agents: Object.keys(state.agents).length,
      runs: Object.keys(state.runs).length,
      tasks: Object.keys(state.tasks).length,
      invocations: Object.keys(state.invocations ?? {}).length,
      backgroundInvocations: Object.keys(state.backgroundInvocations ?? {}).length,
      attentionItems: Object.keys(state.attentionItems ?? {}).length,
      meshEvents: events.length
    },
    stateHash: await sha256File(statePath),
    eventsHash: eventsLines ? await sha256File(eventsPath) : ""
  };

  const manifestPath = join(options.outDir, "export-manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });

  return {
    statePath,
    eventsPath,
    manifest
  };
}
