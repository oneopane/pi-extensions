import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

import { formatNextSteps } from "../axi/index.js";

export type PythonEnvironment = "isolated" | "project";
export type PythonOutputMode = "text" | "json";
export type PythonRunStatus =
  | "success"
  | "syntax_error"
  | "import_error"
  | "runtime_error"
  | "output_error"
  | "timeout"
  | "cancelled"
  | "unavailable";

export interface PythonFunctionInput {
  name: string;
  parameters?: string;
  body?: string;
  async?: boolean;
}

export interface PythonRunParams {
  retry?: string;
  imports?: string[];
  functions?: PythonFunctionInput[];
  main?: string;
  packages?: string[];
  pythonVersion?: string;
  environment?: PythonEnvironment;
  cwd?: string;
  args?: string[];
  stdin?: string;
  timeoutMs?: number;
  output?: PythonOutputMode;
  maxChars?: number;
}

export interface PythonFunctionDefinition {
  name: string;
  parameters: string;
  body: string;
  async: boolean;
}

export interface PythonProgramSpec {
  imports: string[];
  functions: PythonFunctionDefinition[];
  main: string;
}

export interface PythonExecutorRequest {
  command: string;
  args: string[];
  cwd: string;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface PythonExecutorResult {
  stdout: string;
  stderr: string;
  code: number | null;
  durationMs: number;
  timedOut: boolean;
  cancelled: boolean;
  stdoutTruncated?: boolean;
  stderrTruncated?: boolean;
}

export type PythonExecutor = (request: PythonExecutorRequest) => Promise<PythonExecutorResult>;

export interface PythonDiagnostic {
  section?: string;
  line?: number;
  generatedLine?: number;
  type: string;
  message: string;
}

export interface PythonRunResult {
  kind: "python";
  ok: boolean;
  status: PythonRunStatus;
  retryToken?: string;
  revision: number;
  sourceHash: string;
  sourceBytes: number;
  cwd: string;
  environment: PythonEnvironment;
  packages: string[];
  pythonVersion?: string;
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  diagnostics: PythonDiagnostic[];
  json?: unknown;
}

export interface PythonAxiOptions {
  root?: string;
  stateDir?: string;
  executor?: PythonExecutor;
  idFactory?: () => string;
  now?: () => number;
  signal?: AbortSignal;
}

interface StoredExecutionConfig {
  environment: PythonEnvironment;
  packages: string[];
  pythonVersion?: string;
  cwd: string;
  args: string[];
  stdin?: string;
  timeoutMs: number;
  output: PythonOutputMode;
}

interface PythonRunManifest {
  version: 1;
  retryToken: string;
  revision: number;
  sourceHash: string;
  sourceBytes: number;
  createdAt: number;
  updatedAt: number;
  program: PythonProgramSpec;
  config: StoredExecutionConfig;
}

interface SourceRegion {
  section: string;
  startLine: number;
  endLine: number;
  userLineOffset: number;
}

export interface GeneratedPythonProgram {
  source: string;
  regions: SourceRegion[];
}

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 1_200_000;
const DEFAULT_MAX_CHARS = 20_000;
const MAX_MAX_CHARS = 50_000;
const MAX_SOURCE_BYTES = 1_000_000;
const MAX_STDIN_BYTES = 1_000_000;
const MAX_CAPTURE_CHARS = 2_000_000;
const MAX_PACKAGES = 64;
const MAX_ARGS = 256;
const RETRY_TOKEN_PATTERN = /^py_[a-f0-9]{12}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function defaultPythonAxiStateDir(): string {
  return process.env.PI_PYTHON_AXI_HOME?.trim() || join(homedir(), ".pi", "python-axi");
}

export async function runPython(params: PythonRunParams, options: PythonAxiOptions = {}): Promise<PythonRunResult> {
  const stateDir = resolve(options.stateDir ?? defaultPythonAxiStateDir());
  const now = options.now?.() ?? Date.now();
  let retryToken: string;
  let runDir: string;
  let scriptPath: string;
  let manifest: PythonRunManifest;

  if (params.retry === undefined) {
    const program = normalizeFreshProgram(params);
    const config = resolveFreshConfig(params, options.root);
    retryToken = createRetryToken(options.idFactory);
    const runsDir = join(stateDir, "runs");
    mkdirSync(runsDir, { recursive: true });
    runDir = join(runsDir, retryToken);
    scriptPath = join(runDir, "program.py");
    mkdirSync(runDir, { recursive: false });
    manifest = makeManifest(retryToken, program, config, now);
  } else {
    retryToken = assertRetryToken(params.retry);
    runDir = join(stateDir, "runs", retryToken);
    scriptPath = join(runDir, "program.py");
    manifest = readManifest(runDir, retryToken);
    const nextProgram = mergeProgram(manifest.program, params);
    if (programChanged(manifest.program, nextProgram)) manifest.revision += 1;
    manifest.program = nextProgram;
    manifest.config = mergeConfig(manifest.config, params, options.root);
    manifest.updatedAt = now;
  }

  const generated = generatePythonProgram(manifest.program);
  assertSourceSize(generated.source);
  updateSourceMetadata(manifest, generated.source);
  writeFileAtomic(scriptPath, generated.source);
  writeManifest(runDir, manifest);

  const config = manifest.config;
  const uvArgs = buildUvArgs(scriptPath, config);
  const executor = options.executor ?? executePythonProcess;
  let execution: PythonExecutorResult;
  let unavailableMessage: string | undefined;

  try {
    execution = await executor({
      command: "uv",
      args: uvArgs,
      cwd: config.cwd,
      stdin: config.stdin,
      timeoutMs: config.timeoutMs,
      signal: options.signal,
    });
  } catch (error) {
    unavailableMessage = error instanceof Error ? error.message : String(error);
    execution = {
      stdout: "",
      stderr: unavailableMessage,
      code: null,
      durationMs: 0,
      timedOut: false,
      cancelled: false,
    };
  }

  let status = classifyStatus(execution, unavailableMessage);
  const maxChars = boundedInteger(params.maxChars, DEFAULT_MAX_CHARS, 1_000, MAX_MAX_CHARS, "maxChars");
  let parsedJson: unknown;
  if (status === "success" && config.output === "json") {
    try {
      if (execution.stdout.length > maxChars) throw new Error(`stdout exceeds the ${maxChars} character JSON output limit`);
      parsedJson = JSON.parse(execution.stdout.trim());
    } catch (error) {
      status = "output_error";
      const message = error instanceof Error ? error.message : String(error);
      execution.stderr = [execution.stderr, `Expected stdout to contain valid JSON: ${message}`].filter(Boolean).join("\n");
    }
  }

  const displayed = boundOutputs(execution.stdout, execution.stderr, maxChars);
  const capturedTruncated = execution.stdoutTruncated === true || execution.stderrTruncated === true;
  const retryAvailable = status !== "success" || capturedTruncated;
  if (!retryAvailable) rmSync(runDir, { recursive: true, force: true });

  return {
    kind: "python",
    ok: status === "success",
    status,
    retryToken: retryAvailable ? retryToken : undefined,
    revision: manifest.revision,
    sourceHash: manifest.sourceHash,
    sourceBytes: manifest.sourceBytes,
    cwd: config.cwd,
    environment: config.environment,
    packages: [...config.packages],
    pythonVersion: config.pythonVersion,
    exitCode: execution.code,
    durationMs: execution.durationMs,
    stdout: displayed.stdout,
    stderr: displayed.stderr,
    truncated: displayed.truncated || capturedTruncated,
    diagnostics: extractPythonDiagnostics(execution.stderr, generated.regions, scriptPath),
    json: parsedJson,
  };
}

export function generatePythonProgram(program: PythonProgramSpec): GeneratedPythonProgram {
  const lines: string[] = [];
  const regions: SourceRegion[] = [];
  const appendBlank = () => {
    if (lines.length && lines.at(-1) !== "") lines.push("");
  };

  if (program.imports.length) {
    const startLine = lines.length + 1;
    lines.push(...program.imports);
    regions.push({ section: "imports", startLine, endLine: lines.length, userLineOffset: startLine - 1 });
    appendBlank();
  }

  for (const fn of program.functions) {
    const definitionLine = lines.length + 1;
    lines.push(`${fn.async ? "async " : ""}def ${fn.name}(${fn.parameters}):`);
    const bodyLines = indentBody(fn.body);
    const bodyStartLine = lines.length + 1;
    lines.push(...bodyLines);
    regions.push({ section: `functions.${fn.name}`, startLine: definitionLine, endLine: lines.length, userLineOffset: bodyStartLine - 1 });
    appendBlank();
  }

  lines.push("def __pi_main__():");
  const mainStartLine = lines.length + 1;
  const mainLines = indentBody(program.main);
  lines.push(...mainLines);
  regions.push({ section: "main", startLine: mainStartLine, endLine: lines.length, userLineOffset: mainStartLine - 1 });
  lines.push("", "if __name__ == \"__main__\":", "    __pi_main__()", "");
  return { source: lines.join("\n"), regions };
}

export function buildUvArgs(scriptPath: string, config: StoredExecutionConfig): string[] {
  const args = ["run"];
  if (config.environment === "isolated") args.push("--no-project");
  if (config.pythonVersion) args.push("--python", config.pythonVersion);
  for (const spec of config.packages) args.push("--with", spec);
  args.push("python", scriptPath, ...config.args);
  return args;
}

export function extractPythonDiagnostics(stderr: string, regions: SourceRegion[] = [], scriptPath?: string): PythonDiagnostic[] {
  if (!stderr.trim()) return [];
  const lines = stderr.trim().split(/\r?\n/);
  const terminal = [...lines].reverse().find((line) => /^(SyntaxError|IndentationError|TabError|ModuleNotFoundError|ImportError|[A-Za-z]+Error):/.test(line.trim()));
  if (!terminal) return [];
  const match = terminal.trim().match(/^([A-Za-z]+(?:Error|Exception)):\s*(.*)$/);
  if (!match) return [];

  const escapedPath = scriptPath ? escapeRegex(scriptPath) : "[^\"]+";
  const lineMatches = [...stderr.matchAll(new RegExp(`File "${escapedPath}", line (\\d+)`, "g"))];
  const generatedLine = lineMatches.length ? Number(lineMatches.at(-1)![1]) : undefined;
  const region = generatedLine === undefined ? undefined : regions.find((candidate) => generatedLine >= candidate.startLine && generatedLine <= candidate.endLine);
  const line = generatedLine === undefined || !region ? generatedLine : Math.max(1, generatedLine - region.userLineOffset);
  return [{
    section: region?.section,
    line,
    generatedLine,
    type: match[1]!,
    message: match[2] || match[1]!,
  }];
}

export function formatPythonRunResult(result: PythonRunResult): string {
  const lines = [
    "python:",
    `  status: ${result.status}`,
    `  revision: ${result.revision}`,
    `  exit_code: ${result.exitCode ?? "-"}`,
    `  duration_ms: ${result.durationMs}`,
    `  environment: ${result.environment}`,
    `  retry_available: ${result.retryToken !== undefined}`,
    `  truncated: ${result.truncated}`,
  ];
  if (result.pythonVersion) lines.push(`  python: ${result.pythonVersion}`);
  if (result.packages.length) lines.push(`  packages: ${result.packages.join(", ")}`);
  if (result.retryToken) lines.push(`  retry_token: ${result.retryToken}`);
  if (result.diagnostics.length) {
    lines.push(`diagnostics[${result.diagnostics.length}]{section,line,type,message}:`);
    for (const diagnostic of result.diagnostics) {
      lines.push(`  ${diagnostic.section ?? "-"},${diagnostic.line ?? "-"},${diagnostic.type},${JSON.stringify(diagnostic.message)}`);
    }
  }
  if (result.json !== undefined) lines.push("json:", JSON.stringify(result.json, null, 2));
  else if (result.stdout) lines.push("stdout:", result.stdout);
  else lines.push("stdout: (empty)");
  if (result.stderr) lines.push("stderr:", result.stderr);
  else lines.push("stderr: (empty)");
  if (result.retryToken) {
    lines.push(formatNextSteps([
      `python({retry:${JSON.stringify(result.retryToken)},main:"corrected main body"})`,
      `python({retry:${JSON.stringify(result.retryToken)}})`,
    ]));
  }
  return lines.join("\n");
}

export async function executePythonProcess(request: PythonExecutorRequest): Promise<PythonExecutorResult> {
  if (request.signal?.aborted) {
    return { stdout: "", stderr: "", code: null, durationMs: 0, timedOut: false, cancelled: true };
  }
  const startedAt = Date.now();
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(request.command, request.args, {
      cwd: request.cwd,
      env: process.env,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout = new BoundedCapture(MAX_CAPTURE_CHARS, "head");
    const stderr = new BoundedCapture(MAX_CAPTURE_CHARS, "tail");
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    let forceTimer: NodeJS.Timeout | undefined;

    const terminate = () => {
      if (!child.pid) return;
      signalProcess(child.pid, "SIGTERM");
      forceTimer = setTimeout(() => {
        try { signalProcess(child.pid!, "SIGKILL"); } catch {}
      }, 500);
      forceTimer.unref();
    };
    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, request.timeoutMs);
    timeout.unref();
    const onAbort = () => {
      cancelled = true;
      terminate();
    };
    request.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout.on("data", (chunk: Uint8Array) => stdout.add(chunk));
    child.stderr.on("data", (chunk: Uint8Array) => stderr.add(chunk));
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (forceTimer) clearTimeout(forceTimer);
      request.signal?.removeEventListener("abort", onAbort);
      rejectPromise(new Error(`Failed to start ${request.command}: ${error.message}`));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (forceTimer) clearTimeout(forceTimer);
      request.signal?.removeEventListener("abort", onAbort);
      resolvePromise({
        stdout: stdout.text(),
        stderr: stderr.text(),
        code,
        durationMs: Date.now() - startedAt,
        timedOut,
        cancelled,
        stdoutTruncated: stdout.truncated,
        stderrTruncated: stderr.truncated,
      });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(request.stdin ?? "", "utf8");
  });
}

function normalizeFreshProgram(params: PythonRunParams): PythonProgramSpec {
  if (params.retry !== undefined) throw new Error("Fresh Python calls must not include retry.");
  if (typeof params.main !== "string") throw new Error("Fresh Python calls require main.");
  return {
    imports: validateImports(params.imports ?? []),
    functions: (params.functions ?? []).map((fn) => normalizeFreshFunction(fn)),
    main: params.main,
  };
}

function mergeProgram(current: PythonProgramSpec, params: PythonRunParams): PythonProgramSpec {
  const functions = current.functions.map((fn) => ({ ...fn }));
  const byName = new Map(functions.map((fn, index) => [fn.name, index]));
  for (const patch of params.functions ?? []) {
    assertFunctionName(patch.name);
    const index = byName.get(patch.name);
    if (index === undefined) {
      if (patch.body === undefined) throw new Error(`New Python function ${patch.name} requires body.`);
      byName.set(patch.name, functions.length);
      functions.push({ name: patch.name, parameters: validateParameters(patch.parameters ?? ""), body: patch.body, async: patch.async ?? false });
      continue;
    }
    const existing = functions[index]!;
    functions[index] = {
      name: existing.name,
      parameters: patch.parameters === undefined ? existing.parameters : validateParameters(patch.parameters),
      body: patch.body ?? existing.body,
      async: patch.async ?? existing.async,
    };
  }
  return {
    imports: params.imports === undefined ? [...current.imports] : validateImports(params.imports),
    functions,
    main: params.main ?? current.main,
  };
}

function normalizeFreshFunction(input: PythonFunctionInput): PythonFunctionDefinition {
  assertFunctionName(input.name);
  if (input.body === undefined) throw new Error(`Python function ${input.name} requires body.`);
  return {
    name: input.name,
    parameters: validateParameters(input.parameters ?? ""),
    body: input.body,
    async: input.async ?? false,
  };
}

function programChanged(left: PythonProgramSpec, right: PythonProgramSpec): boolean {
  return JSON.stringify(left) !== JSON.stringify(right);
}

function indentBody(body: string): string[] {
  if (!body.trim()) return ["    pass"];
  return body.split(/\r?\n/).map((line) => `    ${line}`);
}

function resolveFreshConfig(params: PythonRunParams, root: string | undefined): StoredExecutionConfig {
  return {
    environment: params.environment ?? "isolated",
    packages: validatePackages(params.packages ?? []),
    pythonVersion: validatePythonVersion(params.pythonVersion),
    cwd: resolveCwd(root, params.cwd),
    args: validateArgs(params.args ?? []),
    stdin: validateStdin(params.stdin),
    timeoutMs: boundedInteger(params.timeoutMs, DEFAULT_TIMEOUT_MS, 100, MAX_TIMEOUT_MS, "timeoutMs"),
    output: params.output ?? "text",
  };
}

function mergeConfig(current: StoredExecutionConfig, params: PythonRunParams, root: string | undefined): StoredExecutionConfig {
  return {
    environment: params.environment ?? current.environment,
    packages: params.packages === undefined ? current.packages : validatePackages(params.packages),
    pythonVersion: params.pythonVersion === undefined ? current.pythonVersion : validatePythonVersion(params.pythonVersion),
    cwd: params.cwd === undefined ? current.cwd : resolveCwd(root, params.cwd),
    args: params.args === undefined ? current.args : validateArgs(params.args),
    stdin: params.stdin === undefined ? current.stdin : validateStdin(params.stdin),
    timeoutMs: params.timeoutMs === undefined ? current.timeoutMs : boundedInteger(params.timeoutMs, DEFAULT_TIMEOUT_MS, 100, MAX_TIMEOUT_MS, "timeoutMs"),
    output: params.output ?? current.output,
  };
}

function makeManifest(retryToken: string, program: PythonProgramSpec, config: StoredExecutionConfig, now: number): PythonRunManifest {
  return {
    version: 1,
    retryToken,
    revision: 1,
    sourceHash: "",
    sourceBytes: 0,
    createdAt: now,
    updatedAt: now,
    program,
    config,
  };
}

function updateSourceMetadata(manifest: PythonRunManifest, source: string): void {
  manifest.sourceHash = createHash("sha256").update(source).digest("hex");
  manifest.sourceBytes = Buffer.byteLength(source, "utf8");
}

function writeManifest(runDir: string, manifest: PythonRunManifest): void {
  writeFileAtomic(join(runDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

function readManifest(runDir: string, expectedToken: string): PythonRunManifest {
  const path = join(runDir, "manifest.json");
  if (!existsSync(path)) throw new Error(`Python retry token not found: ${expectedToken}`);
  const manifest = JSON.parse(readFileSync(path, "utf8")) as PythonRunManifest;
  if (manifest.version !== 1 || manifest.retryToken !== expectedToken || !existsSync(join(runDir, "program.py"))) {
    throw new Error(`Invalid Python retry state: ${expectedToken}`);
  }
  return manifest;
}

function writeFileAtomic(path: string, content: string): void {
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, content, "utf8");
  renameSync(temporary, path);
}

function createRetryToken(factory: (() => string) | undefined): string {
  return assertRetryToken(factory?.() ?? `py_${randomBytes(6).toString("hex")}`);
}

function assertRetryToken(value: string): string {
  if (!RETRY_TOKEN_PATTERN.test(value)) throw new Error("Invalid Python retry token.");
  return value;
}

function assertSourceSize(source: string): void {
  const bytes = Buffer.byteLength(source, "utf8");
  if (bytes > MAX_SOURCE_BYTES) throw new Error(`Generated Python source exceeds the ${MAX_SOURCE_BYTES} byte limit.`);
}

function assertFunctionName(name: string): void {
  if (!IDENTIFIER_PATTERN.test(name)) throw new Error(`Invalid Python function name: ${JSON.stringify(name)}`);
}

function validateParameters(parameters: string): string {
  if (parameters.length > 2_000 || /[\0\r\n]/.test(parameters)) throw new Error("Python function parameters must be a single line under 2000 characters.");
  return parameters;
}

function validateImports(imports: string[]): string[] {
  return imports.map((statement) => {
    const value = statement.trim();
    if (!value || value.length > 1_000 || /[\0\r\n]/.test(value) || !/^(?:import\s+|from\s+\S+\s+import\s+)/.test(value)) {
      throw new Error(`Invalid Python import statement: ${JSON.stringify(statement)}`);
    }
    return value;
  });
}

function resolveCwd(root: string | undefined, requested: string | undefined): string {
  const cwd = resolve(root ?? process.cwd(), requested ?? ".");
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new Error(`Python cwd is not a directory: ${cwd}`);
  return cwd;
}

function validatePackages(packages: string[]): string[] {
  if (packages.length > MAX_PACKAGES) throw new Error(`python packages is limited to ${MAX_PACKAGES} entries.`);
  return packages.map((spec) => {
    const value = spec.trim();
    if (!value || value.length > 256 || value.startsWith("-") || /[\0\r\n]/.test(value)) throw new Error(`Invalid Python package specification: ${JSON.stringify(spec)}`);
    return value;
  });
}

function validatePythonVersion(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const version = value.trim();
  if (!version || version.length > 80 || version.startsWith("-") || /[\0\r\n]/.test(version)) throw new Error("Invalid pythonVersion.");
  return version;
}

function validateArgs(args: string[]): string[] {
  if (args.length > MAX_ARGS) throw new Error(`python args is limited to ${MAX_ARGS} entries.`);
  return args.map((arg) => {
    if (arg.includes("\0")) throw new Error("python args must not contain NUL bytes.");
    return arg;
  });
}

function validateStdin(stdin: string | undefined): string | undefined {
  if (stdin !== undefined && Buffer.byteLength(stdin, "utf8") > MAX_STDIN_BYTES) throw new Error(`python stdin exceeds the ${MAX_STDIN_BYTES} byte limit.`);
  return stdin;
}

function boundedInteger(value: number | undefined, fallback: number, min: number, max: number, name: string): number {
  const number = value ?? fallback;
  if (!Number.isFinite(number)) throw new Error(`python ${name} must be finite.`);
  return Math.max(min, Math.min(max, Math.floor(number)));
}

function classifyStatus(result: PythonExecutorResult, unavailableMessage?: string): PythonRunStatus {
  if (unavailableMessage) return "unavailable";
  if (result.cancelled) return "cancelled";
  if (result.timedOut) return "timeout";
  if (result.code === 0) return "success";
  if (/\b(?:SyntaxError|IndentationError|TabError):/.test(result.stderr)) return "syntax_error";
  if (/\b(?:ModuleNotFoundError|ImportError):/.test(result.stderr)) return "import_error";
  return "runtime_error";
}

function boundOutputs(stdout: string, stderr: string, maxChars: number): { stdout: string; stderr: string; truncated: boolean } {
  if (stdout.length + stderr.length <= maxChars) return { stdout, stderr, truncated: false };
  const stderrBudget = Math.min(stderr.length, Math.floor(maxChars * 0.6));
  const stdoutBudget = Math.min(stdout.length, maxChars - stderrBudget);
  const spare = maxChars - stderrBudget - stdoutBudget;
  const finalStderrBudget = Math.min(stderr.length, stderrBudget + spare);
  return {
    stdout: clipHead(stdout, stdoutBudget),
    stderr: clipTail(stderr, finalStderrBudget),
    truncated: true,
  };
}

function clipHead(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 20) return text.slice(0, max);
  return `${text.slice(0, max - 20)}\n... (truncated)`;
}

function clipTail(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 20) return text.slice(-max);
  return `... (truncated)\n${text.slice(-(max - 20))}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function signalProcess(pid: number, signal: NodeJS.Signals): void {
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch {}
  }
  try { process.kill(pid, signal); } catch {}
}

class BoundedCapture {
  private chunks: string[] = [];
  private chars = 0;
  private readonly decoder = new TextDecoder();
  truncated = false;

  constructor(private readonly limit: number, private readonly mode: "head" | "tail") {}

  add(chunk: Uint8Array): void {
    this.addText(this.decoder.decode(chunk, { stream: true }));
  }

  text(): string {
    this.addText(this.decoder.decode());
    return this.chunks.join("");
  }

  private addText(text: string): void {
    if (!text) return;
    if (this.mode === "head") {
      const available = this.limit - this.chars;
      if (available <= 0) {
        this.truncated = true;
        return;
      }
      const selected = text.slice(0, available);
      this.chunks.push(selected);
      this.chars += selected.length;
      if (selected.length < text.length) this.truncated = true;
      return;
    }

    this.chunks.push(text);
    this.chars += text.length;
    while (this.chars > this.limit && this.chunks.length) {
      const excess = this.chars - this.limit;
      const first = this.chunks[0]!;
      if (first.length <= excess) {
        this.chunks.shift();
        this.chars -= first.length;
      } else {
        this.chunks[0] = first.slice(excess);
        this.chars -= excess;
      }
      this.truncated = true;
    }
  }
}

export const __testing = {
  RETRY_TOKEN_PATTERN,
  boundOutputs,
  classifyStatus,
};
