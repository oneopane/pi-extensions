import { appendFile, lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { WorkflowExecutionProvenance } from "./execution-resolution.js";
import type { AgentToolMode } from "./loop-types.js";
import { safeKey, sha256Json, stableStringify } from "./stable-json.js";

export type WorkflowAgentArtifactSource = "direct" | "loop";
export type WorkflowAgentArtifactStatus = "reserved" | "started" | "completed" | "failed" | "cached";
export type WorkflowAgentReuseMode = "off" | "auto" | "required";
export type WorkflowAgentCacheStatus = "disabled" | "miss" | "hit" | "stored" | "skipped" | "required-miss";

export interface WorkflowArtifactStoreCreateOptions {
  artifactRoot?: string;
  runId: string;
  workflowName: string;
  workflowDescription?: string;
  cwd: string;
  argsHash?: string;
  now?: () => string;
}

export interface WorkflowAgentArtifactHandle {
  id: number;
  sequence: number;
  key: string;
  safeKey: string;
  label: string;
  phase?: string;
  source: WorkflowAgentArtifactSource;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  dirRef: string;
  manifestRef: string;
  promptRef: string;
  eventsRef: string;
  toolEventsRef: string;
  cacheHash?: string;
  execution?: WorkflowExecutionProvenance;
}

export interface WorkflowAgentCacheMetadata {
  policy: WorkflowAgentReuseMode;
  status: WorkflowAgentCacheStatus;
  hash?: string;
  ref?: string;
  reason?: string;
}

export interface WorkflowAgentArtifactRecord {
  version: 1;
  id: number;
  sequence: number;
  key: string;
  safeKey: string;
  dirName: string;
  label: string;
  phase?: string;
  source: WorkflowAgentArtifactSource;
  status: WorkflowAgentArtifactStatus;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  model?: string;
  promptHash: string;
  cacheHash?: string;
  execution?: WorkflowExecutionProvenance;
  cache?: WorkflowAgentCacheMetadata;
  resultHash?: string;
  resultPreview?: string;
  promptRef: string;
  manifestRef: string;
  eventsRef: string;
  toolEventsRef: string;
  resultRef?: string;
  errorRef?: string;
  startedAt?: string;
  completedAt?: string;
  failedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowArtifactManifest {
  version: 1;
  workflowName: string;
  workflowDescription?: string;
  runId: string;
  cwd: string;
  artifactRoot: string;
  runDir: string;
  status: "running" | "completed" | "failed";
  argsHash?: string;
  workflowResultRef?: string;
  createdAt: string;
  updatedAt: string;
  eventsRef: string;
  agents: WorkflowAgentArtifactRecord[];
}

export interface WorkflowArtifactSummaryAgent {
  id: number;
  label: string;
  key: string;
  phase?: string;
  source: WorkflowAgentArtifactSource;
  status: WorkflowAgentArtifactStatus;
  mode?: AgentToolMode;
  cached?: boolean;
  cache?: WorkflowAgentCacheMetadata;
  promptRef: string;
  resultRef?: string;
  errorRef?: string;
  resultPreview?: string;
  execution?: WorkflowExecutionProvenance;
}

export interface WorkflowArtifactSummary {
  version: 1;
  workflowName: string;
  runId: string;
  manifestPath: string;
  runDir: string;
  workflowResultRef?: string;
  agentCount: number;
  completedAgentCount: number;
  failedAgentCount: number;
  cachedAgentCount: number;
  agents: WorkflowArtifactSummaryAgent[];
}

export interface WorkflowCacheRecord<TResult = unknown> {
  version: 1;
  cacheFormatVersion: 1;
  workflowName: string;
  agentKey: string;
  safeWorkflowName: string;
  safeAgentKey: string;
  cacheHash: string;
  createdAt: string;
  updatedAt: string;
  result: TResult;
  resultKind: "text" | "json";
  resultPreview: string;
}

export interface WorkflowCacheWriteOptions<TResult = unknown> {
  workflowName: string;
  agentKey: string;
  cacheHash: string;
  result: TResult;
}

export interface WorkflowCacheReadOptions {
  workflowName: string;
  agentKey: string;
  cacheHash: string;
}

export interface WorkflowArtifactSessionEvent {
  at?: number;
  type: string;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  argsPreview?: string;
  resultPreview?: string;
  isError?: boolean;
  [key: string]: unknown;
}

interface ReserveAgentOptions {
  sequence: number;
  key: string;
  label: string;
  phase?: string;
  source: WorkflowAgentArtifactSource;
  prompt: string;
  mode?: AgentToolMode;
  reuse?: WorkflowAgentReuseMode;
  model?: string;
  cacheHash?: string;
  execution?: WorkflowExecutionProvenance;
}

interface StartAgentOptions {
  cache?: WorkflowAgentCacheMetadata;
}

let atomicWriteCounter = 0;

export function defaultWorkflowArtifactRoot(): string {
  const configured = process.env.PI_WORKFLOW_ARTIFACT_ROOT?.trim();
  if (configured) return path.resolve(configured);
  return path.join(homedir(), ".pi", "workflows", "artifacts");
}

export class WorkflowArtifactStore {
  readonly artifactRoot: string;
  readonly runDir: string;
  readonly manifestPath: string;

  private readonly eventsPath: string;
  private readonly cacheRoot: string;
  private readonly now: () => string;
  private manifest: WorkflowArtifactManifest;
  private readonly agents = new Map<number, WorkflowAgentArtifactRecord>();
  private mutationQueue: Promise<void> = Promise.resolve();

  private constructor(
    options: Required<Omit<WorkflowArtifactStoreCreateOptions, "argsHash" | "workflowDescription">> &
      Pick<WorkflowArtifactStoreCreateOptions, "argsHash" | "workflowDescription">,
  ) {
    this.artifactRoot = options.artifactRoot;
    this.runDir = path.join(this.artifactRoot, "runs", options.runId);
    this.cacheRoot = path.join(this.artifactRoot, "cache");
    this.manifestPath = path.join(this.runDir, "manifest.json");
    this.eventsPath = path.join(this.runDir, "events.jsonl");
    this.now = options.now;
    const timestamp = this.now();
    this.manifest = omitUndefined({
      version: 1 as const,
      workflowName: options.workflowName,
      workflowDescription: options.workflowDescription,
      runId: options.runId,
      cwd: options.cwd,
      artifactRoot: this.artifactRoot,
      runDir: this.runDir,
      status: "running" as const,
      argsHash: options.argsHash,
      createdAt: timestamp,
      updatedAt: timestamp,
      eventsRef: "events.jsonl",
      agents: [],
    }) as WorkflowArtifactManifest;
  }

  static async create(options: WorkflowArtifactStoreCreateOptions): Promise<WorkflowArtifactStore> {
    validateSafePathComponent(options.runId, "workflow artifact run id");
    const store = new WorkflowArtifactStore({
      ...options,
      artifactRoot: path.resolve(options.artifactRoot ?? defaultWorkflowArtifactRoot()),
      now: options.now ?? (() => new Date().toISOString()),
    });
    await mkdir(store.runDir, { recursive: true });
    await writeFile(store.eventsPath, "", { encoding: "utf8", flag: "a" });
    await store.writeManifest();
    return store;
  }

  reserveAgent(options: ReserveAgentOptions): WorkflowAgentArtifactHandle {
    const safeAgentKey = safeKey(options.key);
    const dirName = `${String(options.sequence).padStart(3, "0")}-${safeAgentKey}`;
    const dirRef = path.posix.join("agents", dirName);
    const timestamp = this.now();
    const record: WorkflowAgentArtifactRecord = omitUndefined({
      version: 1 as const,
      id: options.sequence,
      sequence: options.sequence,
      key: options.key,
      safeKey: safeAgentKey,
      dirName,
      label: options.label,
      phase: options.phase,
      source: options.source,
      status: "reserved" as const,
      mode: options.mode,
      reuse: options.reuse,
      model: options.model,
      promptHash: sha256Json(options.prompt),
      cacheHash: options.cacheHash,
      execution: options.execution,
      promptRef: path.posix.join(dirRef, "prompt.md"),
      manifestRef: path.posix.join(dirRef, "manifest.json"),
      eventsRef: path.posix.join(dirRef, "events.jsonl"),
      toolEventsRef: path.posix.join(dirRef, "tool-events.jsonl"),
      createdAt: timestamp,
      updatedAt: timestamp,
    }) as WorkflowAgentArtifactRecord;
    this.manifest.agents.push(record);
    this.agents.set(record.id, record);
    return {
      id: record.id,
      sequence: record.sequence,
      key: record.key,
      safeKey: record.safeKey,
      label: record.label,
      phase: record.phase,
      source: record.source,
      mode: record.mode,
      reuse: record.reuse,
      dirRef,
      manifestRef: record.manifestRef,
      promptRef: record.promptRef,
      eventsRef: record.eventsRef,
      toolEventsRef: record.toolEventsRef,
      cacheHash: record.cacheHash,
      execution: record.execution,
    };
  }

  async startAgent(
    handle: WorkflowAgentArtifactHandle,
    prompt: string,
    options: StartAgentOptions = {},
  ): Promise<WorkflowAgentArtifactRecord> {
    return this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      const timestamp = this.now();
      record.status = "started";
      record.startedAt = record.startedAt ?? timestamp;
      record.updatedAt = timestamp;
      if (options.cache) record.cache = options.cache;
      const dir = this.pathForRef(handle.dirRef);
      await mkdir(dir, { recursive: true });
      await writeFile(this.pathForRef(record.promptRef), prompt, "utf8");
      await writeFile(this.pathForRef(record.eventsRef), "", { encoding: "utf8", flag: "a" });
      await writeFile(this.pathForRef(record.toolEventsRef), "", { encoding: "utf8", flag: "a" });
      await this.writeAgentManifest(record);
      await this.appendRunEvent({
        type: "agent.started",
        id: record.id,
        label: record.label,
        key: record.key,
        source: record.source,
      });
      await this.writeManifest();
      return structuredClone(record);
    });
  }

  async updateAgentExecution(
    handle: WorkflowAgentArtifactHandle,
    execution: WorkflowExecutionProvenance,
  ): Promise<WorkflowAgentArtifactRecord> {
    return this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      record.execution = execution;
      record.updatedAt = this.now();
      await this.writeAgentManifest(record);
      await this.writeManifest();
      return structuredClone(record);
    });
  }

  async updateAgentCache(
    handle: WorkflowAgentArtifactHandle,
    cache: WorkflowAgentCacheMetadata,
  ): Promise<WorkflowAgentArtifactRecord> {
    return this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      record.cache = cache;
      record.updatedAt = this.now();
      await this.writeAgentManifest(record);
      await this.writeManifest();
      return structuredClone(record);
    });
  }

  async appendAgentSessionEvent(
    handle: WorkflowAgentArtifactHandle,
    event: WorkflowArtifactSessionEvent,
  ): Promise<void> {
    await this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      const sanitized = sanitizeSessionEvent(event);
      await appendFile(this.pathForRef(record.eventsRef), `${stableStringify(sanitized)}\n`, "utf8");
      if (isToolSessionEvent(sanitized)) {
        await appendFile(this.pathForRef(record.toolEventsRef), `${stableStringify(sanitized)}\n`, "utf8");
      }
    });
  }

  async completeAgent(
    handle: WorkflowAgentArtifactHandle,
    result: unknown,
    options: { cached?: boolean; cache?: WorkflowAgentCacheMetadata } = {},
  ): Promise<WorkflowAgentArtifactRecord> {
    return this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      const timestamp = this.now();
      const resultRef = resultRefFor(record, result);
      await writeResultFile(this.pathForRef(resultRef), result);
      record.status = options.cached ? "cached" : "completed";
      record.completedAt = timestamp;
      record.updatedAt = timestamp;
      record.resultRef = resultRef;
      record.resultHash = sha256Json(result);
      record.resultPreview = previewValue(result);
      if (options.cache) record.cache = options.cache;
      await this.writeAgentManifest(record);
      await this.appendRunEvent({
        type: options.cached ? "agent.cached" : "agent.completed",
        id: record.id,
        label: record.label,
        key: record.key,
        source: record.source,
        resultRef,
      });
      await this.writeManifest();
      return structuredClone(record);
    });
  }

  async failAgent(
    handle: WorkflowAgentArtifactHandle,
    error: string,
    options: { cache?: WorkflowAgentCacheMetadata } = {},
  ): Promise<WorkflowAgentArtifactRecord> {
    return this.enqueue(async () => {
      const record = this.requireAgent(handle.id);
      const timestamp = this.now();
      const errorRef = path.posix.join("agents", record.dirName, "error.txt");
      await writeFile(this.pathForRef(errorRef), error, "utf8");
      record.status = "failed";
      record.failedAt = timestamp;
      record.updatedAt = timestamp;
      record.errorRef = errorRef;
      if (options.cache) record.cache = options.cache;
      await this.writeAgentManifest(record);
      await this.appendRunEvent({
        type: "agent.failed",
        id: record.id,
        label: record.label,
        key: record.key,
        source: record.source,
        errorRef,
      });
      await this.writeManifest();
      return structuredClone(record);
    });
  }

  async writeWorkflowResult(result: unknown): Promise<string> {
    return this.enqueue(async () => {
      const ref = "workflow-result.json";
      await writeJsonAtomic(this.pathForRef(ref), result);
      this.manifest.workflowResultRef = ref;
      this.manifest.status = "completed";
      this.manifest.updatedAt = this.now();
      await this.appendRunEvent({ type: "workflow.completed", resultRef: ref });
      await this.writeManifest();
      return ref;
    });
  }

  async markFailed(error: string): Promise<void> {
    await this.enqueue(async () => {
      this.manifest.status = "failed";
      this.manifest.updatedAt = this.now();
      await this.appendRunEvent({ type: "workflow.failed", error });
      await this.writeManifest();
    });
  }

  async readCache<TResult = unknown>(
    options: WorkflowCacheReadOptions,
  ): Promise<WorkflowCacheRecord<TResult> | undefined> {
    validateCacheHash(options.cacheHash);
    const filePath = this.cachePath(options.workflowName, options.agentKey, options.cacheHash);
    const record = await readJsonIfExists<WorkflowCacheRecord<TResult>>(filePath);
    if (!record) return undefined;
    if (record.version !== 1 || record.cacheFormatVersion !== 1) {
      throw new Error(`unsupported workflow cache record version for ${options.agentKey}`);
    }
    if (
      record.workflowName !== options.workflowName ||
      record.agentKey !== options.agentKey ||
      record.cacheHash !== options.cacheHash
    ) {
      throw new Error(`workflow cache record mismatch for ${options.agentKey}`);
    }
    return record;
  }

  async writeCache<TResult = unknown>(
    options: WorkflowCacheWriteOptions<TResult>,
  ): Promise<WorkflowCacheRecord<TResult>> {
    validateCacheHash(options.cacheHash);
    const timestamp = this.now();
    const safeWorkflowName = safeKey(options.workflowName);
    const safeAgentKey = safeKey(options.agentKey);
    const record: WorkflowCacheRecord<TResult> = {
      version: 1,
      cacheFormatVersion: 1,
      workflowName: options.workflowName,
      agentKey: options.agentKey,
      safeWorkflowName,
      safeAgentKey,
      cacheHash: options.cacheHash,
      createdAt: timestamp,
      updatedAt: timestamp,
      result: options.result,
      resultKind: typeof options.result === "string" ? "text" : "json",
      resultPreview: previewValue(options.result),
    };
    await writeJsonAtomic(this.cachePath(options.workflowName, options.agentKey, options.cacheHash), record);
    return record;
  }

  cacheRef(options: WorkflowCacheReadOptions): string {
    validateCacheHash(options.cacheHash);
    return path.posix.join(
      "cache",
      safeKey(options.workflowName),
      safeKey(options.agentKey),
      `${options.cacheHash}.json`,
    );
  }

  async list(): Promise<string[]> {
    await this.flush();
    return [...this.allowedRefs()].sort();
  }

  async summary(): Promise<WorkflowArtifactSummary> {
    await this.flush();
    const agents = this.manifest.agents.map((agent) => compactAgentSummary(agent));
    return {
      version: 1,
      workflowName: this.manifest.workflowName,
      runId: this.manifest.runId,
      manifestPath: this.manifestPath,
      runDir: this.runDir,
      workflowResultRef: this.manifest.workflowResultRef,
      agentCount: agents.length,
      completedAgentCount: agents.filter((agent) => agent.status === "completed" || agent.status === "cached").length,
      failedAgentCount: agents.filter((agent) => agent.status === "failed").length,
      cachedAgentCount: agents.filter((agent) => agent.status === "cached" || agent.cache?.status === "hit").length,
      agents,
    };
  }

  async read(ref: string): Promise<string> {
    await this.flush();
    this.assertAllowedRef(ref);
    const filePath = await this.resolveReadRef(ref);
    return readFile(filePath, "utf8");
  }

  async flush(): Promise<void> {
    await this.mutationQueue;
  }

  private cachePath(workflowName: string, agentKey: string, cacheHash: string): string {
    validateCacheHash(cacheHash);
    return path.join(this.cacheRoot, safeKey(workflowName), safeKey(agentKey), `${cacheHash}.json`);
  }

  private requireAgent(id: number): WorkflowAgentArtifactRecord {
    const record = this.agents.get(id);
    if (!record) throw new Error(`unknown workflow artifact agent id: ${id}`);
    return record;
  }

  private async writeAgentManifest(record: WorkflowAgentArtifactRecord): Promise<void> {
    await writeJsonAtomic(this.pathForRef(record.manifestRef), record);
  }

  private async writeManifest(): Promise<void> {
    this.manifest.updatedAt = this.now();
    await writeJsonAtomic(this.manifestPath, this.manifest);
  }

  private async appendRunEvent(event: Record<string, unknown>): Promise<void> {
    await appendFile(this.eventsPath, `${stableStringify(omitUndefined({ at: this.now(), ...event }))}\n`, "utf8");
  }

  private pathForRef(ref: string): string {
    return path.join(this.runDir, ...ref.split("/"));
  }

  private allowedRefs(): Set<string> {
    const refs = new Set<string>(["manifest.json", this.manifest.eventsRef]);
    if (this.manifest.workflowResultRef) refs.add(this.manifest.workflowResultRef);
    for (const agent of this.manifest.agents) {
      refs.add(agent.manifestRef);
      refs.add(agent.promptRef);
      refs.add(agent.eventsRef);
      refs.add(agent.toolEventsRef);
      if (agent.resultRef) refs.add(agent.resultRef);
      if (agent.errorRef) refs.add(agent.errorRef);
    }
    return refs;
  }

  private assertAllowedRef(ref: string): void {
    validateScopedRef(ref);
    if (!this.allowedRefs().has(ref)) throw new Error(`unknown workflow artifact ref: ${ref}`);
  }

  private async resolveReadRef(ref: string): Promise<string> {
    validateScopedRef(ref);
    const candidate = this.pathForRef(ref);
    const [rootReal, stat] = await Promise.all([realpath(this.runDir), lstat(candidate)]);
    if (!stat.isFile()) throw new Error(`workflow artifact ref is not a file: ${ref}`);
    const real = await realpath(candidate);
    const relative = path.relative(rootReal, real);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`workflow artifact ref escapes run directory: ${ref}`);
    }
    return real;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.mutationQueue.then(operation, operation);
    this.mutationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

export function validateScopedRef(ref: string): void {
  if (typeof ref !== "string" || !ref.trim()) throw new Error("workflow artifact ref must be a non-empty string");
  if (path.isAbsolute(ref) || path.win32.isAbsolute(ref))
    throw new Error(`absolute workflow artifact refs are not allowed: ${ref}`);
  if (ref.includes("\\")) throw new Error(`backslashes are not allowed in workflow artifact refs: ${ref}`);
  if (ref.includes(":")) throw new Error(`colon characters are not allowed in workflow artifact refs: ${ref}`);
  if (ref.includes("\0")) throw new Error("NUL bytes are not allowed in workflow artifact refs");
  const parts = ref.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new Error(`workflow artifact refs must be normalized relative paths: ${ref}`);
  }
  if (path.posix.normalize(ref) !== ref) {
    throw new Error(`workflow artifact refs must be normalized relative paths: ${ref}`);
  }
}

function validateSafePathComponent(value: string, name: string): void {
  if (!value || value.includes("/") || value.includes("\\") || value.includes(":") || value === "." || value === "..") {
    throw new Error(`${name} must be a safe path component`);
  }
}

function validateCacheHash(value: string): void {
  if (!/^[a-f0-9]{64}$/.test(value)) {
    throw new Error("workflow cache hash must be a lowercase SHA-256 hex string");
  }
}

function resultRefFor(record: WorkflowAgentArtifactRecord, result: unknown): string {
  return path.posix.join("agents", record.dirName, typeof result === "string" ? "result.md" : "result.json");
}

async function writeResultFile(filePath: string, result: unknown): Promise<void> {
  if (typeof result === "string") {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, result, "utf8");
    return;
  }
  await writeJsonAtomic(filePath, result);
}

function sanitizeSessionEvent(event: WorkflowArtifactSessionEvent): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if (value === undefined) continue;
    if (event.type === "thinking_delta" && key === "text") continue;
    sanitized[key] = value;
  }
  if (event.type === "thinking_delta" && event.text) sanitized.textOmitted = true;
  return sanitized;
}

function isToolSessionEvent(event: Record<string, unknown>): boolean {
  return event.type === "tool_start" || event.type === "tool_update" || event.type === "tool_end";
}

function compactAgentSummary(agent: WorkflowAgentArtifactRecord): WorkflowArtifactSummaryAgent {
  return omitUndefined({
    id: agent.id,
    label: agent.label,
    key: agent.key,
    phase: agent.phase,
    source: agent.source,
    status: agent.status,
    mode: agent.mode,
    cached: agent.status === "cached" || agent.cache?.status === "hit",
    cache: agent.cache,
    promptRef: agent.promptRef,
    resultRef: agent.resultRef,
    errorRef: agent.errorRef,
    resultPreview: agent.resultPreview,
    execution: agent.execution,
  }) as WorkflowArtifactSummaryAgent;
}

function previewValue(value: unknown, max = 500): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function readJsonIfExists<T>(filePath: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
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
  await writeFile(tempPath, `${stableStringify(omitUndefined(value))}\n`, "utf8");
  await rename(tempPath, filePath);
}

function omitUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : omitUndefined(item)));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = omitUndefined(item);
  }
  return out;
}

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as NodeJS.ErrnoException).code === "ENOENT";
}
