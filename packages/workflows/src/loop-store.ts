import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  AgentLoopAction,
  LoopActionRecord,
  LoopActionResultRecord,
  LoopEvent,
  LoopEventRecord,
  LoopManifest,
  LoopStateSnapshot,
  LoopStatus,
  LoopStorePaths,
} from "./loop-types.js";
import { validateLoopState, validateLoopStateSchema } from "./schema.js";
import { safeKey, sha256Json, stableStringify } from "./stable-json.js";

export interface LoopStoreLoadOptions<TState = unknown> {
  loopKey: string;
  workflowName: string;
  stateVersion: string;
  stateSchema: unknown;
  scriptHash: string;
  cwd: string;
  initialState: TState;
  storeRoot?: string;
  now?: () => string;
}

let atomicWriteCounter = 0;

export class LoopStore<TState = unknown> {
  readonly paths: LoopStorePaths;
  readonly stateSchema: unknown;

  private eventSequence: number;
  private readonly now: () => string;

  private constructor(
    paths: LoopStorePaths,
    stateSchema: unknown,
    private currentManifest: LoopManifest,
    private currentSnapshot: LoopStateSnapshot<TState>,
    eventSequence: number,
    now: () => string,
  ) {
    this.paths = paths;
    this.stateSchema = stateSchema;
    this.eventSequence = eventSequence;
    this.now = now;
  }

  static async loadOrCreate<TState = unknown>(options: LoopStoreLoadOptions<TState>): Promise<LoopStore<TState>> {
    validateLoopStateSchema(options.stateSchema);

    const safeLoopKey = safeKey(options.loopKey);
    const root = options.storeRoot ?? path.join(options.cwd, ".pdw", "loops");
    const paths = loopStorePaths(root, safeLoopKey);
    const stateSchemaHash = sha256Json(options.stateSchema);
    const now = options.now ?? (() => new Date().toISOString());

    await mkdir(paths.actionsDir, { recursive: true });
    await mkdir(paths.resultsDir, { recursive: true });

    const manifest = await readJsonIfExists<LoopManifest>(paths.manifest);
    if (manifest) {
      assertResumeCompatible(manifest, {
        loopKey: options.loopKey,
        safeLoopKey,
        stateVersion: options.stateVersion,
        stateSchemaHash,
      });

      const snapshot = await readJson<LoopStateSnapshot<TState>>(paths.state);
      if (snapshot.revision !== manifest.revision) {
        throw new Error(
          `loop state revision mismatch: manifest is ${manifest.revision}, state is ${snapshot.revision}`,
        );
      }
      validateLoopState(options.stateSchema, snapshot.state, "persisted loop state");

      const eventSequence = await readEventSequence(paths.events);
      return new LoopStore(paths, options.stateSchema, manifest, snapshot, eventSequence, now);
    }

    validateLoopState(options.stateSchema, options.initialState, "initial loop state");
    const timestamp = now();
    const createdManifest: LoopManifest = {
      version: 1,
      loopKey: options.loopKey,
      safeLoopKey,
      workflowName: options.workflowName,
      stateVersion: options.stateVersion,
      stateSchemaHash,
      scriptHash: options.scriptHash,
      cwd: options.cwd,
      status: "running",
      createdAt: timestamp,
      updatedAt: timestamp,
      revision: 0,
    };
    const snapshot: LoopStateSnapshot<TState> = {
      version: 1,
      revision: 0,
      updatedAt: timestamp,
      state: options.initialState,
    };

    await writeJsonAtomic(paths.manifest, createdManifest);
    await writeJsonAtomic(paths.state, snapshot);
    await writeFile(paths.events, "", { encoding: "utf8", flag: "a" });

    return new LoopStore(paths, options.stateSchema, createdManifest, snapshot, 0, now);
  }

  get manifest(): LoopManifest {
    return this.currentManifest;
  }

  get stateSnapshot(): LoopStateSnapshot<TState> {
    return this.currentSnapshot;
  }

  get state(): TState {
    return this.currentSnapshot.state;
  }

  async appendEvent(event: LoopEvent): Promise<LoopEventRecord> {
    return this.appendEventRecord(event, this.currentManifest.revision, this.now());
  }

  async readEvents(): Promise<LoopEventRecord[]> {
    return readEventRecords(this.paths.events);
  }

  async commitState(nextState: TState, event?: LoopEvent): Promise<LoopStateSnapshot<TState>> {
    validateLoopState(this.stateSchema, nextState, "loop state");

    const timestamp = this.now();
    const revision = this.currentManifest.revision + 1;
    const nextSnapshot: LoopStateSnapshot<TState> = {
      version: 1,
      revision,
      updatedAt: timestamp,
      state: nextState,
    };
    const nextManifest: LoopManifest = {
      ...this.currentManifest,
      revision,
      updatedAt: timestamp,
    };

    if (event) await this.appendEventRecord(event, revision, timestamp);
    await writeJsonAtomic(this.paths.state, nextSnapshot);
    await writeJsonAtomic(this.paths.manifest, nextManifest);

    this.currentSnapshot = nextSnapshot;
    this.currentManifest = nextManifest;
    return nextSnapshot;
  }

  async updateStatus(status: LoopStatus): Promise<LoopManifest> {
    const nextManifest: LoopManifest = {
      ...this.currentManifest,
      status,
      updatedAt: this.now(),
    };
    await writeJsonAtomic(this.paths.manifest, nextManifest);
    this.currentManifest = nextManifest;
    return nextManifest;
  }

  async getActionRecord(actionKey: string): Promise<LoopActionRecord | undefined> {
    const safeActionKey = safeKey(actionKey);
    const record = await readJsonIfExists<LoopActionRecord>(this.actionPath(safeActionKey));
    if (!record) return undefined;
    if (record.key !== actionKey) {
      throw new Error(`action key collision for ${actionKey}: found record for ${record.key}`);
    }
    return record;
  }

  async getCompatibleActionRecord(action: AgentLoopAction): Promise<LoopActionRecord | undefined> {
    const record = await this.getActionRecord(action.key);
    if (!record) return undefined;
    assertActionHashCompatible(record, hashLoopAction(action));
    return record;
  }

  async writeActionStarted(
    action: AgentLoopAction,
    options: { replaceIncompleteNonWrite?: boolean } = {},
  ): Promise<LoopActionRecord> {
    const actionHash = hashLoopAction(action);
    const existing = await this.getActionRecord(action.key);
    if (existing) {
      if (options.replaceIncompleteNonWrite && existing.status === "started" && existing.mode !== "write") {
        const replacement: LoopActionRecord = {
          ...existing,
          kind: action.kind,
          actionHash,
          action,
          updatedAt: this.now(),
        };
        if (action.mode === undefined) delete replacement.mode;
        else replacement.mode = action.mode;
        await writeJsonAtomic(this.actionPath(existing.safeActionKey), replacement);
        return replacement;
      }
      assertActionHashCompatible(existing, actionHash);
      return existing;
    }

    const timestamp = this.now();
    const safeActionKey = safeKey(action.key);
    const record: LoopActionRecord = {
      version: 1,
      key: action.key,
      safeActionKey,
      kind: action.kind,
      ...(action.mode === undefined ? {} : { mode: action.mode }),
      status: "started",
      actionHash,
      action,
      startedAt: timestamp,
      updatedAt: timestamp,
    };

    await writeJsonAtomic(this.actionPath(safeActionKey), record);
    return record;
  }

  async writeActionResult<TResult = unknown>(
    action: AgentLoopAction,
    result: TResult,
  ): Promise<{ actionRecord: LoopActionRecord; resultRecord: LoopActionResultRecord<TResult> }> {
    const actionHash = hashLoopAction(action);
    const existing = await this.getActionRecord(action.key);
    if (existing) assertActionHashCompatible(existing, actionHash);

    const timestamp = this.now();
    const safeActionKey = safeKey(action.key);
    const resultRecord: LoopActionResultRecord<TResult> = {
      version: 1,
      key: action.key,
      safeActionKey,
      actionHash,
      completedAt: timestamp,
      result,
    };
    const actionRecord: LoopActionRecord = {
      ...(existing ?? {
        version: 1,
        key: action.key,
        safeActionKey,
        kind: action.kind,
        ...(action.mode === undefined ? {} : { mode: action.mode }),
        status: "started" as const,
        actionHash,
        action,
        startedAt: timestamp,
        updatedAt: timestamp,
      }),
      status: "completed",
      updatedAt: timestamp,
      completedAt: timestamp,
      resultRef: path.posix.join("results", `${safeActionKey}.json`),
    };

    await writeJsonAtomic(this.resultPath(safeActionKey), resultRecord);
    await writeJsonAtomic(this.actionPath(safeActionKey), actionRecord);
    return { actionRecord, resultRecord };
  }

  async writeActionFailed(action: AgentLoopAction, error: string): Promise<LoopActionRecord> {
    const actionHash = hashLoopAction(action);
    const existing = await this.getActionRecord(action.key);
    if (existing) assertActionHashCompatible(existing, actionHash);

    const timestamp = this.now();
    const safeActionKey = safeKey(action.key);
    const record: LoopActionRecord = {
      ...(existing ?? {
        version: 1,
        key: action.key,
        safeActionKey,
        kind: action.kind,
        ...(action.mode === undefined ? {} : { mode: action.mode }),
        status: "started" as const,
        actionHash,
        action,
        startedAt: timestamp,
        updatedAt: timestamp,
      }),
      status: "failed",
      updatedAt: timestamp,
      failedAt: timestamp,
      error,
    };

    await writeJsonAtomic(this.actionPath(safeActionKey), record);
    return record;
  }

  async readActionResult<TResult = unknown>(actionKey: string): Promise<LoopActionResultRecord<TResult> | undefined> {
    const actionRecord = await this.getActionRecord(actionKey);
    if (!actionRecord?.resultRef) return undefined;
    return readJsonIfExists<LoopActionResultRecord<TResult>>(this.resultPath(actionRecord.safeActionKey));
  }

  async listActionRecords(): Promise<LoopActionRecord[]> {
    let entries: string[];
    try {
      entries = await readdir(this.paths.actionsDir);
    } catch (error) {
      if (isNotFound(error)) return [];
      throw error;
    }

    const records = await Promise.all(
      entries
        .filter((entry) => entry.endsWith(".json"))
        .sort()
        .map((entry) => readJson<LoopActionRecord>(path.join(this.paths.actionsDir, entry))),
    );
    return records;
  }

  async listIncompleteWriteActions(): Promise<LoopActionRecord[]> {
    const records = await this.listActionRecords();
    return records.filter(isIncompleteWriteAction);
  }

  private async appendEventRecord(event: LoopEvent, revision: number, createdAt: string): Promise<LoopEventRecord> {
    const record: LoopEventRecord = {
      sequence: ++this.eventSequence,
      revision,
      createdAt,
      event,
    };
    await appendFile(this.paths.events, `${stableStringify(record)}\n`, "utf8");
    return record;
  }

  private actionPath(safeActionKey: string): string {
    return path.join(this.paths.actionsDir, `${safeActionKey}.json`);
  }

  private resultPath(safeActionKey: string): string {
    return path.join(this.paths.resultsDir, `${safeActionKey}.json`);
  }
}

export function hashLoopAction(action: AgentLoopAction): string {
  if (!action.execution) return sha256Json(action);
  const { failure: _failure, ...executionIdentity } = action.execution;
  return sha256Json({
    ...action,
    execution: { ...executionIdentity, effective: null },
  });
}

export function isIncompleteWriteAction(record: LoopActionRecord): boolean {
  return record.mode === "write" && record.status === "started";
}

function loopStorePaths(root: string, safeLoopKey: string): LoopStorePaths {
  const loopDir = path.join(root, safeLoopKey);
  return {
    root,
    loopDir,
    manifest: path.join(loopDir, "manifest.json"),
    events: path.join(loopDir, "events.jsonl"),
    state: path.join(loopDir, "state.json"),
    actionsDir: path.join(loopDir, "actions"),
    resultsDir: path.join(loopDir, "results"),
  };
}

function assertResumeCompatible(
  manifest: LoopManifest,
  expected: { loopKey: string; safeLoopKey: string; stateVersion: string; stateSchemaHash: string },
): void {
  if (manifest.version !== 1) throw new Error(`unsupported loop store version: ${manifest.version}`);
  if (manifest.loopKey !== expected.loopKey || manifest.safeLoopKey !== expected.safeLoopKey) {
    throw new Error(`loop manifest key mismatch for ${expected.loopKey}`);
  }
  if (manifest.stateVersion !== expected.stateVersion) {
    throw new Error(
      `loop state version mismatch for ${manifest.loopKey}: stored ${manifest.stateVersion}, requested ${expected.stateVersion}`,
    );
  }
  if (manifest.stateSchemaHash !== expected.stateSchemaHash) {
    throw new Error(`loop state schema hash mismatch for ${manifest.loopKey}`);
  }
}

function assertActionHashCompatible(record: LoopActionRecord, expectedHash: string): void {
  if (record.actionHash !== expectedHash) {
    throw new Error(`action hash conflict for ${record.key}: stored ${record.actionHash}, requested ${expectedHash}`);
  }
}

async function readEventSequence(filePath: string): Promise<number> {
  const records = await readEventRecords(filePath);
  return records.reduce((max, record) => Math.max(max, record.sequence), 0);
}

async function readEventRecords(filePath: string): Promise<LoopEventRecord[]> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as LoopEventRecord);
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function readJsonIfExists<T>(filePath: string): Promise<T | undefined> {
  try {
    return await readJson<T>(filePath);
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${atomicWriteCounter++}.tmp`,
  );
  await writeFile(tempPath, `${stableStringify(value)}\n`, "utf8");
  await rename(tempPath, filePath);
}

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as NodeJS.ErrnoException).code === "ENOENT";
}
