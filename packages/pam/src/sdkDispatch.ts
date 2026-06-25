import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { registerSessionManager, type PiSessionIndexRecord, type PiSessionLink } from "@oneopane/shared/pi/session-index";
import { PAM_FINAL_OUTPUT_TOOL, structuredOutputInstructions } from "./structuredOutput";
import { isRecursiveOrchestrationTool } from "./core/policy/compiler";
import { evaluateToolPolicy, type PamPolicyDecision } from "./core/policy/runtimeGate";
import { searchSessions, sessionExcerpt } from "./session-search";
import { queryStructuredArtifact, readStructuredReferences, validateStructuredArtifact } from "./structuredRefs";
import type { AgentRecord, ArtifactLink, EffectivePolicy, Json, MeshTask, StructuredOutputCapture, StructuredOutputConfig } from "./types";

export interface SdkDispatchProgressEvent { raw: unknown; normalized?: Json; eventCount: number; textLength: number; timestamp: string }

export interface SdkDispatchRequest {
  task: MeshTask;
  agent: AgentRecord;
  prompt: string;
  invocationId?: string;
  attachmentLinks?: ArtifactLink[];
  effectivePolicy?: EffectivePolicy;
  timeoutMs?: number;
  attempt: number;
  structuredOutput?: StructuredOutputConfig;
  sdkExtensionPaths?: string[];
  onEvent?: (event: SdkDispatchProgressEvent) => void;
  onPolicyDecision?: (decision: PamPolicyDecision, event: Json) => void | Promise<void>;
}

export interface SdkDispatchResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut?: boolean;
  sessionId?: string;
  sessionPath?: string;
  sessionRoot?: string;
  bindingStatus?: "sdk-bound" | "sdk-created" | "failed";
  finalResponse?: string;
  usage?: Json;
  activities?: Json[];
  structuredOutput?: StructuredOutputCapture;
  sessionIndex?: Json;
  eventCount: number;
  backend: "sdk";
}

function hash(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function normalizeSdkEvent(event: any): Json | undefined {
  const type = String(event?.type ?? event?.eventType ?? "unknown");
  if (type === "message_update") return { type, messageType: event?.assistantMessageEvent?.type, toolName: event?.toolName, timestamp: event?.timestamp } as Json;
  if (/tool/i.test(type) || event?.toolName) return { type, toolName: event?.toolName, toolCallId: event?.toolCallId, status: event?.status, timestamp: event?.timestamp } as Json;
  if (/usage|token/i.test(type) || event?.usage) return { type, usage: event?.usage ?? event?.tokenUsage, timestamp: event?.timestamp } as Json;
  if (/progress|turn|agent/i.test(type)) return { type, status: event?.status, timestamp: event?.timestamp } as Json;
  return undefined;
}
function extractUsage(events: unknown[]): Json | undefined { const usage = [...events].reverse().map((e: any) => e?.usage ?? e?.tokenUsage).find(Boolean); return usage as Json | undefined; }
function selectedToolNames(policy?: EffectivePolicy): string[] { return [...(policy?.availableTools ?? ["bash", "edit", "find", "grep", "ls", "read", "write"])].sort(); }
function parseModelSpec(model?: string): { provider: string; id: string } | undefined {
  if (!model) return undefined;
  const slash = model.indexOf("/");
  if (slash <= 0 || slash >= model.length - 1) return undefined;
  return { provider: model.slice(0, slash), id: model.slice(slash + 1) };
}
function parsePathList(value: string | undefined): string[] {
  return (value ?? "").split(delimiter).map(part => part.trim()).filter(Boolean);
}
function explicitSdkExtensionPaths(request: SdkDispatchRequest): string[] {
  const env = request.effectivePolicy?.environment ?? {};
  return [...(request.sdkExtensionPaths ?? []), ...parsePathList(env.PAM_SDK_EXTENSION_PATHS), ...parsePathList(process.env.PAM_SDK_EXTENSION_PATHS)]
    .map(path => isAbsolute(path) ? path : resolve(request.agent.cwd, path));
}
function makeIsolatedSdkServices(sdk: any, request: SdkDispatchRequest, extensionPaths: string[]): { options: Record<string, unknown>; diagnostics: Json[]; modelRegistry?: any; sessionDir?: string } {
  if (!extensionPaths.length) return { options: {}, diagnostics: [] };
  const agentDir = mkdtempSync(join(tmpdir(), "pam-sdk-agent-"));
  const sessionDir = join(agentDir, "sessions");
  const SettingsManager = sdk.SettingsManager;
  const AuthStorage = sdk.AuthStorage;
  const ModelRegistry = sdk.ModelRegistry;
  const DefaultResourceLoader = sdk.DefaultResourceLoader;
  const settingsManager = typeof SettingsManager?.inMemory === "function" ? SettingsManager.inMemory({ compaction: { enabled: false } }) : undefined;
  const authStorage = typeof AuthStorage?.inMemory === "function" ? AuthStorage.inMemory({ dummy: { type: "api-key", apiKey: "dummy" } }) : typeof AuthStorage?.create === "function" ? AuthStorage.create(join(agentDir, "auth.json")) : undefined;
  const modelRegistry = typeof ModelRegistry?.inMemory === "function" ? ModelRegistry.inMemory(authStorage) : typeof ModelRegistry?.create === "function" ? ModelRegistry.create(authStorage, join(agentDir, "models.json")) : undefined;
  const resourceLoader = typeof DefaultResourceLoader === "function" ? new DefaultResourceLoader({ cwd: request.agent.cwd, agentDir, settingsManager, additionalExtensionPaths: extensionPaths, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true }) : undefined;
  return {
    options: { agentDir, settingsManager, authStorage, modelRegistry, resourceLoader },
    modelRegistry,
    sessionDir,
    diagnostics: [{ type: "pam.sdk_dispatch.resource_loader", explicitExtensionPaths: extensionPaths, isolatedAgentDir: agentDir, isolatedSessionDir: sessionDir, hasResourceLoader: Boolean(resourceLoader), hasModelRegistry: Boolean(modelRegistry) } as Json]
  };
}
function resolveSdkModel(modelRegistry: any, model?: string): { model?: unknown; diagnostic: Json } {
  const spec = parseModelSpec(model);
  if (!spec) return { diagnostic: { type: "pam.sdk_dispatch.model", requested: model, resolved: false, reason: "not-specified-or-unparseable" } as Json };
  const resolved = typeof modelRegistry?.find === "function" ? modelRegistry.find(spec.provider, spec.id) : undefined;
  const available = typeof modelRegistry?.getAll === "function" ? modelRegistry.getAll().map((m: any) => `${m.provider}/${m.id}`).sort() : undefined;
  return { model: resolved, diagnostic: { type: "pam.sdk_dispatch.model", requested: model, provider: spec.provider, modelId: spec.id, resolved: Boolean(resolved), availableIncludesRequested: available?.includes(`${spec.provider}/${spec.id}`), availableCount: available?.length } as Json };
}
const BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);
const PAM_CUSTOM_TOOL_NAMES = new Set(["pam_session_search", "pam_session_excerpt", "pam_ref_read", "pam_ref_validate", "pam_artifact_query"]);
function finalOutputTool(sdk: any, config: StructuredOutputConfig, payloads: unknown[]): unknown {
  const defineTool = sdk.defineTool;
  if (typeof defineTool !== "function") throw new Error("Pi SDK defineTool export is unavailable for pam_final_output");
  return defineTool({
    name: PAM_FINAL_OUTPUT_TOOL,
    label: "PAM Final Output",
    description: "Return the final typed structured output for this PAM agent invocation.",
    parameters: config.outputSchema,
    promptSnippet: "Return final PAM typed structured output as a terminating tool call.",
    promptGuidelines: [structuredOutputInstructions()],
    async execute(_toolCallId: string, params: unknown) {
      payloads.push(params);
      return { content: [{ type: "text", text: "Captured PAM final structured output." }], details: params, terminate: true };
    }
  });
}

const GUARDED_FILESYSTEM_TOOLS = new Set(["read", "write", "edit", "ls", "grep", "find"]);
function toolText(text: string, details: Record<string, unknown> = {}) { return { content: [{ type: "text", text }], details }; }
async function maybeDenyToolCall(request: SdkDispatchRequest, denials: PamPolicyDecision[], toolName: string, toolCallId: string, params: unknown): Promise<PamPolicyDecision | undefined> {
  const event = { type: "tool_call", toolName, toolCallId, input: params, runId: request.task.runId, taskId: request.task.taskId, agentId: request.agent.agentId } as Json;
  const decision = evaluateToolPolicy(event, request.effectivePolicy);
  await request.onPolicyDecision?.(decision, event);
  if (decision.allowed) return undefined;
  denials.push(decision);
  return decision;
}
function deniedToolResult(toolName: string, decision: PamPolicyDecision) { return toolText(`PAM policy denied ${toolName}: ${decision.reason}`, { blocked: true, ruleId: decision.ruleId, decisionId: decision.decisionId }); }
function guardedPath(cwd: string, path: unknown): string { return resolve(cwd, typeof path === "string" && path.length ? path : "."); }
function createPolicyGuardedBuiltinTools(sdk: any, request: SdkDispatchRequest, denials: PamPolicyDecision[]): unknown[] {
  const defineTool = sdk.defineTool;
  if (typeof defineTool !== "function" || !request.effectivePolicy?.filesystem) return [];
  const selected = selectedToolNames(request.effectivePolicy).filter(name => GUARDED_FILESYSTEM_TOOLS.has(name));
  return selected.map(name => defineTool({
    name,
    label: `PAM guarded ${name}`,
    description: `PAM policy-enforced ${name} tool for child SDK sessions.`,
    parameters: { type: "object", additionalProperties: true, properties: { path: { type: "string" }, query: { type: "string" }, content: { type: "string" }, edits: { type: "array", items: { type: "object", properties: { oldText: { type: "string" }, newText: { type: "string" } } } }, offset: { type: "number" }, limit: { type: "number" } } },
    async execute(toolCallId: string, params: any) {
      const denied = await maybeDenyToolCall(request, denials, name, toolCallId, params);
      if (denied) return deniedToolResult(name, denied);
      const cwd = request.agent.cwd;
      if (name === "read") {
        const text = await readFile(guardedPath(cwd, params?.path), "utf8");
        const lines = text.split("\n");
        const start = Math.max(0, Number(params?.offset ?? 1) - 1);
        const end = params?.limit ? start + Math.max(0, Number(params.limit)) : lines.length;
        return toolText(lines.slice(start, end).join("\n"), { lines: lines.length });
      }
      if (name === "write") {
        const file = guardedPath(cwd, params?.path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, String(params?.content ?? ""));
        return toolText(`Wrote ${params?.path ?? file}`, { path: file });
      }
      if (name === "edit") {
        const file = guardedPath(cwd, params?.path);
        let text = await readFile(file, "utf8");
        for (const edit of Array.isArray(params?.edits) ? params.edits : []) {
          const oldText = String(edit?.oldText ?? "");
          const newText = String(edit?.newText ?? "");
          if (!oldText || text.split(oldText).length !== 2) throw new Error(`edit oldText must match exactly once in ${params?.path ?? file}`);
          text = text.replace(oldText, newText);
        }
        await writeFile(file, text);
        return toolText(`Edited ${params?.path ?? file}`, { path: file });
      }
      if (name === "ls") {
        const entries = await readdir(guardedPath(cwd, params?.path), { withFileTypes: true });
        return toolText(entries.slice(0, 200).map(entry => `${entry.isDirectory() ? "d" : "f"} ${entry.name}`).join("\n"), { entries: entries.length });
      }
      if (name === "grep") {
        const file = guardedPath(cwd, params?.path ?? ".");
        const query = String(params?.query ?? "");
        const text = await readFile(file, "utf8");
        const matches = text.split("\n").map((line, i) => ({ line: i + 1, text: line })).filter(row => !query || row.text.includes(query)).slice(0, 100);
        return toolText(matches.map(row => `${row.line}:${row.text}`).join("\n"), { matches: matches.length });
      }
      if (name === "find") {
        const entries = await readdir(guardedPath(cwd, params?.path ?? "."), { withFileTypes: true });
        const query = String(params?.query ?? "").toLowerCase();
        const matches = entries.map(entry => entry.name).filter(entry => !query || entry.toLowerCase().includes(query)).slice(0, 200);
        return toolText(matches.join("\n"), { matches: matches.length });
      }
      return toolText(`${name} completed`, {});
    }
  }));
}
function assertExposableToolNames(names: string[]): void {
  const recursive = names.filter(isRecursiveOrchestrationTool);
  if (recursive.length) throw new Error(`PAM SDK dispatch cannot expose recursive orchestration tool(s): ${recursive.sort().join(", ")}`);
  const unknown = names.filter(name => !BUILTIN_TOOL_NAMES.has(name) && !PAM_CUSTOM_TOOL_NAMES.has(name));
  if (unknown.length) throw new Error(`PAM SDK dispatch cannot expose unknown policy tool(s): ${unknown.sort().join(", ")}`);
}
function createSdkTools(_sdk: any, _cwd: string, policy?: EffectivePolicy, finalOutputConfig?: StructuredOutputConfig): string[] | undefined {
  const selected = selectedToolNames(policy);
  assertExposableToolNames(selected);
  const names = selected.filter(name => BUILTIN_TOOL_NAMES.has(name) || PAM_CUSTOM_TOOL_NAMES.has(name));
  if (finalOutputConfig) names.push(PAM_FINAL_OUTPUT_TOOL);
  return [...new Set(names)].sort();
}
function customToolNames(policy: EffectivePolicy | undefined, finalOutputConfig: StructuredOutputConfig | undefined): string[] {
  const selected = selectedToolNames(policy);
  assertExposableToolNames(selected);
  const names = selected.filter(name => PAM_CUSTOM_TOOL_NAMES.has(name));
  if (finalOutputConfig) names.push(PAM_FINAL_OUTPUT_TOOL);
  return [...new Set(names)].sort();
}
function missingFinalOutputRepairPrompt(assistantText: string): string {
  const previous = assistantText.trim().slice(-4000);
  return [
    `You did not call ${PAM_FINAL_OUTPUT_TOOL}. Your next response must call ${PAM_FINAL_OUTPUT_TOOL} with the final structured result that matches its schema.`,
    "Do not answer in prose. Do not explain the correction. Only call the final-output tool.",
    previous ? `Previous assistant text to convert:\n${previous}` : undefined
  ].filter(Boolean).join("\n\n");
}
function emitDispatchProgress(request: SdkDispatchRequest, raw: unknown, normalized: Json | undefined, eventCount: number, textLength: number): void {
  if (!request.onEvent) return;
  try {
    request.onEvent({ raw, normalized, eventCount, textLength, timestamp: typeof (raw as any)?.timestamp === "string" ? (raw as any).timestamp : new Date().toISOString() });
  } catch {
    // UI/progress callbacks must not affect agent execution.
  }
}

function pamSessionLinks(input: { runId?: string; taskId?: string; agentId?: string; invocationId?: string }): PiSessionLink[] {
  const links: PiSessionLink[] = [];
  if (input.agentId) links.push({ relation: "owned-by", target: `pam:agent:${input.agentId}` });
  if (input.runId) links.push({ relation: "created-for", target: `pam:run:${input.runId}` });
  if (input.taskId) links.push({ relation: "created-for", target: `pam:task:${input.taskId}` });
  if (input.invocationId) links.push({ relation: "created-for", target: `pam:invocation:${input.invocationId}` });
  return links;
}

function summarizeSessionIndexRecord(record: PiSessionIndexRecord | undefined): Json | undefined {
  if (!record) return undefined;
  return {
    sessionFile: record.sessionFile,
    realSessionFile: record.realSessionFile,
    sessionId: record.sessionId,
    cwd: record.cwd,
    namespace: record.namespace,
    ownerKind: record.ownerKind,
    ownerId: record.ownerId,
    purpose: record.purpose,
    labels: record.labels,
    status: record.status,
    indexedAt: record.indexedAt,
    warnings: record.warnings,
  } as Json;
}

async function registerPamSdkSession(request: SdkDispatchRequest, sessionManager: any, session: any): Promise<{ record?: PiSessionIndexRecord; activity: Json }> {
  try {
    const record = await registerSessionManager({
      getSessionFile: () => session?.sessionFile ?? sessionManager?.getSessionFile?.(),
      getSessionId: () => session?.sessionId ?? sessionManager?.getSessionId?.(),
      getSessionDir: () => sessionManager?.getSessionDir?.(),
      getCwd: () => request.agent.cwd,
    }, {
      namespace: "pam",
      ownerKind: "agent",
      ownerId: request.agent.agentId,
      purpose: request.agent.role || "worker",
      labels: {
        runId: request.task.runId,
        taskId: request.task.taskId,
        agentId: request.agent.agentId,
        agentRole: request.agent.role,
        ...(request.invocationId ? { invocationId: request.invocationId } : {}),
        attempt: String(request.attempt),
        dispatchBackend: "sdk",
        binding: request.agent.session.sessionPath ? "opened" : "created",
      },
      links: pamSessionLinks({ runId: request.task.runId, taskId: request.task.taskId, agentId: request.agent.agentId, invocationId: request.invocationId }),
    });
    return { record, activity: { type: "pam.pi_session_index.registered", record: summarizeSessionIndexRecord(record) } as Json };
  } catch (error) {
    return { activity: { type: "pam.pi_session_index.registration_failed", error: error instanceof Error ? error.message : String(error) } as Json };
  }
}

function structuredOutputDiagnostic(args: { enabled: boolean; sdkTools?: string[]; customToolNames?: string[]; finalPayloadCount: number; eventCount: number; timedOut?: boolean; error?: string }): Json {
  const builtinSdkTools = (args.sdkTools ?? []).filter(name => BUILTIN_TOOL_NAMES.has(name));
  return {
    type: "pam.structured_output.diagnostic",
    enabled: args.enabled,
    sdkTools: builtinSdkTools,
    enabledToolNames: args.sdkTools ?? [],
    customToolNames: args.customToolNames ?? [],
    finalOutputToolRegistered: Boolean(args.customToolNames?.includes(PAM_FINAL_OUTPUT_TOOL)),
    finalOutputPayloadCount: args.finalPayloadCount,
    eventCount: args.eventCount,
    timedOut: Boolean(args.timedOut),
    error: args.error
  } as Json;
}

function createPamCustomTools(sdk: any, request: SdkDispatchRequest, finalOutputConfig: StructuredOutputConfig | undefined, payloads: unknown[], policyDenials: PamPolicyDecision[]): unknown[] | undefined {
  const defineTool = sdk.defineTool;
  const policy = request.effectivePolicy;
  if (typeof defineTool !== "function") {
    if (finalOutputConfig || selectedToolNames(policy).some(name => PAM_CUSTOM_TOOL_NAMES.has(name) || GUARDED_FILESYSTEM_TOOLS.has(name))) throw new Error("Pi SDK defineTool export is unavailable for PAM custom tools");
    return undefined;
  }
  const names = selectedToolNames(policy);
  assertExposableToolNames(names);
  const tools: unknown[] = [...createPolicyGuardedBuiltinTools(sdk, request, policyDenials)];
  if (names.includes("pam_session_search")) tools.push(defineTool({
    name: "pam_session_search",
    label: "PAM Session Search",
    description: "Schema-aware bounded Pi session JSONL search for session-librarian evidence gathering.",
    parameters: { type: "object", required: ["query"], properties: { query: { type: "string" }, root: { type: "string" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" }, maxFiles: { type: "number" }, maxBytesPerFile: { type: "number" }, eventTypes: { type: "array", items: { type: "string" } }, roles: { type: "array", items: { type: "string" } }, toolNames: { type: "array", items: { type: "string" } }, cwdHint: { type: "string" } } },
    async execute(_toolCallId: string, params: unknown) { const result = await searchSessions(params as any); return { content: [{ type: "text", text: result.results.length ? result.results.map((m, i) => `${i + 1}. score=${m.score} ${m.path}:${m.line}\nL${m.line}: ${m.snippet}`).join("\n\n") : "No matching session events found." }], details: result }; }
  }));
  if (names.includes("pam_session_excerpt")) tools.push(defineTool({
    name: "pam_session_excerpt",
    label: "PAM Session Excerpt",
    description: "Read a small redacted window around a line in an allowed Pi session JSONL file.",
    parameters: { type: "object", required: ["path", "aroundLine"], properties: { path: { type: "string" }, aroundLine: { type: "number" }, contextLines: { type: "number" }, maxBytes: { type: "number" } } },
    async execute(_toolCallId: string, params: unknown) { const result = await sessionExcerpt(params as any); return { content: [{ type: "text", text: result.snippets.length ? result.snippets.map((s: any) => `L${s.line}: ${s.snippet}`).join("\n") : "No excerpt available." }], details: result }; }
  }));
  if (names.includes("pam_ref_read")) tools.push(defineTool({
    name: "pam_ref_read", label: "PAM Reference Read", description: "Read structured FileReference objects with optional line ranges.",
    parameters: { type: "object", properties: { ref: {}, refs: { type: "array", items: {} }, cwd: { type: "string" }, maxBytesPerRef: { type: "number" } } },
    async execute(_toolCallId: string, params: unknown) { const result = await readStructuredReferences(params as any); return { content: [{ type: "text", text: result.reads.map(r => [`${r.ref.id ? `${r.ref.id} ` : ""}${r.ref.path}${r.startLine ? `:${r.startLine}-${r.endLine}` : ""}`, r.content ?? r.issues.map(i => i.message).join("; ")].join("\n")).join("\n\n") || "No references read." }], details: result }; }
  }));
  if (names.includes("pam_ref_validate")) tools.push(defineTool({
    name: "pam_ref_validate", label: "PAM Reference Validate", description: "Validate structured artifact file references and ID cross-links.",
    parameters: { type: "object", required: ["artifact"], properties: { artifact: {}, cwd: { type: "string" }, checkPaths: { type: "boolean" }, checkLinks: { type: "boolean" } } },
    async execute(_toolCallId: string, params: unknown) { const result = await validateStructuredArtifact(params as any); return { content: [{ type: "text", text: result.ok ? `Structured artifact references valid (${result.references.length} refs, ${result.ids.length} ids).` : `Structured artifact reference validation failed:\n${result.issues.map(i => `${i.severity} ${i.code}${i.path ? ` ${i.path}` : ""}: ${i.message}`).join("\n")}` }], details: result }; }
  }));
  if (names.includes("pam_artifact_query")) tools.push(defineTool({
    name: "pam_artifact_query", label: "PAM Artifact Query", description: "Find records by stable ID inside a structured PAM artifact.",
    parameters: { type: "object", required: ["artifact", "id"], properties: { artifact: {}, id: { type: "string" } } },
    async execute(_toolCallId: string, params: unknown) { const result = queryStructuredArtifact(params as any); return { content: [{ type: "text", text: result.found.length ? JSON.stringify(result.found, null, 2) : `No item found for id ${(params as any).id}` }], details: result }; }
  }));
  if (finalOutputConfig) tools.push(finalOutputTool(sdk, finalOutputConfig, payloads));
  return tools.length ? tools : undefined;
}

async function importPiSdk(): Promise<any> {
  try { return await import("@earendil-works/pi-coding-agent"); }
  catch (error) {
    try { return await import("/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js"); }
    catch { throw error; }
  }
}

export async function smokeTestPiSdkAdapter(): Promise<{ ok: boolean; exports: string[]; sessionManagerAvailable: boolean; createAgentSessionAvailable: boolean; blocker?: string }> {
  try {
    const sdk = await importPiSdk();
    const exports = Object.keys(sdk).sort();
    const createAgentSessionAvailable = typeof (sdk as any).createAgentSession === "function";
    const sessionManagerAvailable = !!(sdk as any).SessionManager;
    return { ok: createAgentSessionAvailable, exports, sessionManagerAvailable, createAgentSessionAvailable, blocker: createAgentSessionAvailable ? undefined : "Pi SDK createAgentSession export is unavailable" };
  } catch (error) {
    return { ok: false, exports: [], sessionManagerAvailable: false, createAgentSessionAvailable: false, blocker: error instanceof Error ? error.message : String(error) };
  }
}

async function fakeSdkDispatch(request: SdkDispatchRequest): Promise<SdkDispatchResult> {
  const indexed = request.agent.session.sessionPath
    ? await registerPamSdkSession(request, {
        getSessionFile: () => request.agent.session.sessionPath,
        getSessionId: () => request.agent.session.sessionId,
        getSessionDir: () => request.agent.session.sessionRoot,
        getCwd: () => request.agent.cwd,
      }, { sessionFile: request.agent.session.sessionPath, sessionId: request.agent.session.sessionId })
    : undefined;
  const sessionIndex = summarizeSessionIndexRecord(indexed?.record);
  if ((request.timeoutMs ?? 600000) <= 1) return { stdout: "", stderr: "SDK dispatch timeout", exitCode: null, timedOut: true, sessionId: request.agent.session.sessionId, sessionPath: request.agent.session.sessionPath, sessionRoot: request.agent.session.sessionRoot, bindingStatus: request.agent.session.bindingStatus === "missing" ? "failed" : request.agent.session.bindingStatus, activities: [indexed?.activity].filter(Boolean) as Json[], sessionIndex, structuredOutput: request.structuredOutput ? { payloads: [], timedOut: true } : undefined, eventCount: 0, backend: "sdk" };
  const fakePayload = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON ? JSON.parse(process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON) : undefined;
  const fakeRepair = process.env.PAM_FAKE_STRUCTURED_OUTPUT_REPAIR_JSON ? JSON.parse(process.env.PAM_FAKE_STRUCTURED_OUTPUT_REPAIR_JSON) : undefined;
  const fakeMode = process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE;
  const fakeAssistantText = process.env.PAM_FAKE_STRUCTURED_OUTPUT_ASSISTANT_TEXT;
  const fakeRepairedMissingTool = fakeMode === "missing" && fakeRepair !== undefined && (request.structuredOutput?.maxRepairAttempts ?? 1) > 0;
  const fakePayloads = fakeRepairedMissingTool ? [fakeRepair] : fakeMode === "missing" ? [] : fakeMode === "multiple" ? [fakePayload ?? {}, fakePayload ?? {}] : fakePayload !== undefined ? [fakePayload] : [];
  const structuredOutput = request.structuredOutput ? { payloads: fakePayloads, repairPayload: fakeMode === "missing" ? undefined : fakeRepair, textAfterFinalOutput: fakeMode === "text_after", assistantText: fakeAssistantText, repairAttempts: fakeRepairedMissingTool ? 1 : 0 } : undefined;
  const summary = {
    type: "pam.fake_sdk_dispatch",
    taskId: request.task.taskId,
    agentId: request.agent.agentId,
    runId: request.task.runId,
    cwd: request.agent.cwd,
    model: request.agent.model,
    promptSha256: hash(request.prompt),
    attachmentCount: request.attachmentLinks?.length ?? 0,
    toolNames: selectedToolNames(request.effectivePolicy),
    policyId: request.effectivePolicy?.policyId
  };
  const sdkTools = createSdkTools(undefined, request.agent.cwd, request.effectivePolicy, request.structuredOutput);
  const customNames = customToolNames(request.effectivePolicy, request.structuredOutput);
  const finalResponse = fakeAssistantText ?? JSON.stringify(summary);
  if (structuredOutput && structuredOutput.assistantText === undefined) structuredOutput.assistantText = finalResponse;
  const fakeEvent = { type: "pam.fake_sdk_dispatch", status: "running", taskId: request.task.taskId, agentId: request.agent.agentId };
  emitDispatchProgress(request, fakeEvent, fakeEvent as Json, 1, 0);
  return { stdout: `${finalResponse}\n`, stderr: "", exitCode: 0, sessionId: request.agent.session.sessionId, sessionPath: request.agent.session.sessionPath, sessionRoot: request.agent.session.sessionRoot, bindingStatus: request.agent.session.bindingStatus === "missing" ? "sdk-created" : request.agent.session.bindingStatus, finalResponse, activities: [indexed?.activity, { type: "fake_sdk_dispatch", taskId: request.task.taskId, agentId: request.agent.agentId, toolNames: summary.toolNames, policyId: summary.policyId, finalOutputTool: request.structuredOutput ? PAM_FINAL_OUTPUT_TOOL : undefined, structuredOutput }, structuredOutputDiagnostic({ enabled: Boolean(request.structuredOutput), sdkTools, customToolNames: customNames, finalPayloadCount: structuredOutput?.payloads.length ?? 0, eventCount: 1 })].filter(Boolean) as Json[], sessionIndex, structuredOutput, eventCount: 1, backend: "sdk" };
}

export async function dispatchTaskWithSdk(request: SdkDispatchRequest): Promise<SdkDispatchResult> {
  if (process.env.PAM_FAKE_SDK_DISPATCH === "1") return fakeSdkDispatch(request);
  const events: unknown[] = [];
  let text = "";
  let stderr = "";
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let session: any;
  let sessionIndex: Json | undefined;
  let sessionIndexActivity: Json | undefined;
  let resourceDiagnostics: Json[] = [];
  let modelDiagnostic: Json | undefined;
  let repairAttempts = 0;
  const finalPayloads: unknown[] = [];
  try {
    const sdk = await importPiSdk();
    const createAgentSession = (sdk as any).createAgentSession;
    const SessionManager = (sdk as any).SessionManager;
    if (typeof createAgentSession !== "function") throw new Error("Pi SDK createAgentSession export is unavailable");
    const extensionPaths = explicitSdkExtensionPaths(request);
    const isolated = makeIsolatedSdkServices(sdk, request, extensionPaths);
    resourceDiagnostics = isolated.diagnostics;
    if (isolated.options.resourceLoader && typeof (isolated.options.resourceLoader as any).reload === "function") await (isolated.options.resourceLoader as any).reload();
    const sessionManager = request.agent.session.sessionPath && SessionManager?.open ? SessionManager.open(request.agent.session.sessionPath) : SessionManager?.create ? SessionManager.create(request.agent.cwd, isolated.sessionDir) : SessionManager?.inMemory?.(request.agent.cwd);
    const tools = createSdkTools(sdk, request.agent.cwd, request.effectivePolicy, request.structuredOutput);
    const customNames = customToolNames(request.effectivePolicy, request.structuredOutput);
    const policyDenials: PamPolicyDecision[] = [];
    const customTools = createPamCustomTools(sdk, request, request.structuredOutput, finalPayloads, policyDenials);
    const baseOptions: Record<string, unknown> = { cwd: request.agent.cwd, sessionManager, ...isolated.options, tools, customTools };
    const preModel = resolveSdkModel(isolated.modelRegistry, request.agent.model);
    if (preModel.model) baseOptions.model = preModel.model;
    const created = await createAgentSession(baseOptions);
    session = created.session;
    const activeRegistry = isolated.modelRegistry ?? (created as any).modelRegistry ?? (baseOptions as any).modelRegistry;
    const modelConfig = resolveSdkModel(activeRegistry, request.agent.model);
    modelDiagnostic = modelConfig.diagnostic;
    if (request.agent.model && !modelConfig.model) throw new Error(`PAM SDK requested model ${request.agent.model} is unavailable`);
    if (modelConfig.model && typeof session.setModel === "function") await session.setModel(modelConfig.model);
    const indexed = await registerPamSdkSession(request, sessionManager, session);
    sessionIndex = summarizeSessionIndexRecord(indexed.record);
    sessionIndexActivity = indexed.activity;
    const unsubscribe = typeof session.subscribe === "function" ? session.subscribe((event: any) => {
      events.push(event);
      if (event?.type === "message_update" && event?.assistantMessageEvent?.type === "text_delta") text += String(event.assistantMessageEvent.delta ?? "");
      emitDispatchProgress(request, event, normalizeSdkEvent(event), events.length, text.length);
    }) : undefined;
    const promptWithTimeout = async (prompt: string, source: string) => {
      try {
        await Promise.race([
          session.prompt(prompt, { source } as any),
          new Promise((_, reject) => { timer = setTimeout(() => { timedOut = true; reject(new Error("SDK dispatch timeout")); }, request.timeoutMs ?? 600000); })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        timer = undefined;
      }
    };
    try {
      await promptWithTimeout(request.structuredOutput ? `${request.prompt}\n\n${structuredOutputInstructions()}` : request.prompt, "pam-sdk-dispatch");
      if (request.structuredOutput && !timedOut && finalPayloads.length === 0 && (request.structuredOutput.maxRepairAttempts ?? 1) > 0) {
        repairAttempts = 1;
        await promptWithTimeout(missingFinalOutputRepairPrompt(text), "pam-sdk-dispatch-repair");
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    }
    const policyBlocked = policyDenials.length > 0;
    const policyStderr = policyBlocked ? `PAM policy blocked ${policyDenials.length} tool call(s): ${policyDenials.map(decision => `${decision.toolName ?? "tool"}/${decision.ruleId}`).join(", ")}` : stderr;
    return { stdout: text || events.map(e => JSON.stringify(e)).join("\n"), stderr: policyStderr, exitCode: policyBlocked ? 1 : 0, timedOut, sessionId: session.sessionId ?? request.agent.session.sessionId, sessionPath: session.sessionFile ?? request.agent.session.sessionPath, sessionRoot: request.agent.cwd, bindingStatus: request.agent.session.sessionPath ? "sdk-bound" : "sdk-created", finalResponse: text, usage: extractUsage(events), activities: [sessionIndexActivity, ...resourceDiagnostics, modelDiagnostic, ...policyDenials.map(decision => ({ type: "policy.decision", allowed: decision.allowed, ruleId: decision.ruleId, toolName: decision.toolName, reason: decision.reason, evidence: decision.evidence } as Json)), ...events.map(normalizeSdkEvent).filter(Boolean), structuredOutputDiagnostic({ enabled: Boolean(request.structuredOutput), sdkTools: tools, customToolNames: customNames, finalPayloadCount: finalPayloads.length, eventCount: events.length, timedOut, error: policyBlocked ? policyStderr : undefined })].filter(Boolean) as Json[], structuredOutput: request.structuredOutput ? { payloads: finalPayloads, timedOut, assistantText: text, repairAttempts } : undefined, sessionIndex, eventCount: events.length, backend: "sdk" };
  } catch (error) {
    stderr = error instanceof Error ? error.message : String(error);
    const tools = createSdkTools(undefined, request.agent.cwd, request.effectivePolicy, request.structuredOutput);
    const customNames = customToolNames(request.effectivePolicy, request.structuredOutput);
    return { stdout: text, stderr, exitCode: timedOut ? null : 1, timedOut, sessionId: session?.sessionId ?? request.agent.session.sessionId, sessionPath: session?.sessionFile ?? request.agent.session.sessionPath, sessionRoot: request.agent.cwd, bindingStatus: "failed", finalResponse: text, usage: extractUsage(events), activities: [sessionIndexActivity, ...resourceDiagnostics, modelDiagnostic, ...events.map(normalizeSdkEvent).filter(Boolean), structuredOutputDiagnostic({ enabled: Boolean(request.structuredOutput), sdkTools: tools, customToolNames: customNames, finalPayloadCount: finalPayloads.length, eventCount: events.length, timedOut, error: stderr })].filter(Boolean) as Json[], structuredOutput: request.structuredOutput ? { payloads: finalPayloads, timedOut, assistantText: text, repairAttempts } : undefined, sessionIndex, eventCount: events.length, backend: "sdk" };
  } finally {
    try { session?.dispose?.(); } catch {}
  }
}
