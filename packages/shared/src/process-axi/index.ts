import { spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { request as httpRequest } from "node:http";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { formatAxiRows, formatNextSteps, quoteCell, resolveScopedRoot, truncateText } from "../axi/index.js";

export type ProcessQueryKind = "managed" | "ports" | "health";
export type ProcessJobAction = "start" | "stop" | "restart" | "cleanup";
export type ProcessWaitTarget = "job" | "tcp" | "http" | "log";
export type HttpMethod = "GET" | "HEAD";
export type PackageManager = "bun" | "npm" | "pnpm" | "yarn";
export type ManagedJobState = "running" | "stopped" | "stale";

export interface ProcessAxiOptions {
  root?: string;
  stateDir?: string;
  now?: () => number;
}

export interface ManagedProcessCommand {
  kind: "argv" | "script";
  argv: string[];
  script?: string;
  packageManager?: PackageManager;
}

export interface ManagedProcessJob {
  version: 1;
  id: string;
  name?: string;
  pid?: number;
  cwd: string;
  cwdRel: string;
  command: ManagedProcessCommand;
  logPath: string;
  createdAt: number;
  startedAt?: number;
  stoppedAt?: number;
  port?: number;
  healthUrl?: string;
  healthMethod?: HttpMethod;
  logPattern?: string;
}

export interface ManagedProcessJobSummary extends ManagedProcessJob {
  state: ManagedJobState;
  alive: boolean;
  displayLogPath: string;
}

export interface ProcessQueryParams {
  kind?: ProcessQueryKind;
  limit?: number;
  full?: boolean;
}

export interface ProcessJobParams {
  action: ProcessJobAction;
  jobId?: string;
  name?: string;
  argv?: string[];
  script?: string;
  packageManager?: PackageManager;
  cwd?: string;
  port?: number;
  healthUrl?: string;
  healthMethod?: HttpMethod;
  logPattern?: string;
  signal?: NodeJS.Signals;
  removeLogs?: boolean;
  dryRun?: boolean;
  confirm?: boolean;
}

export interface ProcessLogsParams {
  jobId?: string;
  name?: string;
  lines?: number;
  maxChars?: number;
  full?: boolean;
}

export interface ProcessCheckParams {
  kind: "tcp" | "http";
  host?: string;
  port?: number;
  url?: string;
  method?: HttpMethod;
  timeoutMs?: number;
}

export interface ProcessWaitParams {
  target: ProcessWaitTarget;
  jobId?: string;
  name?: string;
  state?: "running" | "stopped";
  host?: string;
  port?: number;
  url?: string;
  method?: HttpMethod;
  pattern?: string;
  regex?: boolean;
  timeoutMs?: number;
  intervalMs?: number;
}

export interface RegistryData {
  version: 1;
  jobs: ManagedProcessJob[];
}

export interface ProcessPortInfo {
  protocol: "tcp";
  host: string;
  port: number;
  pid?: number;
  process?: string;
  raw: string;
}

export interface ProcessCheckResult {
  kind: "tcp" | "http" | "log" | "job";
  ok: boolean;
  target: string;
  status?: number;
  state?: ManagedJobState;
  latencyMs: number;
  message: string;
}

export type ProcessQueryResult =
  | { kind: "managed"; total: number; items: ManagedProcessJobSummary[]; truncated: boolean; stateDir: string }
  | { kind: "ports"; total: number; items: ProcessPortInfo[]; truncated: boolean; engine: string }
  | { kind: "health"; total: number; items: Array<ProcessCheckResult & { jobId: string }>; truncated: boolean; stateDir: string };

export interface ProcessJobResult {
  action: ProcessJobAction;
  jobId?: string;
  changed: boolean;
  dryRun: boolean;
  command?: ManagedProcessCommand;
  job?: ManagedProcessJobSummary;
  removedJobs?: string[];
  message: string;
}

export interface ProcessLogTailResult {
  jobId: string;
  path: string;
  displayPath: string;
  lines: number;
  bytesRead: number;
  size: number;
  truncated: boolean;
  text: string;
}

export interface ProcessWaitResult {
  target: ProcessWaitTarget;
  ready: boolean;
  timedOut: boolean;
  attempts: number;
  elapsedMs: number;
  lastCheck: ProcessCheckResult;
}

const DEFAULT_QUERY_LIMIT = 25;
const DEFAULT_LOG_LINES = 120;
const DEFAULT_LOG_MAX_CHARS = 20_000;
const DEFAULT_CHECK_TIMEOUT_MS = 2_000;
const DEFAULT_WAIT_TIMEOUT_MS = 30_000;
const MAX_WAIT_TIMEOUT_MS = 120_000;
const DEFAULT_WAIT_INTERVAL_MS = 250;
const MAX_LOG_LINES = 1_000;
const MAX_LOG_BYTES = 1_000_000;
const SHELL_BASENAMES = new Set(["sh", "bash", "zsh", "fish", "csh", "tcsh", "pwsh", "powershell", "cmd", "cmd.exe"]);

export function defaultProcessAxiStateDir(): string {
  return process.env.PI_PROCESS_AXI_HOME || join(homedir(), ".pi", "process-axi");
}

export function processRegistryPath(stateDir = defaultProcessAxiStateDir()): string {
  return join(stateDir, "registry.json");
}

export function displayPath(path: string): string {
  const home = homedir();
  return path === home ? "~" : path.startsWith(home + "/") ? `~/${path.slice(home.length + 1)}` : path;
}

export function readProcessRegistry(stateDir = defaultProcessAxiStateDir()): RegistryData {
  const path = processRegistryPath(stateDir);
  if (!existsSync(path)) return { version: 1, jobs: [] };
  const parsed = JSON.parse(readFileSync(path, "utf-8")) as Partial<RegistryData>;
  return { version: 1, jobs: Array.isArray(parsed.jobs) ? parsed.jobs.filter(isManagedProcessJob) : [] };
}

export function writeProcessRegistry(registry: RegistryData, stateDir = defaultProcessAxiStateDir()): void {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(processRegistryPath(stateDir), `${JSON.stringify({ version: 1, jobs: registry.jobs }, null, 2)}\n`, "utf-8");
}

export function summarizeManagedJob(job: ManagedProcessJob): ManagedProcessJobSummary {
  const alive = typeof job.pid === "number" && isPidAlive(job.pid);
  const state: ManagedJobState = alive ? "running" : job.stoppedAt ? "stopped" : "stale";
  return { ...job, alive, state, displayLogPath: displayPath(job.logPath) };
}

export async function runProcessQuery(params: ProcessQueryParams = {}, options: ProcessAxiOptions = {}): Promise<ProcessQueryResult> {
  const kind = params.kind ?? "managed";
  const limit = boundedLimit(params.limit, DEFAULT_QUERY_LIMIT, 100);
  if (kind === "ports") {
    const ports = listListeningPorts(limit + 1);
    return { kind, total: ports.length, items: ports.slice(0, limit), truncated: ports.length > limit, engine: ports.length ? "lsof" : "lsof_or_empty" };
  }
  const stateDir = options.stateDir ?? defaultProcessAxiStateDir();
  const jobs = readProcessRegistry(stateDir).jobs.map(summarizeManagedJob);
  if (kind === "managed") return { kind, total: jobs.length, items: jobs.slice(0, limit), truncated: jobs.length > limit, stateDir };
  const checks: Array<ProcessCheckResult & { jobId: string }> = [];
  for (const job of jobs.slice(0, limit)) checks.push({ ...(await checkManagedJobHealth(job, stateDir)), jobId: job.id });
  return { kind, total: jobs.length, items: checks, truncated: jobs.length > limit, stateDir };
}

export async function runProcessJob(params: ProcessJobParams, options: ProcessAxiOptions = {}): Promise<ProcessJobResult> {
  if (!params.dryRun && !params.confirm) throw new Error("process_job requires confirm:true unless dryRun:true.");
  const stateDir = options.stateDir ?? defaultProcessAxiStateDir();
  const root = resolve(options.root ?? process.cwd());
  const now = options.now?.() ?? Date.now();
  if (params.action === "start") return startManagedJob(params, { stateDir, root, now });
  if (params.action === "stop") return stopManagedJob(params, { stateDir });
  if (params.action === "restart") return restartManagedJob(params, { stateDir, root, now });
  return cleanupManagedJobs(params, { stateDir });
}

export function readManagedLogTail(params: ProcessLogsParams, options: ProcessAxiOptions = {}): ProcessLogTailResult {
  const stateDir = options.stateDir ?? defaultProcessAxiStateDir();
  const job = findManagedJob(readProcessRegistry(stateDir).jobs, params);
  if (!job) throw new Error(`Managed job not found: ${params.jobId ?? params.name ?? "(missing jobId)"}`);
  assertManagedLogPath(stateDir, job.logPath);
  const lines = boundedLimit(params.lines, DEFAULT_LOG_LINES, MAX_LOG_LINES);
  const maxChars = boundedLimit(params.maxChars, DEFAULT_LOG_MAX_CHARS, MAX_LOG_BYTES);
  const tail = tailFile(job.logPath, lines, maxChars, params.full);
  return { jobId: job.id, path: job.logPath, displayPath: displayPath(job.logPath), ...tail };
}

export async function runProcessCheck(params: ProcessCheckParams): Promise<ProcessCheckResult> {
  if (params.kind === "tcp") {
    if (!params.port) throw new Error("process_check kind=tcp requires port.");
    const host = assertLoopbackHost(params.host ?? "127.0.0.1");
    return checkTcp(host, params.port, params.timeoutMs);
  }
  if (!params.url) throw new Error("process_check kind=http requires url.");
  return checkLocalHttp(params.url, params.method ?? "GET", params.timeoutMs);
}

export async function waitForProcessTarget(params: ProcessWaitParams, options: ProcessAxiOptions = {}): Promise<ProcessWaitResult> {
  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS, 1), MAX_WAIT_TIMEOUT_MS);
  const intervalMs = Math.min(Math.max(params.intervalMs ?? DEFAULT_WAIT_INTERVAL_MS, 25), 5_000);
  const start = Date.now();
  let attempts = 0;
  let lastCheck: ProcessCheckResult = { kind: params.target === "log" ? "log" : params.target, ok: false, target: waitTargetLabel(params), latencyMs: 0, message: "not checked" };
  while (Date.now() - start <= timeoutMs) {
    attempts++;
    lastCheck = await checkWaitTarget(params, options);
    if (lastCheck.ok) return { target: params.target, ready: true, timedOut: false, attempts, elapsedMs: Date.now() - start, lastCheck };
    await sleep(intervalMs);
  }
  return { target: params.target, ready: false, timedOut: true, attempts, elapsedMs: Date.now() - start, lastCheck };
}

export function formatProcessQueryResult(result: ProcessQueryResult): string {
  if (result.kind === "managed") {
    const rows = result.items.map((job) => [job.id, job.state, job.pid ?? "-", job.cwdRel || ".", quoteCell(commandDisplay(job.command)), job.displayLogPath].join(","));
    const first = result.items[0]?.id;
    return [
      "process_query:",
      "  kind: managed",
      `  total: ${result.total}`,
      `  truncated: ${result.truncated}`,
      `  state_dir: ${displayPath(result.stateDir)}`,
      formatAxiRows("jobs", ["id", "state", "pid", "cwd", "command", "log"], rows),
    ].join("\n") + formatNextSteps(first ? [`process_logs({jobId:"${escapeDouble(first)}"})`, `process_query({kind:"health"})`] : []);
  }
  if (result.kind === "ports") {
    const rows = result.items.map((port) => [port.host, port.port, port.pid ?? "-", port.process ?? "-"].join(","));
    return ["process_query:", "  kind: ports", `  total: ${result.total}`, `  engine: ${result.engine}`, `  truncated: ${result.truncated}`, formatAxiRows("ports", ["host", "port", "pid", "process"], rows)].join("\n") + formatNextSteps(["process_check({kind:\"tcp\",port:<port>})"]);
  }
  const rows = result.items.map((check) => [check.jobId, check.kind, check.ok, check.status ?? check.state ?? "-", check.latencyMs, quoteCell(check.message)].join(","));
  return ["process_query:", "  kind: health", `  total: ${result.total}`, `  truncated: ${result.truncated}`, `  state_dir: ${displayPath(result.stateDir)}`, formatAxiRows("checks", ["job", "kind", "ok", "status", "latency_ms", "message"], rows)].join("\n");
}

export function formatProcessJobResult(result: ProcessJobResult): string {
  const lines = ["process_job:", `  action: ${result.action}`, `  changed: ${result.changed}`, `  dry_run: ${result.dryRun}`];
  if (result.jobId) lines.push(`  job_id: ${result.jobId}`);
  if (result.job) {
    lines.push(`  state: ${result.job.state}`);
    lines.push(`  pid: ${result.job.pid ?? "-"}`);
    lines.push(`  log: ${result.job.displayLogPath}`);
    lines.push(`  command: ${commandDisplay(result.job.command)}`);
  } else if (result.command) lines.push(`  command: ${commandDisplay(result.command)}`);
  if (result.removedJobs) lines.push(formatAxiRows("removed", ["job"], result.removedJobs));
  lines.push(`  message: ${result.message}`);
  return lines.join("\n") + formatNextSteps(result.jobId ? [`process_query({kind:"managed"})`, `process_logs({jobId:"${escapeDouble(result.jobId)}"})`] : [`process_query({kind:"managed"})`]);
}

export function formatProcessLogsResult(result: ProcessLogTailResult): string {
  const truncated = result.truncated ? "true" : "false";
  const body = result.text ? result.text.split(/\r?\n/).map((line) => `  ${line}`).join("\n") : "  0 results";
  return ["process_logs:", `  job_id: ${result.jobId}`, `  path: ${result.displayPath}`, `  lines: ${result.lines}`, `  bytes_read: ${result.bytesRead}`, `  size: ${result.size}`, `  truncated: ${truncated}`, "log: |-", body].join("\n");
}

export function formatProcessCheckResult(result: ProcessCheckResult): string {
  return ["process_check:", `  kind: ${result.kind}`, `  target: ${result.target}`, `  ok: ${result.ok}`, ...(result.status !== undefined ? [`  status: ${result.status}`] : []), ...(result.state ? [`  state: ${result.state}`] : []), `  latency_ms: ${result.latencyMs}`, `  message: ${result.message}`].join("\n");
}

export function formatProcessWaitResult(result: ProcessWaitResult): string {
  return ["process_wait:", `  target: ${result.target}`, `  ready: ${result.ready}`, `  timed_out: ${result.timedOut}`, `  attempts: ${result.attempts}`, `  elapsed_ms: ${result.elapsedMs}`, "last_check:", `  kind: ${result.lastCheck.kind}`, `  target: ${result.lastCheck.target}`, `  ok: ${result.lastCheck.ok}`, `  message: ${result.lastCheck.message}`].join("\n");
}

export function processShellBlockReason(command: string): string | undefined {
  const normalized = command.trim();
  if (!normalized) return undefined;
  if (/^(?:sudo\s+)?(?:kill|pkill|killall)\b/i.test(normalized)) return "Direct process-kill shell commands are blocked. process_axi can stop/restart managed jobs only: use process_job({action:\"stop\",jobId:\"...\",confirm:true}).";
  if (/^(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:dev|start|serve|preview|watch)\b/i.test(normalized)) return "Long-running package scripts should be started as managed jobs. Use process_job({action:\"start\",script:\"dev\",dryRun:true}) first.";
  if (/^(?:lsof\b.*\s-i|ss\s+.*(?:-l|-t)|netstat\b.*(?:LISTEN|-an)|nc\s+.*\s-z\b)/i.test(normalized)) return "Use process_query({kind:\"ports\"}) or process_check({kind:\"tcp\",port:<port>}) instead of raw port-inspection shell commands.";
  if (/^curl\b/i.test(normalized) && /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|::1)(?::\d+)?/i.test(normalized)) return "Use process_check({kind:\"http\",url:\"http://127.0.0.1:<port>/...\"}) for loopback HTTP checks.";
  if (/^tail\b.*(?:\.pi\/process-axi|process-axi\/logs)/i.test(normalized)) return "Use process_logs({jobId:\"...\"}) for bounded managed job logs.";
  return undefined;
}

interface JobRuntimeOptions { stateDir: string; root: string; now: number }

function startManagedJob(params: ProcessJobParams, options: JobRuntimeOptions): ProcessJobResult {
  const cwd = resolveJobCwd(options.root, params.cwd);
  const command = resolveManagedCommand(params, cwd.cwdAbs);
  const id = sanitizeJobId(params.jobId ?? params.name ?? command.script ?? basename(command.argv[0] ?? "job"), !params.jobId && !params.name && !command.script);
  const logPath = processLogPath(options.stateDir, id);
  const registry = readProcessRegistry(options.stateDir);
  const existing = registry.jobs.find((job) => job.id === id);
  if (existing && summarizeManagedJob(existing).alive) throw new Error(`Managed job already running: ${id}`);
  const job: ManagedProcessJob = { version: 1, id, name: params.name, cwd: cwd.cwdAbs, cwdRel: cwd.cwdRel, command, logPath, createdAt: existing?.createdAt ?? options.now, startedAt: options.now, port: params.port, healthUrl: params.healthUrl, healthMethod: params.healthMethod, logPattern: params.logPattern };
  assertJobHealthTargets(job);
  if (params.dryRun) return { action: "start", jobId: id, changed: false, dryRun: true, command, job: summarizeManagedJob(job), message: `would start managed job ${id}` };
  mkdirSync(dirname(logPath), { recursive: true });
  const fd = openSync(logPath, "a");
  try {
    writeFileSync(fd, `\n--- process_axi start id=${id} cwd=${cwd.cwdAbs} command=${commandDisplay(command)} ---\n`);
    const child = spawn(command.argv[0], command.argv.slice(1), { cwd: cwd.cwdAbs, detached: true, stdio: ["ignore", fd, fd] });
    if (!child.pid) throw new Error(`Failed to start managed job ${id}: child pid unavailable`);
    child.unref();
    job.pid = child.pid;
  } finally {
    closeSync(fd);
  }
  const nextJobs = registry.jobs.filter((entry) => entry.id !== id);
  writeProcessRegistry({ version: 1, jobs: [...nextJobs, job] }, options.stateDir);
  return { action: "start", jobId: id, changed: true, dryRun: false, command, job: summarizeManagedJob(job), message: `started managed job ${id}` };
}

function stopManagedJob(params: ProcessJobParams, options: { stateDir: string }): ProcessJobResult {
  const registry = readProcessRegistry(options.stateDir);
  const job = findManagedJob(registry.jobs, params);
  if (!job) throw new Error(`Managed job not found: ${params.jobId ?? params.name ?? "(missing jobId)"}`);
  const summary = summarizeManagedJob(job);
  if (params.dryRun) return { action: "stop", jobId: job.id, changed: false, dryRun: true, command: job.command, job: summary, message: summary.alive ? `would signal ${params.signal ?? "SIGTERM"} to ${job.id}` : `job ${job.id} is already ${summary.state}` };
  if (summary.alive && job.pid) signalManagedPid(job.pid, params.signal ?? "SIGTERM");
  const stopped: ManagedProcessJob = { ...job, stoppedAt: Date.now() };
  writeProcessRegistry({ version: 1, jobs: registry.jobs.map((entry) => entry.id === job.id ? stopped : entry) }, options.stateDir);
  return { action: "stop", jobId: job.id, changed: summary.alive, dryRun: false, command: job.command, job: summarizeManagedJob(stopped), message: summary.alive ? `stopped managed job ${job.id}` : `job ${job.id} was already ${summary.state}` };
}

function restartManagedJob(params: ProcessJobParams, options: JobRuntimeOptions): ProcessJobResult {
  const registry = readProcessRegistry(options.stateDir);
  const existing = findManagedJob(registry.jobs, params);
  if (!existing && !params.argv && !params.script) throw new Error("process_job action=restart requires an existing job or a new argv/script.");
  const baseParams: ProcessJobParams = existing ? { ...params, jobId: existing.id, name: params.name ?? existing.name, cwd: params.cwd ?? existing.cwdRel, port: params.port ?? existing.port, healthUrl: params.healthUrl ?? existing.healthUrl, healthMethod: params.healthMethod ?? existing.healthMethod, logPattern: params.logPattern ?? existing.logPattern, argv: params.argv ?? (existing.command.kind === "argv" ? existing.command.argv : undefined), script: params.script ?? existing.command.script, packageManager: params.packageManager ?? existing.command.packageManager } : params;
  if (params.dryRun) {
    const command = resolveManagedCommand(baseParams, resolveJobCwd(options.root, baseParams.cwd).cwdAbs);
    return { action: "restart", jobId: sanitizeJobId(baseParams.jobId ?? baseParams.name ?? command.script ?? basename(command.argv[0] ?? "job")), changed: false, dryRun: true, command, job: existing ? summarizeManagedJob(existing) : undefined, message: existing ? `would stop and start ${existing.id}` : "would start new managed job" };
  }
  if (existing && summarizeManagedJob(existing).alive && existing.pid) signalManagedPid(existing.pid, params.signal ?? "SIGTERM");
  if (existing) writeProcessRegistry({ version: 1, jobs: registry.jobs.filter((job) => job.id !== existing.id) }, options.stateDir);
  return { ...(startManagedJob({ ...baseParams, action: "start", confirm: true, dryRun: false }, options)), action: "restart", message: `restarted managed job ${existing?.id ?? baseParams.jobId ?? baseParams.name}` };
}

function cleanupManagedJobs(params: ProcessJobParams, options: { stateDir: string }): ProcessJobResult {
  const registry = readProcessRegistry(options.stateDir);
  const targetRequested = Boolean(params.jobId || params.name);
  const target = targetRequested ? findManagedJob(registry.jobs, params) : undefined;
  if (targetRequested && !target) throw new Error(`Managed job not found: ${params.jobId ?? params.name}`);
  const candidates = target ? [target] : registry.jobs;
  const removable = candidates.filter((job) => !summarizeManagedJob(job).alive);
  const running = candidates.filter((job) => summarizeManagedJob(job).alive);
  if (target && running.length) throw new Error(`Refusing to cleanup running managed job: ${target.id}. Stop it first.`);
  if (params.dryRun) return { action: "cleanup", jobId: target?.id, changed: false, dryRun: true, removedJobs: removable.map((job) => job.id), message: `would remove ${removable.length} stopped/stale managed jobs` };
  if (params.removeLogs) {
    for (const job of removable) {
      try { assertManagedLogPath(options.stateDir, job.logPath); if (existsSync(job.logPath)) unlinkSync(job.logPath); } catch {}
    }
  }
  const removeIds = new Set(removable.map((job) => job.id));
  writeProcessRegistry({ version: 1, jobs: registry.jobs.filter((job) => !removeIds.has(job.id)) }, options.stateDir);
  return { action: "cleanup", jobId: target?.id, changed: removable.length > 0, dryRun: false, removedJobs: removable.map((job) => job.id), message: `removed ${removable.length} stopped/stale managed jobs${params.removeLogs ? " and logs" : ""}` };
}

function resolveManagedCommand(params: Pick<ProcessJobParams, "argv" | "script" | "packageManager">, cwdAbs: string): ManagedProcessCommand {
  if (params.argv?.length && params.script) throw new Error("process_job accepts either argv or script, not both.");
  if (params.argv?.length) {
    const argv = params.argv.map((part) => validateArg(part));
    const commandBase = basename(argv[0] ?? "");
    if (SHELL_BASENAMES.has(commandBase)) throw new Error("process_job argv does not accept shell interpreters; pass executable arguments directly or use script.");
    return { kind: "argv", argv };
  }
  if (params.script) {
    const script = validateArg(params.script);
    assertPackageScript(cwdAbs, script);
    const packageManager = params.packageManager ?? detectPackageManager(cwdAbs);
    const argv = packageManager === "yarn" ? ["yarn", script] : [packageManager, "run", script];
    return { kind: "script", argv, script, packageManager };
  }
  throw new Error("process_job action=start/restart requires argv or script.");
}

function resolveJobCwd(root: string, cwd?: string): { cwdAbs: string; cwdRel: string } {
  const scoped = resolveScopedRoot(root, cwd);
  const cwdRel = scoped.scopeAbs === scoped.root ? "." : relative(scoped.root, scoped.scopeAbs).split("\\").join("/");
  return { cwdAbs: scoped.scopeAbs, cwdRel };
}

function detectPackageManager(cwdAbs: string): PackageManager {
  if (existsSync(join(cwdAbs, "bun.lock")) || existsSync(join(cwdAbs, "bun.lockb"))) return "bun";
  if (existsSync(join(cwdAbs, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(cwdAbs, "yarn.lock"))) return "yarn";
  if (existsSync(join(cwdAbs, "package-lock.json"))) return "npm";
  return "bun";
}

function assertPackageScript(cwdAbs: string, script: string): void {
  const packageJson = join(cwdAbs, "package.json");
  if (!existsSync(packageJson)) throw new Error(`No package.json found in cwd for script ${script}.`);
  const parsed = JSON.parse(readFileSync(packageJson, "utf-8")) as { scripts?: Record<string, unknown> };
  if (typeof parsed.scripts?.[script] !== "string") throw new Error(`package.json does not define script: ${script}`);
}

function assertJobHealthTargets(job: ManagedProcessJob): void {
  if (job.healthUrl) assertLocalHttpUrl(job.healthUrl);
  if (job.port !== undefined) assertPort(job.port);
}

function validateArg(value: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error("process_job argv/script values must be non-empty strings.");
  if (value.includes("\0")) throw new Error("process_job argv/script values must not contain NUL bytes.");
  return value;
}

function sanitizeJobId(raw: string, addSuffix = false): string {
  const base = raw.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  if (!base) throw new Error("process_job requires a non-empty jobId/name/script/argv basename.");
  return addSuffix ? `${base}-${Date.now().toString(36)}` : base;
}

function processLogPath(stateDir: string, id: string): string {
  return join(stateDir, "logs", `${id}.log`);
}

function assertManagedLogPath(stateDir: string, path: string): void {
  const root = resolve(stateDir, "logs");
  const abs = resolve(path);
  if (abs !== root && !abs.startsWith(root + "/")) throw new Error("Managed job log path escapes the process_axi log directory.");
}

function isManagedProcessJob(value: unknown): value is ManagedProcessJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<ManagedProcessJob>;
  return job.version === 1 && typeof job.id === "string" && typeof job.cwd === "string" && typeof job.cwdRel === "string" && typeof job.logPath === "string" && Boolean(job.command) && Array.isArray(job.command?.argv);
}

function findManagedJob(jobs: ManagedProcessJob[], params: Pick<ProcessJobParams | ProcessLogsParams | ProcessWaitParams, "jobId" | "name">): ManagedProcessJob | undefined {
  const target = params.jobId ?? params.name;
  if (!target) return undefined;
  return jobs.find((job) => job.id === target || job.name === target);
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function signalManagedPid(pid: number, signal: NodeJS.Signals): void {
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch {}
  }
  process.kill(pid, signal);
}

function tailFile(path: string, lines: number, maxChars: number, full?: boolean): Omit<ProcessLogTailResult, "jobId" | "path" | "displayPath"> {
  if (!existsSync(path)) return { lines: 0, bytesRead: 0, size: 0, truncated: false, text: "" };
  const size = statSync(path).size;
  const bytesToRead = full ? Math.min(size, MAX_LOG_BYTES) : Math.min(size, Math.max(maxChars * 2, 64 * 1024));
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(bytesToRead);
    const offset = Math.max(0, size - bytesToRead);
    const bytesRead = readSync(fd, buffer as unknown as NodeJS.ArrayBufferView, 0, bytesToRead, offset);
    const raw = buffer.subarray(0, bytesRead).toString("utf-8");
    const parts = raw.split(/\r?\n/);
    if (parts.at(-1) === "") parts.pop();
    const selected = parts.slice(-lines).join("\n").replace(/^\n/, "");
    const clipped = truncateText(selected, maxChars, full);
    return { lines: selected ? selected.split(/\r?\n/).length : 0, bytesRead, size, truncated: clipped.truncated || bytesRead < size || parts.length > lines, text: clipped.text };
  } finally {
    closeSync(fd);
  }
}

function listListeningPorts(limit: number): ProcessPortInfo[] {
  const lsof = spawnSync("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN"], { encoding: "utf-8", maxBuffer: 2 * 1024 * 1024 });
  if (lsof.error || lsof.status !== 0) return [];
  const rows: ProcessPortInfo[] = [];
  for (const line of lsof.stdout.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const parts = line.trim().split(/\s+/);
    const proc = parts[0];
    const pid = Number(parts[1]);
    const name = parts.slice(8).join(" ") || line;
    const m = /([^\s:]+|\*|\[::1\]|::1):(\d+)\s*\(LISTEN\)/.exec(name) ?? /:(\d+)\s*\(LISTEN\)/.exec(name);
    if (!m) continue;
    const host = m.length > 2 ? m[1] : "*";
    const port = Number(m.length > 2 ? m[2] : m[1]);
    rows.push({ protocol: "tcp", host, port, pid: Number.isFinite(pid) ? pid : undefined, process: proc, raw: line });
    if (rows.length >= limit) break;
  }
  return rows;
}

async function checkManagedJobHealth(job: ManagedProcessJobSummary, stateDir: string): Promise<ProcessCheckResult> {
  if (job.healthUrl) return checkLocalHttp(job.healthUrl, job.healthMethod ?? "GET");
  if (job.port) return checkTcp("127.0.0.1", job.port);
  if (job.logPattern) { assertManagedLogPath(stateDir, job.logPath); return checkLogPattern(job, job.logPattern, false); }
  return { kind: "job", ok: job.alive, target: job.id, state: job.state, latencyMs: 0, message: job.alive ? "process is running" : `process is ${job.state}` };
}

async function checkWaitTarget(params: ProcessWaitParams, options: ProcessAxiOptions): Promise<ProcessCheckResult> {
  if (params.target === "tcp") {
    if (!params.port) throw new Error("process_wait target=tcp requires port.");
    return checkTcp(assertLoopbackHost(params.host ?? "127.0.0.1"), params.port);
  }
  if (params.target === "http") {
    if (!params.url) throw new Error("process_wait target=http requires url.");
    return checkLocalHttp(params.url, params.method ?? "GET");
  }
  const stateDir = options.stateDir ?? defaultProcessAxiStateDir();
  const job = findManagedJob(readProcessRegistry(stateDir).jobs, params);
  if (!job) throw new Error(`Managed job not found: ${params.jobId ?? params.name ?? "(missing jobId)"}`);
  const summary = summarizeManagedJob(job);
  if (params.target === "job") {
    const expected = params.state ?? "running";
    const ok = expected === "running" ? summary.alive : !summary.alive;
    return { kind: "job", ok, target: summary.id, state: summary.state, latencyMs: 0, message: ok ? `job is ${summary.state}` : `waiting for ${expected}; current ${summary.state}` };
  }
  if (!params.pattern) throw new Error("process_wait target=log requires pattern.");
  assertManagedLogPath(stateDir, summary.logPath);
  return checkLogPattern(summary, params.pattern, params.regex);
}

function checkTcp(host: string, port: number, timeoutMs = DEFAULT_CHECK_TIMEOUT_MS): Promise<ProcessCheckResult> {
  assertPort(port);
  const target = `${host}:${port}`;
  const start = Date.now();
  return new Promise((resolveCheck) => {
    const socket = createConnection({ host, port });
    let done = false;
    const finish = (ok: boolean, message: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolveCheck({ kind: "tcp", ok, target, latencyMs: Date.now() - start, message });
    };
    socket.setTimeout(timeoutMs, () => finish(false, `timeout after ${timeoutMs}ms`));
    socket.on("connect", () => finish(true, "tcp connect ok"));
    socket.on("error", (error) => finish(false, error.message));
  });
}

function checkLocalHttp(urlText: string, method: HttpMethod = "GET", timeoutMs = DEFAULT_CHECK_TIMEOUT_MS): Promise<ProcessCheckResult> {
  const url = assertLocalHttpUrl(urlText);
  const start = Date.now();
  return new Promise((resolveCheck) => {
    const req = httpRequest(url, { method, timeout: timeoutMs }, (res) => {
      res.resume();
      const status = res.statusCode ?? 0;
      res.on("end", () => resolveCheck({ kind: "http", ok: status >= 200 && status < 400, target: url.toString(), status, latencyMs: Date.now() - start, message: `HTTP ${status}` }));
    });
    req.on("timeout", () => {
      req.destroy();
      resolveCheck({ kind: "http", ok: false, target: url.toString(), latencyMs: Date.now() - start, message: `timeout after ${timeoutMs}ms` });
    });
    req.on("error", (error) => resolveCheck({ kind: "http", ok: false, target: url.toString(), latencyMs: Date.now() - start, message: error.message }));
    req.end();
  });
}

function checkLogPattern(job: ManagedProcessJobSummary, pattern: string, regex = false): ProcessCheckResult {
  const start = Date.now();
  const tail = tailFile(job.logPath, DEFAULT_LOG_LINES, DEFAULT_LOG_MAX_CHARS, true);
  const ok = regex ? new RegExp(pattern).test(tail.text) : tail.text.includes(pattern);
  return { kind: "log", ok, target: `${job.id}:${pattern}`, latencyMs: Date.now() - start, message: ok ? "log pattern found" : "log pattern not found" };
}

function assertLoopbackHost(host: string): string {
  const normalized = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (normalized === "::1") return "::1";
  if (normalized === "localhost" || normalized === "127.0.0.1") return host;
  throw new Error("process_check/process_wait only allow loopback hosts (localhost, 127.0.0.1, ::1). Use web tools for external fetching.");
}

function assertLocalHttpUrl(urlText: string): URL {
  const url = new URL(urlText);
  if (url.protocol !== "http:") throw new Error("process_check/process_wait only support local http:// URLs. Use web tools for external fetching.");
  assertLoopbackHost(url.hostname);
  return url;
}

function assertPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("port must be an integer between 1 and 65535.");
}

function boundedLimit(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.floor(value), 1), max);
}

function commandDisplay(command: ManagedProcessCommand): string {
  return command.kind === "script" && command.script ? `${command.packageManager ?? "bun"} run ${command.script}` : command.argv.join(" ");
}

function escapeDouble(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function waitTargetLabel(params: ProcessWaitParams): string {
  if (params.target === "tcp") return `${params.host ?? "127.0.0.1"}:${params.port ?? "?"}`;
  if (params.target === "http") return params.url ?? "http:?";
  if (params.target === "log") return `${params.jobId ?? params.name ?? "?"}:${params.pattern ?? "?"}`;
  return params.jobId ?? params.name ?? "?";
}
