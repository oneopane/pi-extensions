export const PAM_COMPACT_CONTRACT_VERSION = "pam.compact.v1" as const;

export type CompactRef = {
  kind: string;
  id?: string;
  path?: string;
  sha256?: string;
  status?: string;
  source?: string;
  note?: string;
  [key: string]: unknown;
};

export type CompactIssue = {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  ref?: CompactRef;
  details?: unknown;
};

export type CompactNextStep = {
  tool?: string;
  action?: string;
  command?: string;
  id?: string;
  idKind?: string;
  description: string;
};

const TERMINAL_LIFECYCLE = new Set(["succeeded", "failed", "blocked", "cancelled"]);
const PREVIEW_CHARS = 2_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value : undefined;
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function idFromPath(path: string): string {
  return basename(path).replace(/\.json$/i, "");
}

function refFromString(kind: string, value: string, source?: string): CompactRef {
  if (value.includes("/") || value.includes("\\") || value.startsWith(".")) return { kind, path: value, id: idFromPath(value), source };
  const [maybeKind, rest] = value.includes(":") ? value.split(/:(.*)/s).filter(Boolean) : [kind, value];
  return { kind: maybeKind || kind, id: rest || value, source };
}

function refArray(values: Array<unknown>, kind: string, source?: string): CompactRef[] {
  const refs: CompactRef[] = [];
  for (const value of values.flat()) {
    if (!value) continue;
    if (typeof value === "string") refs.push(refFromString(kind, value, source));
    else if (isRecord(value)) {
      const path = stringValue(value.path) ?? stringValue(value.resultRef) ?? stringValue(value.statusPath) ?? stringValue(value.eventsPath);
      refs.push({ kind, id: stringValue(value.id) ?? stringValue(value.artifactId) ?? (path ? idFromPath(path) : undefined), path, sha256: stringValue(value.sha256), source });
    }
  }
  return refs;
}

export function compactPreview(value: unknown, maxChars = PREVIEW_CHARS): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (!text) return undefined;
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

export function compactManifestRef(value: unknown): CompactRef | null {
  if (!value) return null;
  if (typeof value === "string") return refFromString("manifest", value, "manifestRef");
  if (!isRecord(value)) return null;
  const path = stringValue(value.path);
  return {
    kind: "manifest",
    id: stringValue(value.id) ?? stringValue(value.manifestId) ?? (path ? idFromPath(path) : undefined),
    path,
    sha256: stringValue(value.sha256) ?? stringValue(value.hash),
    source: "manifestRef"
  };
}

export function compactPolicyRef(policy: unknown, definition?: unknown): CompactRef | null {
  const explicit = stringValue(policy);
  const defaults = isRecord(definition) && isRecord(definition.defaults) ? definition.defaults : undefined;
  const id = explicit ?? stringValue(defaults?.policy);
  return id ? { kind: "policy", id, source: explicit ? "params.policy" : "definition.defaults.policy" } : null;
}

export function compactSessionRef(session: unknown): CompactRef | undefined {
  if (!isRecord(session)) return undefined;
  const id = stringValue(session.sessionId) ?? stringValue(session.id);
  const path = stringValue(session.sessionPath) ?? stringValue(session.path);
  if (!id && !path) return undefined;
  return {
    kind: "session",
    id,
    path,
    status: stringValue(session.bindingStatus),
    interactable: typeof session.interactable === "boolean" ? session.interactable : undefined
  };
}

export function compactProcessJobRef(ref: unknown): CompactRef | undefined {
  if (!isRecord(ref)) return undefined;
  const jobId = stringValue(ref.jobId) ?? stringValue(ref.id);
  const stateDir = stringValue(ref.stateDir);
  if (!jobId || !stateDir) return undefined;
  return {
    kind: "process-axi",
    id: jobId,
    jobId,
    stateDir,
    logPath: stringValue(ref.logPath),
    displayLogPath: stringValue(ref.displayLogPath),
    pid: typeof ref.pid === "number" ? ref.pid : undefined,
    status: stringValue(ref.state),
    alive: typeof ref.alive === "boolean" ? ref.alive : undefined,
    source: "processJobRef"
  };
}

function compactProcessLogRef(ref: unknown): CompactRef | undefined {
  const processRef = compactProcessJobRef(ref);
  if (!processRef) return undefined;
  return {
    kind: "processLog",
    id: processRef.id,
    path: stringValue((ref as any).logPath),
    displayPath: stringValue((ref as any).displayLogPath),
    jobId: processRef.jobId,
    stateDir: processRef.stateDir,
    status: processRef.status,
    alive: processRef.alive,
    source: "processJobRef"
  };
}

function finalOutputValue(result: any): unknown {
  if (result?.output !== undefined) return result.output;
  if (result?.structuredOutput?.output !== undefined) return result.structuredOutput.output;
  if (result?.finalResponse !== undefined) return result.finalResponse;
  if (result?.result?.output !== undefined) return result.result.output;
  if (result?.result?.structuredOutput?.output !== undefined) return result.result.structuredOutput.output;
  if (result?.result?.finalResponse !== undefined) return result.result.finalResponse;
  return undefined;
}

export function compactFinalOutputRef(result: any): CompactRef | undefined {
  const path = stringValue(result?.resultRef) ?? stringValue(result?.outputRef) ?? stringValue(result?.redactedLogs?.outputRef);
  return path ? { kind: "finalOutput", id: idFromPath(path), path, source: result?.resultRef ? "resultRef" : "outputRef" } : undefined;
}

export function compactErrorRef(error: unknown, code = "runtime-error"): CompactRef | undefined {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : undefined;
  return message ? { kind: "error", id: code, note: compactPreview(message, 600), source: "error" } : undefined;
}

function compactDefinitionRef(definition: any): CompactRef | undefined {
  if (!definition?.id) return undefined;
  return { kind: String(definition.kind ?? "agent"), id: String(definition.id), status: stringValue(definition.status), source: "registry" };
}

function runNext(details: any): CompactNextStep[] {
  if (details.backgroundId) {
    return [
      { tool: "pam_jobs", action: "show", id: details.backgroundId, idKind: "backgroundId", description: "Inspect the background job lifecycle status." },
      { tool: "pam_jobs", action: "await", id: details.backgroundId, idKind: "backgroundId", description: "Wait for the background job to reach a terminal lifecycle status." },
      { tool: "pam_jobs", action: "logs", id: details.backgroundId, idKind: "backgroundId", description: "Read bounded process-axi logs and durable status/event/result refs if available." },
      { tool: "pam_jobs", action: "cancel", id: details.backgroundId, idKind: "backgroundId", description: "Best-effort cancellation; already-completed side effects are not rolled back." }
    ];
  }
  const next: CompactNextStep[] = [];
  if (details.manifestRef?.id) next.push({ command: `/pam manifest ${details.manifestRef.id}`, description: "Inspect the invocation manifest witness." });
  if (details.runId) next.push({ command: `/pam inspect run:${details.runId}`, description: "Inspect durable run state." });
  if (details.status && !TERMINAL_LIFECYCLE.has(details.status)) next.push({ tool: "pam_jobs", action: "show", id: details.invocationId ?? details.runId, idKind: details.invocationId ? "invocationId" : "runId", description: "Check lifecycle status." });
  if (details.errorRef) next.push({ tool: "pam_doctor", action: "diagnose", description: "Run compact diagnostics before retrying." });
  return next;
}

export function normalizeRunContract(params: any, result: any, definition?: any) {
  const details: any = {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_run",
    action: "run",
    status: String(result?.status ?? "succeeded"),
    runId: result?.runId ?? result?.handle?.runId ?? null,
    invocationId: result?.invocationId ?? result?.handle?.invocationId ?? null,
    target: params.target,
    mode: params.execution === "background" ? "background" : "sync",
    artifactRefs: [
      ...refArray(params.artifacts ?? [], "artifact", "params.artifacts"),
      ...refArray([result?.reportPath], "artifact", "reportPath"),
      ...refArray(result?.evidenceRefs ?? [], "artifact", "evidenceRefs")
    ],
    policyRef: compactPolicyRef(params.policy, definition),
    manifestRef: compactManifestRef(result?.manifestRef),
    definitionRef: compactDefinitionRef(definition),
    logRefs: [] as CompactRef[],
    next: [] as CompactNextStep[]
  };
  if (result?.taskId ?? result?.handle?.taskId) details.taskId = result?.taskId ?? result?.handle?.taskId;
  if (result?.backgroundId ?? result?.handle?.backgroundId) details.backgroundId = result?.backgroundId ?? result?.handle?.backgroundId;
  const sessionRef = compactSessionRef(result?.session);
  if (sessionRef) details.sessionRef = sessionRef;
  const processJobRef = compactProcessJobRef(result?.processJobRef);
  if (processJobRef) {
    details.processJobRef = processJobRef;
    details.logRefs = [compactProcessLogRef(result?.processJobRef)].filter(Boolean);
  }
  const finalOutputRef = compactFinalOutputRef(result);
  if (finalOutputRef) details.finalOutputRef = finalOutputRef;
  const preview = compactPreview(finalOutputValue(result));
  if (preview) details.finalOutputPreview = preview;
  const errorRef = compactErrorRef(result?.error, "run-error");
  if (errorRef) details.errorRef = errorRef;
  details.next = runNext(details);
  return details;
}

export function compactRunText(details: any): string {
  const refs = [details.runId && `run=${details.runId}`, details.invocationId && `invocation=${details.invocationId}`, details.taskId && `task=${details.taskId}`, details.backgroundId && `background=${details.backgroundId}`].filter(Boolean).join(" · ");
  const header = `PAM run ${details.status} target=${details.target} mode=${details.mode}`;
  const body = details.finalOutputPreview ? `${details.finalOutputPreview}\n` : "";
  return `${body}status=${details.status}${refs ? ` · ${refs}` : ""}\n${header}`;
}

function jobTerminal(status: unknown): boolean {
  return TERMINAL_LIFECYCLE.has(String(status ?? ""));
}

function compactLogRefs(result: any): CompactRef[] {
  return [
    compactProcessLogRef(result?.processJobRef),
    result?.statusPath ? { kind: "statusRef", id: idFromPath(result.statusPath), path: result.statusPath, source: "statusPath" } : undefined,
    result?.eventsPath ? { kind: "eventRef", id: idFromPath(result.eventsPath), path: result.eventsPath, source: "eventsPath" } : undefined,
    result?.resultRef ? { kind: "finalOutput", id: idFromPath(result.resultRef), path: result.resultRef, source: "resultRef" } : undefined
  ].filter(Boolean) as CompactRef[];
}

function jobNext(details: any): CompactNextStep[] {
  if (!details.backgroundId && !details.invocationId && !details.runId && !details.taskId) return [];
  const id = details.backgroundId ?? details.invocationId ?? details.runId ?? details.taskId;
  const idKind = details.backgroundId ? "backgroundId" : details.invocationId ? "invocationId" : details.runId ? "runId" : "taskId";
  const steps: CompactNextStep[] = [{ tool: "pam_jobs", action: "show", id, idKind, description: "Refresh job status." }];
  if (!details.terminal) {
    steps.push({ tool: "pam_jobs", action: "await", id, idKind, description: "Wait for terminal lifecycle status." });
    steps.push({ tool: "pam_jobs", action: "cancel", id, idKind, description: "Request best-effort cancellation; no rollback of completed side effects." });
  }
  steps.push({ tool: "pam_jobs", action: "logs", id, idKind, description: "Read bounded process-axi logs and durable status/event/result refs if available." });
  return steps;
}

export function normalizeJobsListContract(snapshot: any, queue: any[]) {
  return {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_jobs",
    action: "list",
    status: "ok",
    lifecycleStatus: snapshot?.activeRun?.status ?? (queue.length ? "queued" : "idle"),
    terminal: false,
    timedOut: false,
    counts: { queued: snapshot?.queue?.inbox ?? queue.length, running: snapshot?.queue?.outbox ?? 0 },
    activeRun: snapshot?.activeRun,
    jobs: queue.slice(0, 25).map((task: any) => ({ taskId: task.taskId, runId: task.runId, agentId: task.agentId, lifecycleStatus: task.status })),
    backgroundId: undefined,
    runId: snapshot?.activeRun?.runId,
    taskId: undefined,
    invocationId: undefined,
    manifestRef: null,
    sessionRef: undefined,
    logRefs: [] as CompactRef[],
    next: queue.length ? [{ tool: "pam_jobs", action: "show", description: "Inspect a queued or running job by id." }] : []
  };
}

export function normalizeJobContract(action: string, result: any, overrides: { status?: string; issues?: CompactIssue[] } = {}) {
  const lifecycleStatus = action === "cancel"
    ? result?.status === "cancelled" ? "cancelled" : result?.status === "not_running" ? "unknown" : "running"
    : result?.status ?? result?.lifecycleStatus ?? "unknown";
  const timedOut = Boolean(result?.timedOut);
  const logRefs = compactLogRefs(result);
  const details: any = {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_jobs",
    action,
    status: overrides.status ?? (timedOut ? "timed_out" : "ok"),
    lifecycleStatus,
    terminal: jobTerminal(lifecycleStatus),
    timedOut,
    backgroundId: result?.backgroundId,
    runId: result?.runId,
    taskId: result?.taskId,
    invocationId: result?.invocationId,
    manifestRef: compactManifestRef(result?.manifestRef),
    sessionRef: compactSessionRef(result?.session),
    processJobRef: compactProcessJobRef(result?.processJobRef),
    logRefs,
    issues: overrides.issues ?? [] as CompactIssue[],
    next: [] as CompactNextStep[]
  };
  const finalOutputRef = compactFinalOutputRef(result);
  if (finalOutputRef) details.finalOutputRef = finalOutputRef;
  const preview = compactPreview(finalOutputValue(result));
  if (preview) details.finalOutputPreview = preview;
  const errorRef = compactErrorRef(result?.error, "job-error");
  if (errorRef) details.errorRef = errorRef;
  const logPreview = compactPreview(result?.logPreview, 4_000);
  if (logPreview) details.logPreview = logPreview;
  if (result?.logTail) details.logTail = result.logTail;
  if (result?.reconciled !== undefined) details.reconciled = Boolean(result.reconciled);
  if (result?.reconcileReason !== undefined) details.reconcileReason = result.reconcileReason;
  if (action === "cancel" && result?.status) details.cancelStatus = result.status;
  if (result?.effective !== undefined) details.effective = Boolean(result.effective);
  if (result?.mode) details.mode = result.mode;
  if (result?.signalSent) details.signalSent = result.signalSent;
  details.next = jobNext(details);
  return details;
}

export function compactJobText(details: any): string {
  const refs = [details.backgroundId && `background=${details.backgroundId}`, details.invocationId && `invocation=${details.invocationId}`, details.runId && `run=${details.runId}`, details.taskId && `task=${details.taskId}`].filter(Boolean).join(" · ");
  const extra = [details.lifecycleStatus && `lifecycle=${details.lifecycleStatus}`, details.terminal !== undefined && `terminal=${details.terminal}`, details.timedOut && "timedOut=true"].filter(Boolean).join(" · ");
  const issueText = details.issues?.length ? `\nissues=${details.issues.map((issue: CompactIssue) => issue.code).join(",")}` : "";
  if (details.action === "list") return `PAM jobs: queued=${details.counts?.queued ?? 0} running=${details.counts?.running ?? 0}\n${details.jobs?.length ? details.jobs.map((job: any) => `queued task=${job.taskId} agent=${job.agentId} status=${job.lifecycleStatus}`).join("\n") : "queue: empty"}`;
  const preview = details.action === "logs" && details.logPreview ? `${details.logPreview}\n` : details.finalOutputPreview ? `${details.finalOutputPreview}\n` : "";
  return `${preview}status=${details.status}${extra ? ` · ${extra}` : ""}${refs ? ` · ${refs}` : ""}${issueText}`;
}

function issueFromUnknown(value: unknown, fallbackCode: string): CompactIssue {
  if (isRecord(value)) {
    return {
      severity: value.severity === "warning" || value.severity === "info" || value.severity === "error" ? value.severity : "error",
      code: stringValue(value.code) ?? fallbackCode,
      message: stringValue(value.message) ?? compactPreview(value, 600) ?? fallbackCode,
      details: value
    };
  }
  return { severity: "error", code: fallbackCode, message: String(value) };
}

function resultIssues(result: any): CompactIssue[] {
  const raw = [...(Array.isArray(result?.issues) ? result.issues : []), ...(Array.isArray(result?.errors) ? result.errors : [])];
  return raw.map((item, index) => issueFromUnknown(item, `issue-${index + 1}`));
}

function artifactRefsFromResult(result: any): CompactRef[] {
  const refs: CompactRef[] = [];
  refs.push(...refArray([result?.path, result?.artifactPath, result?.reportPath, result?.outputPath], "artifact"));
  if (Array.isArray(result?.reads)) refs.push(...refArray(result.reads.map((read: any) => read?.ref), "artifact", "reads"));
  if (Array.isArray(result?.artifacts)) refs.push(...refArray(result.artifacts, "artifact", "artifacts"));
  return refs;
}

export function normalizeArtifactsContract(action: string, result: any) {
  const issues = resultIssues(result);
  const ok = result?.ok;
  const status = ok === false || issues.some(issue => issue.severity === "error") ? "issues" : "ok";
  return {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_artifacts",
    action,
    status,
    artifactRefs: artifactRefsFromResult(result),
    manifestRefs: refArray([result?.manifestRef], "manifest"),
    sessionRefs: refArray([result?.sessionPath, result?.sessionRef], "session"),
    processLogRefs: [] as CompactRef[],
    jjEvidenceRefs: [] as CompactRef[],
    workflowArtifactRefs: [] as CompactRef[],
    policyRefs: [] as CompactRef[],
    finalOutputRefs: refArray([result?.resultRef, result?.finalOutputRef], "finalOutput"),
    issues,
    payload: result,
    preview: compactPreview(result)
  };
}

export function compactArtifactsText(details: any): string {
  const issueText = details.issues?.length ? ` issues=${details.issues.length}` : "";
  const refs = details.artifactRefs?.length ? ` refs=${details.artifactRefs.length}` : "";
  return `pam_artifacts ${details.action}: status=${details.status}${refs}${issueText}${details.preview ? `\n${details.preview}` : ""}`;
}

export type ReadinessSlot = {
  status: "ready" | "degraded" | "not_ready" | "blocked" | "unknown" | "deferred";
  severity: "ok" | "info" | "warning" | "error";
  summary: string;
  itemIds?: string[];
};

const readinessSlots = ["registry", "approvedAgents", "sdkDispatch", "dummySmoke", "executorMode", "policyEnforcement", "childTools", "processAxi", "sessionIndexing", "jjEvidence", "lastOrchestrationFailure"] as const;

function slotFromItems(items: any[], ids: string[], summary: string): ReadinessSlot {
  const matched = items.filter(item => ids.some(id => String(item.id ?? "").startsWith(id)));
  if (!matched.length) return { status: "unknown", severity: "info", summary: `${summary}: not checked in this scope.`, itemIds: [] };
  const severity = matched.some(item => item.severity === "error") ? "error" : matched.some(item => item.severity === "warning") ? "warning" : matched.some(item => item.severity === "info") ? "info" : "ok";
  const status = severity === "error" ? "not_ready" : severity === "warning" ? "degraded" : "ready";
  return { status, severity, summary: matched.map(item => `${item.id}: ${item.detail}`).join(" | ").slice(0, 800), itemIds: matched.map(item => item.id) };
}

export function buildDoctorChecks(items: any[]): Record<(typeof readinessSlots)[number], ReadinessSlot> {
  const checks: any = {
    registry: slotFromItems(items, ["registry."], "Registry"),
    approvedAgents: slotFromItems(items, ["agent.count", "agent."], "Approved/active typed agents"),
    sdkDispatch: slotFromItems(items, ["runtime.sdk-dispatch"], "SDK dispatch"),
    dummySmoke: { status: "deferred", severity: "info", summary: "Dummy end-to-end smoke is not run by compact doctor Phase 0." },
    executorMode: slotFromItems(items, ["daemon.", "runtime.backend"], "Executor mode"),
    policyEnforcement: slotFromItems(items, ["policy."], "Policy registry") ,
    childTools: { status: "unknown", severity: "info", summary: "Child tool exposure is policy/runtime dependent and is not asserted by compact doctor Phase 0." },
    processAxi: { status: "ready", severity: "info", summary: "process-axi is wired as PAM diagnostic plumbing for detached processJobRef and bounded process log refs; PAM durable records remain semantic truth." },
    sessionIndexing: slotFromItems(items, ["sessions."], "Session indexing/bindings"),
    jjEvidence: { status: "not_ready", severity: "info", summary: "jj evidence producers are later-phase work and are not available in Phase 0." },
    lastOrchestrationFailure: slotFromItems(items, ["runtime.snapshot"], "Last orchestration failure")
  };
  if (checks.policyEnforcement.status === "ready") checks.policyEnforcement.summary = `${checks.policyEnforcement.summary} Enforcement is still verified at invocation boundaries, not by this facade-only doctor.`;
  return checks;
}

export function normalizeDoctorContract(report: any, counts: Record<string, number>, params: any) {
  const status = report.severity === "error" ? "not_ready" : report.severity === "warning" ? "degraded" : "ready";
  return {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_doctor",
    action: "diagnose",
    status,
    scope: report.scope,
    severity: report.severity,
    counts,
    items: report.items,
    checks: buildDoctorChecks(report.items ?? []),
    id: params.id,
    fix: params.fix ?? "none"
  };
}

export function registryItems(kind: string, items: any[]): any[] {
  return items.map(item => ({
    id: item.id,
    kind: item.kind ?? kind,
    status: item.status,
    description: item.description,
    currentRevisionId: item.currentRevisionId,
    sourcePath: item.sourcePath,
    defaults: item.defaults,
    category: item.metadata?.category,
    cost: item.metadata?.cost,
    useWhen: item.metadata?.useWhen,
    avoidWhen: item.metadata?.avoidWhen,
    triggers: item.metadata?.triggers
  }));
}

function registryIssues(result: any): CompactIssue[] {
  return (Array.isArray(result?.errors) ? result.errors : []).map((error: any, index: number) => issueFromUnknown(error, `registry-error-${index + 1}`));
}

export function normalizeRegistryContract(action: string, kind: string, result: any) {
  const issues = registryIssues(result);
  const status = issues.some(issue => issue.severity === "error") ? "issues" : "ok";
  const details: any = {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_registry_compact",
    action,
    status,
    kind,
    counts: {},
    issues,
    next: [] as CompactNextStep[]
  };
  if (action === "reload") {
    details.counts = { agents: result?.agents?.length ?? 0, prompts: result?.prompts?.length ?? 0, policies: result?.policies?.length ?? 0, errors: result?.errors?.length ?? 0 };
    details.agents = registryItems("agent", result?.agents ?? []);
    details.prompts = registryItems("prompt", result?.prompts ?? []);
    details.policies = registryItems("policy", result?.policies ?? []);
    details.next = [{ tool: "pam_registry_compact", action: "route", description: "Route among loaded typed agents." }];
  } else if (action === "route") {
    details.agents = result?.agents ?? [];
    details.counts = { agents: details.agents.length };
  } else if (action === "list") {
    const key = kind === "prompt" ? "prompts" : kind === "policy" ? "policies" : "agents";
    const rows = Array.isArray(result) ? result : result?.[key] ?? [];
    details[key] = registryItems(kind, rows);
    details.counts = { [key]: details[key].length };
  } else if (action === "show") {
    details.item = registryItems(kind, result ? [result] : [])[0];
    details.definition = result;
    details.counts = { items: result ? 1 : 0 };
  } else if (action === "validate") {
    details.validation = result;
    details.counts = { errors: result?.errors?.length ?? 0 };
    if (result?.ok === false) details.status = "issues";
  }
  return details;
}

export function compactRegistryText(details: any): string {
  if (details.action === "reload") return `Registry reloaded: agents=${details.counts.agents} prompts=${details.counts.prompts} policies=${details.counts.policies} errors=${details.counts.errors}`;
  if (details.action === "route") return details.agents?.length ? details.agents.map((a: any) => `${a.id} kind=${a.kind} category=${a.category ?? "other"} cost=${a.cost ?? "CHEAP"} — ${a.description ?? ""}`).join("\n") : "No typed PAM agent definitions.";
  if (details.action === "list") {
    const rows = details.agents ?? details.prompts ?? details.policies ?? [];
    return rows.length ? rows.map((item: any) => `${item.id}${item.kind ? ` kind=${item.kind}` : ""}${item.status ? ` status=${item.status}` : ""}`).join("\n") : `No typed PAM ${details.kind} definitions.`;
  }
  if (details.action === "show" || details.action === "validate") return JSON.stringify(details.definition ?? details.validation ?? details, null, 2);
  return JSON.stringify(details, null, 2);
}
