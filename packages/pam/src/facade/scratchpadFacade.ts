import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { buildPamScratchpadPreview, createScratchpadSnapshot, PAM_SCRATCHPAD_CONTRACT_VERSION, renderScratchpadText, runPamScratchpad, type PamScratchpadProgressEvent } from "../scratchpad";
import { executionLogForContext, runEvidenceService, type ServiceContext } from "../services";
import { compactIssue, compactNextSteps, compactPreview } from "./contracts";
import type { PamFacadeToolResult, PamScratchpadParams } from "./types";

type ScratchpadAction = PamScratchpadParams["action"];
type ScratchpadFacadeUpdate = (result: PamFacadeToolResult) => void;

const TERMINAL_PROGRAM_EVENTS = new Set(["pam.program_run.completed", "pam.program_run.failed", "pam.program_run.cancelled"]);

type ScratchpadSourceResolution = { source: string; sourcePath?: string } | { error: string; sourcePath?: string };

function scratchpadSourcePath(ctx: ServiceContext, sourcePath: string): string {
  return isAbsolute(sourcePath) ? sourcePath : resolve(ctx.store.cwd, sourcePath);
}

async function resolveScratchpadSource(ctx: ServiceContext, params: Extract<PamScratchpadParams, { action: "preview" | "run" }>): Promise<ScratchpadSourceResolution> {
  if (typeof params.source === "string" && params.source.trim()) return { source: params.source, sourcePath: params.sourcePath ? scratchpadSourcePath(ctx, params.sourcePath) : undefined };
  if (!params.sourcePath) return { error: "pam_scratchpad preview/run requires either source or sourcePath." };
  const path = scratchpadSourcePath(ctx, params.sourcePath);
  try {
    return { source: await readFile(path, "utf8"), sourcePath: path };
  } catch (error) {
    return { error: `Could not read scratchpad sourcePath ${path}: ${error instanceof Error ? error.message : String(error)}`, sourcePath: path };
  }
}

function sourceErrorPreview(message: string) {
  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    ok: false,
    sourceHash: "",
    operations: [],
    agents: [],
    inlineAgents: [],
    missingAgents: [],
    policies: [],
    labels: [],
    flowShape: [],
    warnings: [],
    validation: { ok: false, sourceHash: "", diagnostics: [{ severity: "error", code: "scratchpad-source", message }] }
  };
}

function sourceErrorResult(action: "preview" | "run", message: string, sourcePath?: string): Record<string, unknown> {
  const preview = sourceErrorPreview(message);
  if (action === "preview") return { ...preview, sourcePath };
  return { contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION, status: "failed", sourceHash: "", sourcePath, preview, observationRefs: [], evidenceRefs: [], childInvocationRefs: [], inlineAgentRefs: [], phases: [], logs: [], error: message };
}

function previewValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[MaxDepth]";
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 20).map(item => previewValue(item, depth + 1));
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key === "raw") continue;
    if (count++ >= 30) { out.__truncatedKeys = true; break; }
    out[key] = previewValue(item, depth + 1);
  }
  return out;
}

function outputPreview(result: any, maxChars = 2_000): string | undefined {
  return result?.output === undefined ? undefined : compactPreview(previewValue(result.output), maxChars);
}

function payload(event: any): Record<string, unknown> {
  return event?.payload && typeof event.payload === "object" && !Array.isArray(event.payload) ? event.payload as Record<string, unknown> : {};
}

function eventStatus(event: any): string {
  const data = payload(event);
  if (typeof data.status === "string") return data.status;
  const output = data.output;
  if (output && typeof output === "object" && !Array.isArray(output) && typeof (output as any).status === "string") return (output as any).status;
  if (event?.eventType === "pam.program_run.completed") return "succeeded";
  if (event?.eventType === "pam.program_run.cancelled") return "cancelled";
  return event?.eventType === "pam.program_run.failed" ? "failed" : "unknown";
}

function eventOutput(event: any): unknown {
  const data = payload(event);
  if (event?.eventType === "pam.program_run.completed") {
    const output = data.output;
    if (output && typeof output === "object" && !Array.isArray(output) && "value" in output) return (output as any).value;
    return output;
  }
  return data.output;
}

function eventSourceHash(event: any): string | undefined {
  const input = payload(event).input;
  return input && typeof input === "object" && !Array.isArray(input) && typeof (input as any).sourceHash === "string" ? (input as any).sourceHash : undefined;
}

function eventResultRef(event: any): string | undefined {
  const value = payload(event).resultRef;
  return typeof value === "string" && value ? value : undefined;
}

async function readScratchpadResult(path: string | undefined): Promise<Record<string, unknown> | undefined> {
  if (!path) return undefined;
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return ["string", "number", "boolean"].includes(typeof value) ? String(value) : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(item => {
    const text = stringValue(item);
    return text ? [text] : [];
  }) : [];
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function metadata(event: any): Record<string, unknown> {
  const value = payload(event).metadata;
  return isRecord(value) ? value : {};
}

function scratchpadMetadata(event: any): Record<string, unknown> | undefined {
  const value = metadata(event).pamScratchpad;
  return isRecord(value) ? value : undefined;
}

function observationRef(event: any): string | undefined {
  const id = stringValue(payload(event).observationId);
  return id ? `observation:${id}` : undefined;
}

function eventRefs(event: any): string[] {
  return stringArray(payload(event).refs);
}

function refId(refs: string[], prefix: string): string | undefined {
  const ref = refs.find(value => value.startsWith(prefix));
  return ref ? ref.slice(prefix.length) : undefined;
}

function metadataWithoutScratchpad(source: Record<string, unknown>): Record<string, unknown> | undefined {
  const { pamScratchpad: _pamScratchpad, ...rest } = source;
  return Object.keys(rest).length ? rest : undefined;
}

function mergeDefined(base: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> {
  const out = { ...base };
  for (const [key, value] of Object.entries(next)) if (value !== undefined && value !== null && value !== "") out[key] = value;
  return out;
}

function normalizedChildRef(ref: Record<string, unknown>, fallbackIndex: number): Record<string, unknown> | undefined {
  const invocationId = stringValue(ref.invocationId) ?? stringValue(ref.id);
  const agentId = stringValue(ref.agentId) ?? stringValue(ref.agent) ?? stringValue(ref.target) ?? (invocationId ? "unknown" : undefined);
  if (!agentId && !invocationId) return undefined;
  return {
    ...ref,
    agentId: agentId ?? `child-${fallbackIndex + 1}`,
    invocationId,
    status: stringValue(ref.status) ?? "unknown",
    runId: stringValue(ref.runId),
    taskId: stringValue(ref.taskId),
    label: stringValue(ref.label),
    phase: stringValue(ref.phase),
    policy: stringValue(ref.policy)
  };
}

function mergeChildRefs(...groups: Array<Record<string, unknown>[]>): Record<string, unknown>[] {
  const merged = new Map<string, Record<string, unknown>>();
  let fallback = 0;
  for (const group of groups) {
    for (const ref of group) {
      const normalized = normalizedChildRef(ref, fallback++);
      if (!normalized) continue;
      const key = stringValue(normalized.invocationId) ?? `${stringValue(normalized.agentId) ?? "child"}:${fallback}`;
      merged.set(key, mergeDefined(merged.get(key) ?? {}, normalized));
    }
  }
  return [...merged.values()];
}

function reconstructScratchpadState(events: any[]): Record<string, unknown> {
  const phases: Record<string, unknown>[] = [];
  const logs: Record<string, unknown>[] = [];
  const inlineAgentRefs: Record<string, unknown>[] = [];
  const childInvocationRefs: Record<string, unknown>[] = [];
  const observationRefs: string[] = [];
  const evidenceRefs = new Set<string>();

  for (const event of events) {
    if (event?.eventType !== "pam.observation.created") continue;
    const scratchpad = scratchpadMetadata(event);
    if (!scratchpad) continue;
    const data = payload(event);
    const meta = metadata(event);
    const refs = eventRefs(event);
    const ref = observationRef(event);
    if (ref) observationRefs.push(ref);
    for (const value of refs) evidenceRefs.add(value);

    const kind = stringValue(scratchpad.kind);
    const phase = stringValue(scratchpad.phase);
    const summary = stringValue(data.summary);
    if (kind === "phase" && summary) {
      phases.push({ title: summary, status: stringValue(data.status), observationRef: ref, metadata: metadataWithoutScratchpad(meta) });
      continue;
    }
    if (kind === "log" && summary) {
      logs.push({ message: summary, phase, observationRef: ref, metadata: metadataWithoutScratchpad(meta) });
      continue;
    }
    if (kind === "defineAgent") {
      const localId = stringValue(meta.localId) ?? stringValue(scratchpad.agentId);
      if (localId) inlineAgentRefs.push({ localId, agentId: stringValue(meta.durableAgentId) ?? refId(refs, "agent:"), policy: stringValue(meta.policy), model: stringValue(meta.model), observationRef: ref });
      if (ref) evidenceRefs.add(ref);
      continue;
    }
    if (kind === "agent") {
      const invocationId = stringArray(data.childInvocationIds)[0] ?? refId(refs, "invocation:");
      if (invocationId) childInvocationRefs.push({
        agentId: stringValue(scratchpad.agentId) ?? stringValue(meta.agentId) ?? "unknown",
        label: stringValue(scratchpad.label) ?? stringValue(meta.label),
        status: stringValue(meta.status) ?? (stringValue(data.status) === "ok" ? "succeeded" : stringValue(data.status)) ?? "unknown",
        invocationId,
        runId: refId(refs, "run:"),
        taskId: refId(refs, "task:"),
        phase,
        policy: stringValue(meta.policy),
        worktreeScope: isRecord(meta.worktreeScope) ? meta.worktreeScope : undefined,
        observationRef: ref
      });
      if (ref) evidenceRefs.add(ref);
      continue;
    }
    if (kind === "evidence" || kind === "pipeline" || kind === "handoffWarning") {
      if (ref) evidenceRefs.add(ref);
    }
  }

  return { phases, logs, inlineAgentRefs, childInvocationRefs, observationRefs, evidenceRefs: [...evidenceRefs] };
}

function storedPreview(storedResult: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  return isRecord(storedResult?.preview) ? storedResult.preview as Record<string, unknown> : undefined;
}

async function showPamScratchpad(ctx: ServiceContext, programRunId: string, maxBytes = 4_000): Promise<Record<string, unknown>> {
  const events = await executionLogForContext(ctx).read({ eventTypePrefix: "pam.", programRunId, branch: ctx.branch ?? "active" });
  const started = events.find(event => event.eventType === "pam.program_run.started");
  const terminalEvents = events.filter(event => TERMINAL_PROGRAM_EVENTS.has(String(event.eventType)));
  const terminal = terminalEvents.at(-1);
  const resultRef = terminal ? eventResultRef(terminal) : undefined;
  const storedResult = await readScratchpadResult(resultRef);
  const output = storedResult && "output" in storedResult ? storedResult.output : terminal ? eventOutput(terminal) : undefined;
  const evidence = await runEvidenceService(ctx, { programRunId, limit: 50 });
  const reconstructed = reconstructScratchpadState(events);
  const storedChildRefs = recordArray(storedResult?.childInvocationRefs);
  const storedPhaseRefs = recordArray(storedResult?.phases);
  const storedLogRefs = recordArray(storedResult?.logs);
  const storedInlineRefs = recordArray(storedResult?.inlineAgentRefs);
  const storedObservationRefs = stringArray(storedResult?.observationRefs);
  const storedEvidenceRefs = stringArray(storedResult?.evidenceRefs);
  const issues = [...evidence.issues];
  if (!events.length && !issues.some(issue => issue.code === "target-not-found")) issues.push({ severity: "error" as const, code: "target-not-found", message: `No scratchpad ProgramRun events found for ${programRunId}.` });
  else if (!terminal) issues.push({ severity: "warning" as const, code: "program-run-not-terminal", message: `Scratchpad ProgramRun ${programRunId} has no terminal event yet.` });
  return {
    contractVersion: PAM_SCRATCHPAD_CONTRACT_VERSION,
    show: true,
    status: terminal ? eventStatus(terminal) : stringValue(storedResult?.status) ?? (events.length ? "running" : "missing"),
    programRunId,
    sourceHash: stringValue(storedResult?.sourceHash) ?? (started ? eventSourceHash(started) : undefined),
    preview: storedPreview(storedResult),
    output,
    resultRef,
    finalOutputPreview: output === undefined ? undefined : compactPreview(previewValue(output), maxBytes),
    phases: storedPhaseRefs.length ? storedPhaseRefs : recordArray(reconstructed.phases),
    logs: storedLogRefs.length ? storedLogRefs : recordArray(reconstructed.logs),
    inlineAgentRefs: storedInlineRefs.length ? storedInlineRefs : recordArray(reconstructed.inlineAgentRefs),
    observationRefs: storedObservationRefs.length ? storedObservationRefs : stringArray(reconstructed.observationRefs),
    evidenceRefs: storedEvidenceRefs.length ? storedEvidenceRefs : stringArray(reconstructed.evidenceRefs),
    eventRefs: events.slice(-50).map(event => ({ kind: "event", id: event.eventId, eventId: event.eventId, eventType: event.eventType, timestamp: event.timestamp, source: "executionLog" })),
    terminalEventRef: terminal ? { kind: "event", id: terminal.eventId, eventId: terminal.eventId, eventType: terminal.eventType, timestamp: terminal.timestamp, source: "executionLog" } : undefined,
    invocationRefs: evidence.invocationRefs,
    childInvocationRefs: mergeChildRefs(recordArray(evidence.childInvocationRefs), recordArray(reconstructed.childInvocationRefs), storedChildRefs),
    manifestRefs: evidence.manifestRefs,
    sessionRefs: evidence.sessionRefs,
    processLogRefs: evidence.processLogRefs,
    policyRefs: evidence.policyRefs,
    finalOutputRefs: evidence.finalOutputRefs,
    artifactRefs: evidence.artifactRefs,
    counts: { ...evidence.counts, events: events.length, terminalEvents: terminalEvents.length },
    issues
  };
}

function defaultNext(details: any, action: ScratchpadAction) {
  if (Array.isArray(details.next)) return details.next;
  if (action === "preview" && details.ok) return [{ tool: "pam_scratchpad", action: "run", description: "Run this reviewed scratchpad, preferably with the returned sourceHash as previewHash." }];
  const next = [];
  if (action === "run" && details.programRunId) next.push({ tool: "pam_scratchpad", action: "show", id: details.programRunId, description: "Show the scratchpad ProgramRun terminal output preview and refs." });
  if ((action === "run" || action === "show") && details.programRunId) next.push({ tool: "pam_artifacts", action: "run-evidence", id: details.programRunId, idKind: "programRunId", description: "Inspect scratchpad ProgramRun evidence, child invocation refs, and terminal output refs." });
  if (action === "run" && details.error) next.push({ tool: "pam_doctor", action: "diagnose", description: "Run compact diagnostics before retrying the scratchpad." });
  return next;
}

function text(result: any): string {
  const sourceHash = result.sourceHash ? `sourceHash=${result.sourceHash}` : undefined;
  if (result.show) {
    const refs = [result.programRunId && `programRun=${result.programRunId}`, sourceHash, result.childInvocationRefs?.length ? `children=${result.childInvocationRefs.length}` : undefined, result.finalOutputRefs?.length ? `finalOutputs=${result.finalOutputRefs.length}` : undefined, result.eventRefs?.length ? `events=${result.eventRefs.length}` : undefined].filter(Boolean).join(" · ");
    const completed = result.status !== "running" && result.status !== "missing";
    const display = renderScratchpadText(createScratchpadSnapshot(result), completed, { showFinalOutput: completed });
    return `${display}\nPAM scratchpad show ${result.status}${refs ? `\n${refs}` : ""}`;
  }
  if (result.preview) {
    const refs = [result.programRunId && `programRun=${result.programRunId}`, sourceHash, result.inlineAgentRefs?.length ? `inlineAgents=${result.inlineAgentRefs.length}` : undefined, result.childInvocationRefs?.length ? `children=${result.childInvocationRefs.length}` : undefined, result.observationRefs?.length ? `observations=${result.observationRefs.length}` : undefined].filter(Boolean).join(" · ");
    const display = renderScratchpadText(createScratchpadSnapshot(result), result.status !== "running", { showFinalOutput: result.status !== "running" });
    const error = result.error ? compactPreview(String(result.error), 1_200) : undefined;
    return `${display}\nPAM scratchpad ${result.status}${error ? `: ${error}` : ""}${refs ? `\n${refs}` : ""}`;
  }
  return `PAM scratchpad preview ${result.ok ? "ok" : "has issues"}${sourceHash ? `\n${sourceHash}\npreviewHash=${result.sourceHash}` : ""}\nagents=${result.agents.join(",") || "none"} inline=${result.inlineAgents?.join(",") || "none"} shape=${result.flowShape.join("→") || "none"}${result.warnings.length ? `\nwarnings=${result.warnings.length}` : ""}${result.validation.diagnostics.length ? `\ndiagnostics=${result.validation.diagnostics.length}` : ""}`;
}

function decorateDetails(details: any, action: ScratchpadAction): any {
  const issues = [...(Array.isArray(details.issues) ? details.issues : [])];
  for (const diagnostic of [...(details.warnings ?? []), ...(details.validation?.diagnostics ?? []), ...(details.preview?.warnings ?? []), ...(details.preview?.validation?.diagnostics ?? [])]) {
    if (diagnostic.severity === "error" || diagnostic.severity === "warning") issues.push(compactIssue(diagnostic.severity, diagnostic.code ?? "scratchpad-diagnostic", diagnostic.message ?? "Scratchpad diagnostic", { details: diagnostic }));
  }
  if (details.error) issues.push(compactIssue(details.status === "blocked" ? "warning" : "error", "scratchpad-error", compactPreview(String(details.error), 800) ?? "Scratchpad failed."));
  const finalOutputPreview = outputPreview(details, 4_000);
  const finalOutputRefs = details.finalOutputRefs ?? (details.resultRef ? [{ kind: "finalOutput", path: details.resultRef, source: "scratchpad.resultRef", programRunId: details.programRunId }] : undefined);
  const next = compactNextSteps(defaultNext(details, action));
  return { tool: "pam_scratchpad", action, ...details, finalOutputRefs, finalOutputPreview: details.finalOutputPreview ?? finalOutputPreview, issues, next };
}

function envelope(result: any, action: ScratchpadAction): PamFacadeToolResult {
  const details = decorateDetails(result, action);
  return { content: [{ type: "text", text: text(details) }], details };
}

export async function pamScratchpadFacadeService(ctx: ServiceContext, params: PamScratchpadParams, options: { onUpdate?: ScratchpadFacadeUpdate } = {}): Promise<PamFacadeToolResult> {
  if (params.action === "preview") {
    const resolved = await resolveScratchpadSource(ctx, params);
    if ("error" in resolved) return envelope(sourceErrorResult("preview", resolved.error, resolved.sourcePath), "preview");
    return envelope({ ...(await buildPamScratchpadPreview(ctx, resolved.source, { policy: params.policy, mode: params.mode })), sourcePath: resolved.sourcePath }, "preview");
  }
  if (params.action === "run") {
    const resolved = await resolveScratchpadSource(ctx, params);
    if ("error" in resolved) return envelope(sourceErrorResult("run", resolved.error, resolved.sourcePath), "run");
    return envelope({ ...(await runPamScratchpad(ctx, resolved.source, { input: params.input, name: params.name, policy: params.policy, mode: params.mode, timeoutMs: params.timeoutMs, previewHash: params.previewHash, onProgress: (progress: PamScratchpadProgressEvent) => options.onUpdate?.(envelope({ ...progress, sourcePath: resolved.sourcePath }, "run")) })), sourcePath: resolved.sourcePath }, "run");
  }
  if (params.action === "show") return envelope(await showPamScratchpad(ctx, params.programRunId, params.maxBytes), "show");
  throw new Error(`Unsupported pam_scratchpad action: ${(params as any).action}`);
}
