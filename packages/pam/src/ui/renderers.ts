import * as toolBox from "@oneopane/shared/toolbox";
import type { PamObjectAction, PamObjectProjection } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import { createScratchpadSnapshot, renderScratchpadLines } from "../scratchpad/display";
import { textBlock } from "./components";
import { familyBadge, pamToolProfile, PAM_CALL_ARG_PRIORITY, PAM_FIELD_KEYS, type PamToolProfile, type PamToolRendererConfig } from "./pamToolBoxProfiles";

const RESULT_PREVIEW_LINES = 16;
const RESULT_PREVIEW_CHARS = 2000;
const STRUCTURED_OUTPUT_PREVIEW_LINES = 10;
const STRUCTURED_OUTPUT_PREVIEW_CHARS = 1400;
const TABLE_ROW_LIMIT = 10;
const ACTIVITY_TYPE_LIMIT = 6;
const SIGNIFICANT_EVENT_LIMIT = 6;

function actionGlyph(action: PamObjectAction): string {
  if (!action.enabled) return "×";
  if (action.risk === "dangerous") return "!";
  if (action.risk === "review" || action.requiresConfirmation) return "?";
  return "✓";
}

const {
  asRecord,
  firstContentText,
  findScalar,
  findArray,
  findObject,
  previewLines,
  compactValue,
  safeJson,
  oneLine,
  valueSize,
  tableCell,
  formatDuration,
  style,
  defaultStatusGlyph: statusGlyph,
  defaultStatusThemeToken: statusThemeToken,
  normalizeToolBoxStatus: normalizedResultStatus,
  appendLineSection: appendSection
} = toolBox;

function pamStyledLine(line: string, theme: any): string {
  if (/^[A-Z][A-Za-z0-9 /-]{0,60}:$/.test(line)) return style(theme, "accent", line);
  if (/^\s*(?:pam_|\/pam\b)/.test(line)) return style(theme, "accent", line);
  if (/^\s*(?:run|task|invocation|background|message|artifact|programRun|nodeRun|manifest|session)(?::| path:)/.test(line)) return style(theme, "muted", line);
  if (/\bseverity=(?:error|critical)\b|^\s*(?:error|failed):/i.test(line)) return style(theme, "error", line);
  if (/\bseverity=warn\b|\bstatus=(?:timeout|warning|blocked)\b/i.test(line)) return style(theme, "warning", line);
  return line;
}
const pamNarrowLines = toolBox.defaultSplitNarrowLine;

function sectionPreview(section: NonNullable<PamObjectProjection["sections"]>[number]): string {
  const content = section.content;
  if (Array.isArray(content)) return `${section.title}: ${content.length} item(s)`;
  if (content && typeof content === "object") {
    const record = content as Record<string, unknown>;
    const fields = ["status", "iterations", "processed", "observations", "used", "max", "workspaceId", "programRunId"].flatMap(key => record[key] !== undefined ? [`${key}=${compactValue(record[key], 40)}`] : []);
    return `${section.title}: ${fields.length ? fields.join(" · ") : `${Object.keys(record).length} field(s)`}`;
  }
  return `${section.title}: ${compactValue(content ?? "", 120)}`;
}
function durableTypeLabel(projection: PamObjectProjection): string | undefined {
  if (["programRun", "nodeRun", "checkpoint", "budgetLedger", "contextHandle", "observation", "agentSessionBinding"].includes(projection.ref.type)) return "durable";
  return undefined;
}

export function projectionSummaryContent(projection: PamObjectProjection): string {
  const ref = formatPamObjectRef(projection.ref);
  const status = projection.status ? ` · ${projection.status}` : "";
  const severity = projection.severity ? ` · ${projection.severity}` : "";
  return `${ref}: ${projection.title}${status}${severity}${projection.summary ? ` — ${projection.summary}` : ""}`;
}

export function projectionLines(projection: PamObjectProjection, options: { expanded?: boolean } = {}): string[] {
  const lines = [
    `${formatPamObjectRef(projection.ref)}  ${projection.title}`,
    [projection.subtitle, projection.status, projection.severity].filter(Boolean).join(" · "),
    projection.summary ?? "",
    ""
  ].filter((line, index) => index < 3 || line !== "");

  if (projection.provenance.length) {
    lines.push("Provenance:", ...projection.provenance.slice(0, 6).map(ref => `  ${formatPamObjectRef(ref)}`), "");
  }

  if (projection.relations.length) {
    lines.push("Relations:", ...projection.relations.slice(0, 8).map(rel => `  ${rel.label}`), "");
  }

  if (projection.timeline.length) {
    lines.push("Timeline:", ...projection.timeline.slice(-6).map(event => `  ${event.timestamp} ${event.severity ?? "info"} ${event.label}`), "");
  }

  if (projection.actions.length) {
    lines.push("Actions:", ...projection.actions.map(action => `  ${actionGlyph(action)} ${action.label}${action.enabled ? "" : ` (${action.reasonDisabled ?? "disabled"})`}`), "");
  }

  if (!options.expanded && projection.sections?.length) {
    const interesting = projection.sections.filter(section => /^(Loop|RLM|Topology|Budget|Context|Observation|Agent sessions|Checkpoints)/.test(section.title)).slice(0, 4);
    if (interesting.length) lines.push("Highlights:", ...interesting.map(section => `  ${sectionPreview(section)}`), "");
  }

  if (options.expanded && projection.sections?.length) {
    lines.push("Sections:");
    for (const section of projection.sections.slice(0, 5)) {
      const value = typeof section.content === "string" ? section.content : JSON.stringify(section.content, null, 2);
      lines.push(`  ${section.title} [${section.kind}]`, ...value.split("\n").slice(0, 8).map(line => `    ${line}`));
    }
  }

  return lines.filter(line => line !== undefined);
}

export function projectionMessageRenderer(message: any, { expanded }: { expanded?: boolean } = {}, theme?: any) {
  const details = message.details?.projection ?? message.details ?? {};
  const projection = details?.ref ? details as PamObjectProjection : undefined;
  const badge = projection ? durableTypeLabel(projection) : undefined;
  const title = style(theme, "accent", `[PAM object${badge ? ` · ${badge}` : ""}]`);
  const lines = projection
    ? [`${title} ${projectionSummaryContent(projection)}`, ...projectionLines(projection, { expanded })]
    : [`${title} ${message.content}`];
  return textBlock(lines);
}

export function pamStatusMessageRenderer(message: any, { expanded }: { expanded?: boolean } = {}, theme?: any) {
  const title = style(theme, "accent", "[PAM]");
  const details = asRecord(message.details);
  const counts = asRecord(details.counts);
  const attention = asRecord(details.attention);
  const compact = [
    message.content,
    counts.runs !== undefined ? `runs=${counts.runs}` : undefined,
    counts.queued !== undefined ? `queued=${counts.queued}` : undefined,
    attention.open !== undefined ? `attention=${attention.open}/${attention.acknowledged ?? 0}` : undefined
  ].filter(Boolean).join(" · ");
  const lines = [`${title} ${compact}`];
  if (expanded) lines.push("Details:", ...JSON.stringify(details, null, 2).split("\n").slice(0, 80).map(line => `  ${line}`));
  return textBlock(lines);
}

function collectPamFields(value: unknown): Record<string, string> {
  const out = toolBox.collectFields(value, PAM_FIELD_KEYS);
  if (!out.manifestId) {
    const manifestPath = findObject(value, ["manifestRef"])?.path;
    if (typeof manifestPath === "string") out.manifestId = manifestPath.split("/").pop()?.replace(/\.json$/, "") ?? manifestPath;
  }
  return out;
}

function compactDetailsSummary(details: Record<string, any>): string[] {
  const parts: string[] = [];
  if (details.status && typeof details.status === "object") {
    const status = asRecord(details.status) as Record<string, any>;
    if (status.agents !== undefined) parts.push(`agents=${status.agents}`);
    if (status.runs !== undefined) parts.push(`runs=${status.runs}`);
    if (status.queued !== undefined) parts.push(`queued=${status.queued}`);
    if (status.running !== undefined) parts.push(`running=${status.running}`);
  }
  const nested = collectPamFields(details);
  for (const key of ["status", "runId", "taskId", "invocationId", "manifestId", "failureKind", "programRunId", "nodeRunId", "checkpointId", "ledgerId", "handleId", "observationId", "bindingId", "workspaceId", "messageId", "artifactId", "policyDecision", "path"]) {
    const value = details[key] ?? nested[key];
    if (["string", "number", "boolean"].includes(typeof value)) parts.push(`${key}=${value}`);
  }
  for (const key of ["agents", "prompts", "policies", "tasks", "results", "errors", "entries", "references", "ids"]) {
    const value = details[key];
    if (Array.isArray(value)) parts.push(`${key}=${value.length}`);
  }
  if (Array.isArray(details.recentEvents)) parts.push(`events=${details.recentEvents.length}`);
  return [...new Set(parts)].slice(0, 10);
}

function compactToolSummary(result: any): string {
  const details = asRecord(result?.details);
  const fromDetails = compactDetailsSummary(details);
  if (fromDetails.length) return fromDetails.join(" · ");
  const text = firstContentText(result)?.replace(/\s+/g, " ").trim();
  return text ? (text.length > 180 ? `${text.slice(0, 179)}…` : text) : "completed";
}

function expandedOutcomeLines(details: Record<string, any>, context: any): string[] {
  const statusObject = asRecord(details.status);
  const status = typeof details.status === "string" ? details.status : findScalar(details, ["status"]);
  const entries = [
    [`status`, context?.isError ? "error" : status],
    [`agent`, findScalar(details, ["agent", "agentId", "targetAgentId", "toAgentId"])],
    [`target`, details.target ?? findScalar(details, ["target"])],
    [`backend`, details.backend ?? findScalar(details, ["backend"])],
    [`queued`, statusObject.queued],
    [`running`, statusObject.running],
    [`runs`, statusObject.runs],
    [`agents`, statusObject.agents]
  ];
  return entries.filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${value}`);
}

function scalar(value: unknown): string | undefined {
  return ["string", "number", "boolean"].includes(typeof value) ? String(value) : undefined;
}

function stripRefPrefix(value: string, prefix: string): string {
  return value.startsWith(`${prefix}:`) ? value.slice(prefix.length + 1) : value;
}

function basenameWithoutJson(path: string): string {
  return path.split("/").pop()?.replace(/\.json$/, "") || path;
}

function manifestPath(details: Record<string, any>): string | undefined {
  const direct = findScalar(details, ["manifestPath"]);
  if (direct) return direct;
  const manifestRef = findObject(details, ["manifestRef"]);
  return typeof manifestRef?.path === "string" ? manifestRef.path : undefined;
}

function manifestInfo(details: Record<string, any>, nested = collectPamFields(details)): { id?: string; ref?: string; path?: string; hash?: string } {
  const manifestRef = findObject(details, ["manifestRef"]);
  const path = manifestPath(details);
  const directId = scalar(details.manifestId) ?? scalar(manifestRef?.manifestId) ?? scalar(manifestRef?.id) ?? nested.manifestId;
  const id = directId && !directId.includes("/") ? stripRefPrefix(directId.replace(/\.json$/, ""), "manifest") : path ? basenameWithoutJson(path) : undefined;
  const hash = scalar(details.manifestSha256) ?? scalar(details.manifestHash) ?? scalar(manifestRef?.sha256) ?? scalar(manifestRef?.hash) ?? findScalar(details, ["manifestChecksum"]);
  return { id, ref: id ? formatPamObjectRef({ type: "manifest", id } as any) : undefined, path, hash };
}

function sessionInfo(details: Record<string, any>, nested = collectPamFields(details)): { id?: string; ref?: string; path?: string } {
  const sessionRef = findObject(details, ["sessionRef"]);
  const path = findScalar(details, ["sessionPath"]) ?? scalar(sessionRef?.path);
  const directId = scalar(details.sessionId) ?? scalar(sessionRef?.sessionId) ?? scalar(sessionRef?.id) ?? nested.sessionId;
  const id = directId ? stripRefPrefix(directId, "session") : undefined;
  return { id, ref: id ? `session:${id}` : undefined, path };
}

function expandedRefLines(details: Record<string, any>): string[] {
  const nested = collectPamFields(details);
  const manifest = manifestInfo(details, nested);
  const session = sessionInfo(details, nested);
  const refs = [
    ["run", details.runId ?? nested.runId],
    ["task", details.taskId ?? nested.taskId],
    ["invocation", details.invocationId ?? nested.invocationId],
    ["background", details.backgroundId ?? nested.backgroundId],
    ["message", details.messageId ?? nested.messageId],
    ["artifact", details.artifactId ?? nested.artifactId],
    ["programRun", details.programRunId ?? nested.programRunId],
    ["nodeRun", details.nodeRunId ?? nested.nodeRunId]
  ];
  const lines = refs.filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${value}`);
  if (manifest.ref) lines.push(manifest.ref);
  else if (manifest.path) lines.push(`manifest path: ${manifest.path}`);
  if (manifest.ref && manifest.path) lines.push(`manifest path: ${manifest.path}`);
  if (session.ref) lines.push(session.ref);
  else if (session.path) lines.push(`session path: ${session.path}`);
  if (session.ref && session.path) lines.push(`session path: ${session.path}`);
  return lines;
}

function expandedUsageLines(details: Record<string, any>): string[] {
  const usage = findObject(details, ["usage", "tokenUsage", "modelUsage", "usageRollup"]);
  if (!usage) return [];
  const keys = ["tokens", "totalTokens", "inputTokens", "promptTokens", "outputTokens", "completionTokens", "cacheRead", "cacheWrite", "cost", "totalCost", "total"];
  const parts = keys.flatMap(key => usage[key] !== undefined ? [`${key}: ${compactValue(usage[key], 80)}`] : []);
  return parts.length ? parts : [compactValue(oneLine(usage), 160)];
}

function expandedBudgetLines(details: Record<string, any>): string[] {
  const budget = findObject(details, ["budget", "budgets", "budgetLedger", "ledger"]);
  if (!budget) return [];
  const pairs = [
    ["calls", budget.callsUsed !== undefined || budget.callsMax !== undefined ? `${budget.callsUsed ?? budget.calls ?? "?"}/${budget.callsMax ?? budget.maxCalls ?? "?"}` : budget.calls],
    ["iterations", budget.iterationsUsed !== undefined || budget.iterationsMax !== undefined ? `${budget.iterationsUsed ?? budget.iterations ?? "?"}/${budget.iterationsMax ?? budget.maxIterations ?? "?"}` : budget.iterations],
    ["context", budget.contextBytesUsed !== undefined || budget.contextBytesMax !== undefined ? `${budget.contextBytesUsed ?? "?"}/${budget.contextBytesMax ?? "?"} bytes` : budget.context],
    ["tokens", budget.tokensUsed !== undefined || budget.tokensMax !== undefined ? `${budget.tokensUsed ?? "?"}/${budget.tokensMax ?? "?"}` : budget.tokens],
    ["cost", budget.costUsed !== undefined || budget.costMax !== undefined ? `${budget.costUsed ?? "?"}/${budget.costMax ?? "?"}` : budget.cost]
  ];
  const lines = pairs.flatMap(([key, value]) => value !== undefined ? [`${key}: ${compactValue(value, 100)}`] : []);
  return lines.length ? lines : [compactValue(oneLine(budget), 180)];
}

function parseTime(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timingSummary(details: Record<string, any>): { started?: string; completed?: string; duration?: string } {
  const startedRaw = findScalar(details, ["startedAt", "startTime", "createdAt"]);
  const completedRaw = findScalar(details, ["completedAt", "finishedAt", "endedAt", "updatedAt"]);
  const explicitMs = findScalar(details, ["durationMs", "elapsedMs"]);
  const explicitNumber = explicitMs !== undefined ? Number(explicitMs) : NaN;
  const startedMs = parseTime(startedRaw);
  const completedMs = parseTime(completedRaw);
  const duration = Number.isFinite(explicitNumber)
    ? formatDuration(explicitNumber)
    : startedMs !== undefined && completedMs !== undefined && completedMs >= startedMs
      ? formatDuration(completedMs - startedMs)
      : undefined;
  return { started: startedRaw, completed: completedRaw, duration };
}

function expandedTimingLines(details: Record<string, any>): string[] {
  const timing = timingSummary(details);
  return [
    timing.started ? `started: ${timing.started}` : undefined,
    timing.completed ? `completed: ${timing.completed}` : undefined,
    timing.duration ? `duration: ${timing.duration}` : undefined
  ].filter((line): line is string => Boolean(line));
}

function compactTiming(details: Record<string, any>): string | undefined {
  return timingSummary(details).duration;
}

function isAgentCallProfile(profile: PamToolProfile): boolean {
  return ["pam_run_agent", "pam_call_agent"].includes(profile.name ?? "");
}

function detailErrorText(details: Record<string, any>): string | undefined {
  const structured = findObject(details, ["structuredOutput"]);
  return [
    findScalar(details, ["error"]),
    findScalar(details, ["stderrExcerpt"]),
    findScalar(details, ["stderr"]),
    findScalar(details, ["failureKind"]),
    scalar(structured?.failureKind),
    findScalar(details, ["summary"])
  ].filter(Boolean).join("\n") || undefined;
}

function summarizePamFailure(details: Record<string, any>): string | undefined {
  const text = detailErrorText(details);
  if (!text) return undefined;
  if (/No API key found for ([^.\n]+)/i.test(text)) return `missing ${text.match(/No API key found for ([^.\n]+)/i)?.[1]} API key`;
  if (/Structured output invalid:\s*([^\n]+)/i.test(text)) return `structured output invalid: ${text.match(/Structured output invalid:\s*([^\n]+)/i)?.[1]}`;
  if (/model_never_called_final_tool/i.test(text)) return "agent did not return required structured final output";
  if (/timeout/i.test(text)) return "timed out";
  return oneLine(text).slice(0, 220);
}

function agentTaskSummary(details: Record<string, any>): string | undefined {
  const task = findScalar(details, ["task", "prompt", "input", "context"]);
  return task ? compactValue(oneLine(task), 140) : undefined;
}

function agentResultSummary(result: any, details: Record<string, any>): string | undefined {
  const failure = summarizePamFailure(details);
  const statusText = String(findScalar(details, ["status"]) ?? "");
  if (failure && /fail|error|invalid|blocked|cancel|timeout/i.test(statusText)) return failure;
  const output = details.output !== undefined ? safeJson(details.output, 0) : undefined;
  const final = findScalar(details, ["finalResponse", "summary"]) ?? firstContentText(result) ?? output;
  return final ? compactValue(oneLine(final), 240) : undefined;
}

function latestAgentProgress(details: Record<string, any>): string | undefined {
  const activities = findArray(details, ["activities", "recentEvents"]);
  if (!activities?.length) return undefined;
  const nonStream = [...activities].reverse().find((item: any) => activityCategory(item) !== "stream");
  if (!nonStream) return `${activities.length} event(s)`;
  const progress = nonStream as Record<string, unknown>;
  return [
    activityType(progress),
    progress.toolName && `tool=${String(progress.toolName)}`,
    progress.status && `status=${String(progress.status)}`
  ].filter(Boolean).join(" · ");
}

function compactFacadeProfileSummary(result: any, details: Record<string, any>, profile: PamToolProfile, isPartial?: boolean): string | undefined {
  const nested = collectPamFields(details);
  const status = findScalar(details, ["status"]) ?? (details.ok !== undefined ? (details.ok ? "ok" : "issues") : undefined) ?? (isPartial ? "running" : undefined);
  const refs = expandedRefLines(details).slice(0, 3).map(line => line.replace(": ", "=")).join(" · ");
  const latest = latestAgentProgress(details);
  const warnings = findArray(details, ["warnings"])?.length ?? findArray(details, ["issues"])?.length ?? findArray(details, ["diagnostics"])?.length;
  if (profile.name === "pam_run") {
    return [status ? `status=${status}` : undefined, findScalar(details, ["target", "agent", "agentId"]) ? `target=${findScalar(details, ["target", "agent", "agentId"])}` : undefined, refs || undefined, latest ? `latest=${compactValue(latest, 120)}` : undefined, warnings ? `warnings=${warnings}` : undefined].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  if (profile.name === "pam_flow") {
    const agents = findArray(details, ["agents"])?.join(",") || findArray(details.preview, ["agents"])?.join(",");
    const shape = findArray(details, ["flowShape"])?.join("→") || findArray(details.preview, ["flowShape"])?.join("→");
    return [status ? `status=${status}` : details.validation?.ok !== undefined ? `validation=${details.validation.ok ? "ok" : "issues"}` : undefined, agents ? `agents=${compactValue(agents, 100)}` : undefined, shape ? `shape=${compactValue(shape, 100)}` : undefined, details.sourceHash || details.preview?.sourceHash ? `source=${String(details.sourceHash ?? details.preview?.sourceHash).slice(0, 12)}` : undefined, warnings ? `warnings=${warnings}` : undefined].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  if (profile.name === "pam_scratchpad") {
    const snapshot = createScratchpadSnapshot(details);
    const shape = snapshot.flowShape.length ? snapshot.flowShape.join("→") : undefined;
    return [
      `status=${snapshot.status}`,
      snapshot.action ? `action=${snapshot.action}` : undefined,
      snapshot.programRunId ? `programRun=${snapshot.programRunId}` : undefined,
      snapshot.sourceHash ? `source=${snapshot.sourceHash.slice(0, 12)}` : undefined,
      snapshot.children.length ? `children=${snapshot.children.length}` : undefined,
      snapshot.inlineAgents.length ? `inline=${snapshot.inlineAgents.length}` : undefined,
      snapshot.phases.length ? `phases=${snapshot.phases.length}` : undefined,
      shape ? `shape=${compactValue(shape, 100)}` : undefined,
      snapshot.warningCount || snapshot.issueCount ? `issues=${snapshot.warningCount + snapshot.issueCount}` : undefined
    ].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  if (profile.name === "pam_jobs") {
    const jobs = findArray(details, ["jobs", "items", "backgroundInvocations"]);
    return [status ? `status=${status}` : undefined, details.action ? `action=${details.action}` : undefined, details.id ?? nested.backgroundId ?? nested.invocationId ?? nested.runId ? `id=${details.id ?? nested.backgroundId ?? nested.invocationId ?? nested.runId}` : undefined, jobs ? `jobs=${jobs.length}` : undefined, latest ? `latest=${compactValue(latest, 120)}` : undefined].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  if (profile.name === "pam_doctor") {
    const counts = asRecord(details.counts);
    return [`severity=${details.severity ?? status ?? "unknown"}`, details.scope ? `scope=${details.scope}` : undefined, counts.error !== undefined ? `errors=${counts.error}` : undefined, counts.warning !== undefined ? `warnings=${counts.warning}` : undefined, counts.info !== undefined ? `info=${counts.info}` : undefined].filter(Boolean).join(" · ");
  }
  if (profile.name === "pam_artifacts") {
    const reads = findArray(details, ["reads"]) ?? findArray(details.payload, ["reads"]);
    const found = findArray(details, ["found"]) ?? findArray(details.payload, ["found"]);
    const issuesCount = findArray(details, ["issues"])?.length ?? findArray(details, ["errors"])?.length;
    const refs = findArray(details, ["artifactRefs"]);
    return [status ? `status=${status}` : undefined, reads ? `refs=${reads.length}` : refs ? `refs=${refs.length}` : undefined, found ? `found=${found.length}` : undefined, details.path ? `path=${compactValue(details.path, 120)}` : undefined, details.id ?? details.payload?.id ? `id=${details.id ?? details.payload?.id}` : undefined, issuesCount ? `issues=${issuesCount}` : undefined].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  if (profile.name === "pam_registry_compact") {
    const counts = asRecord(details.counts);
    const rows = findArray(details, ["agents"]) ?? findArray(details, ["prompts"]) ?? findArray(details, ["policies"]);
    return [status ? `status=${status}` : undefined, details.action ? `action=${details.action}` : undefined, details.kind ? `kind=${details.kind}` : undefined, rows ? `items=${rows.length}` : undefined, counts.errors ? `errors=${counts.errors}` : undefined].filter(Boolean).join(" · ") || compactToolSummary(result);
  }
  return undefined;
}

function appendCompactFacadeSections(lines: string[], result: any, details: Record<string, any>, profile: PamToolProfile): boolean {
  if (!profile.name || !["pam_run", "pam_scratchpad", "pam_flow", "pam_jobs", "pam_doctor", "pam_artifacts", "pam_registry_compact"].includes(profile.name)) return false;
  appendSection(lines, "Summary:", [compactFacadeProfileSummary(result, details, profile)]);
  appendSection(lines, "Status:", expandedOutcomeLines(details, undefined));
  appendSection(lines, "Refs:", expandedRefLines(details));
  if (profile.name === "pam_flow") {
    appendSection(lines, "Workflow:", [findArray(details, ["agents"])?.length ? `agents: ${findArray(details, ["agents"])!.join(", ")}` : undefined, findArray(details, ["flowShape"])?.length ? `shape: ${findArray(details, ["flowShape"])!.join(" → ")}` : undefined, details.sourceHash ? `sourceHash: ${details.sourceHash}` : details.preview?.sourceHash ? `sourceHash: ${details.preview.sourceHash}` : undefined].filter((line): line is string => Boolean(line)));
  }
  if (profile.name === "pam_scratchpad") {
    const snapshot = createScratchpadSnapshot(details);
    appendSection(lines, "Scratchpad:", renderScratchpadLines(snapshot, { showFinalOutput: false }).slice(1));
    if (snapshot.finalOutputPreview) appendSection(lines, "Final output:", previewLines(snapshot.finalOutputPreview, RESULT_PREVIEW_LINES, RESULT_PREVIEW_CHARS));
    const next = findArray(details, ["next"]);
    appendSection(lines, "Next:", next ? next.slice(0, 5).map((item: any) => {
      const record = asRecord(item);
      return [record.tool, record.action, record.id, record.description].filter(Boolean).map(value => compactValue(value, 120)).join(" · ");
    }) : []);
  }
  if (profile.name === "pam_doctor") {
    const counts = asRecord(details.counts);
    appendSection(lines, "Doctor:", [`scope: ${details.scope ?? "all"}`, `severity: ${details.severity ?? "unknown"}`, `ok: ${counts.ok ?? 0}`, `info: ${counts.info ?? 0}`, `warning: ${counts.warning ?? 0}`, `error: ${counts.error ?? 0}`]);
  }
  if (profile.name === "pam_artifacts") {
    appendSection(lines, "Artifacts:", [findArray(details.payload, ["reads"]) ? `refs read: ${findArray(details.payload, ["reads"])!.length}` : undefined, findArray(details.payload, ["found"]) ? `found: ${findArray(details.payload, ["found"])!.length}` : undefined, findArray(details, ["artifactRefs"]) ? `artifact refs: ${findArray(details, ["artifactRefs"])!.length}` : undefined, findArray(details, ["issues"]) ? `issues: ${findArray(details, ["issues"])!.length}` : undefined].filter((line): line is string => Boolean(line)));
  }
  if (profile.name === "pam_registry_compact") {
    const rows = findArray(details, ["agents"]) ?? findArray(details, ["prompts"]) ?? findArray(details, ["policies"]);
    appendSection(lines, "Registry:", [details.action ? `action: ${details.action}` : undefined, details.kind ? `kind: ${details.kind}` : undefined, rows ? `items: ${rows.length}` : undefined, details.counts ? `counts: ${safeJson(details.counts, 0)}` : undefined].filter((line): line is string => Boolean(line)));
  }
  appendSection(lines, "Activity:", expandedActivityLines(details));
  const output = firstContentText(result);
  if (output) lines.push("Output:", ...previewLines(output));
  return true;
}

function activityType(activity: any): string {
  const type = String(activity?.type ?? activity?.eventType ?? "event");
  const messageType = activity?.messageType ?? activity?.assistantMessageEvent?.type;
  return messageType ? `${type}.${messageType}` : type;
}

function activityCategory(item: any): "stream" | "tool" | "error" | "policy" | "durable" | "lifecycle" | "ignored" {
  const type = activityType(item).toLowerCase();
  const text = `${type} ${item?.status ?? ""} ${item?.severity ?? ""} ${item?.eventType ?? ""}`.toLowerCase();
  if (/message_update\.|(?:text|thinking)_delta$/.test(type)) return "stream";
  if (/error|fail|invalid|exception|timeout|cancel/.test(text)) return "error";
  if (/policy|gate|block/.test(text)) return "policy";
  if (/tool/.test(text) || item?.toolName) return "tool";
  if (/manifest|artifact|checkpoint|ledger|ref|storage|record/.test(text)) return "durable";
  if (/run|task|invoke|dispatch|start|complete|finish|queue|spawn|await|resume/.test(text)) return "lifecycle";
  return "ignored";
}

function expandedActivityLines(details: Record<string, any>): string[] {
  const activities = findArray(details, ["activities", "recentEvents"]);
  if (!activities?.length) return [];
  const counts = new Map<string, number>();
  const categories = new Map<string, number>();
  for (const item of activities) {
    counts.set(activityType(item), (counts.get(activityType(item)) ?? 0) + 1);
    const category = activityCategory(item);
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  const streamHidden = categories.get("stream") ?? 0;
  const filter = getPamActivityFilter();
  const includedCategories = filter === "errors" ? new Set(["error", "policy"])
    : filter === "tools" ? new Set(["tool"])
      : undefined;
  const categoryOrder = filter === "errors" ? ["error", "policy"] : filter === "tools" ? ["tool"] : ["tool", "error", "policy", "durable", "lifecycle", "ignored"];
  const categoryLines = categoryOrder.flatMap(category => {
    const count = categories.get(category) ?? 0;
    return count ? [`${category}: ${count}`] : [];
  });
  const typeLimit = filter === "forensic" ? 20 : ACTIVITY_TYPE_LIMIT;
  const countLines = filter === "significant" || filter === "errors" || filter === "tools" || filter === "none" ? [] : [...counts.entries()]
    .filter(([type]) => activityCategory({ type }) !== "stream")
    .sort((a, b) => b[1] - a[1])
    .slice(0, typeLimit)
    .map(([type, count]) => `${type}: ${count}`);
  const significantSource = activities
    .map((item: any) => ({ type: activityType(item), category: activityCategory(item), tool: item?.toolName, status: item?.status, severity: item?.severity }))
    .filter(item => item.category !== "stream" && item.category !== "ignored" && (!includedCategories || includedCategories.has(item.category)));
  const significant = significantSource
    .slice(0, filter === "forensic" ? 20 : SIGNIFICANT_EVENT_LIMIT)
    .map(item => `significant: ${[item.type, `category=${item.category}`, item.tool && `tool=${item.tool}`, item.status && `status=${item.status}`].filter(Boolean).join(" · ")}`);
  return [
    `events: ${activities.length} total`,
    streamHidden ? `stream deltas hidden: ${streamHidden}` : undefined,
    filter !== "none" ? `activity filter: ${filter}` : undefined,
    filter !== "none" ? `significant events: ${significantSource.length}` : undefined,
    ...(filter === "none" ? [] : categoryLines),
    ...countLines,
    ...significant
  ].filter((line): line is string => Boolean(line));
}

function expandedInspectLines(details: Record<string, any>, profile?: PamToolProfile): string[] {
  const nested = collectPamFields(details);
  const runId = details.runId ?? nested.runId;
  const invocationId = details.invocationId ?? nested.invocationId;
  const backgroundId = details.backgroundId ?? nested.backgroundId;
  const artifactId = details.artifactId ?? nested.artifactId;
  const manifest = manifestInfo(details, nested);
  const policyId = findScalar(details, ["policyId", "policy"]);
  const artifactPath = profile?.family === "artifact" ? findScalar(details, ["path"]) : undefined;
  const lines = [
    runId ? `pam_run_show runId=${runId}` : undefined,
    runId ? `/pam audit run --run ${runId}` : undefined,
    backgroundId ? `pam_agent_status backgroundId=${backgroundId}` : undefined,
    backgroundId && (profile?.name === "pam_spawn_agent" || profile?.name === "pam_agent_status") ? `pam_await_agent backgroundId=${backgroundId}` : undefined,
    backgroundId && (profile?.name === "pam_spawn_agent" || profile?.name === "pam_agent_status") ? `pam_interrupt_agent backgroundId=${backgroundId} mode=soft` : undefined,
    invocationId ? `pam_agent_status invocationId=${invocationId}` : undefined,
    invocationId ? `/pam inspect invocation:${invocationId}` : undefined,
    manifest.ref ? `/pam manifest ${manifest.ref}` : undefined,
    manifest.ref ? `/pam replay ${manifest.ref}` : undefined,
    policyId && invocationId ? `/pam policy explain invocation:${invocationId}` : policyId ? `/pam inspect policy:${stripRefPrefix(policyId, "policy")}` : undefined,
    artifactId ? `pam_artifact action=excerpt artifactId=${artifactId} maxBytes=4096` : undefined,
    artifactPath ? `pam_artifact action=excerpt path=${artifactPath} maxBytes=4096` : undefined
  ].filter((line): line is string => Boolean(line));
  return [...new Set(lines)];
}

export type PamToolDisplayMode = "normal" | "compact" | "expanded" | "debug" | "audit" | "copy-friendly" | "answer-only";
export type PamActivityFilter = "none" | "significant" | "errors" | "tools" | "all-counted" | "forensic";

const PAM_TOOL_DISPLAY_MODES: PamToolDisplayMode[] = ["normal", "compact", "expanded", "debug", "audit", "copy-friendly", "answer-only"];
const PAM_ACTIVITY_FILTERS: PamActivityFilter[] = ["none", "significant", "errors", "tools", "all-counted", "forensic"];
const pamModeStore = toolBox.createModeStore<PamToolDisplayMode>({ modes: PAM_TOOL_DISPLAY_MODES, defaultMode: "normal" });
let pamActivityFilter: PamActivityFilter = "all-counted";

export function getPamToolDisplayMode(): PamToolDisplayMode { return pamModeStore.get(); }
export function listPamToolDisplayModes(): PamToolDisplayMode[] { return pamModeStore.list(); }
export function setPamToolDisplayMode(mode: PamToolDisplayMode): PamToolDisplayMode { return pamModeStore.set(mode); }
export function cyclePamToolDisplayMode(): PamToolDisplayMode { return pamModeStore.cycle(); }
export function getPamActivityFilter(): PamActivityFilter { return pamActivityFilter; }
export function listPamActivityFilters(): PamActivityFilter[] { return [...PAM_ACTIVITY_FILTERS]; }
export function setPamActivityFilter(filter: PamActivityFilter): PamActivityFilter {
  if (!PAM_ACTIVITY_FILTERS.includes(filter)) throw new Error(`Unknown PAM activity filter: ${filter}`);
  pamActivityFilter = filter;
  return pamActivityFilter;
}

function compactProfileSummary(result: any, details: Record<string, any>, profile: PamToolProfile, isPartial?: boolean): string {
  const compactFacade = compactFacadeProfileSummary(result, details, profile, isPartial);
  if (compactFacade) return compactFacade;
  const nested = collectPamFields(details);
  if (isPartial) {
    const progress = findObject(details, ["progress"]);
    const agent = findScalar(details, ["agent", "agentId", "targetAgentId"]);
    const latest = findScalar(progress ?? details, ["latestEvent", "phase"]) ?? latestAgentProgress(details);
    const parts = [
      agent ? `agent=${agent}` : undefined,
      findScalar(details, ["status"]) ? `status=${findScalar(details, ["status"])}` : "running",
      details.runId ?? nested.runId ? `run=${details.runId ?? nested.runId}` : undefined,
      details.invocationId ?? nested.invocationId ? `invocation=${details.invocationId ?? nested.invocationId}` : undefined,
      latest ? `progress=${compactValue(latest, 120)}` : undefined
    ].filter((part): part is string => Boolean(part));
    return parts.length ? parts.join(" · ") : "tool running…";
  }
  const primaryId = details.backgroundId ?? nested.backgroundId ?? details.runId ?? nested.runId ?? details.invocationId ?? nested.invocationId;
  const timing = compactTiming(details);
  const responseSize = valueSize(firstContentText(result));
  let parts: (string | undefined)[] = [];
  if (isProfile(profile, "pam_run_typed")) {
    parts = [
      findScalar(details, ["agent", "agentId"]) ? `agent=${findScalar(details, ["agent", "agentId"])}` : undefined,
      normalizedResultStatus(details, undefined) === "completed" ? "output valid" : `output ${normalizedResultStatus(details, undefined)}`,
      primaryId ? `${details.runId ?? nested.runId ? "run" : "invocation"}=${primaryId}` : undefined
    ];
  } else if (isProfile(profile, "pam_run_parallel")) {
    const children = parallelChildren(details);
    const counts = parallelCounts(details, children);
    parts = [`tasks=${counts.total}`, `succeeded=${counts.succeeded}`, counts.failed ? `failed=${counts.failed}` : undefined];
  } else if (isAgentCallProfile(profile)) {
    const agent = findScalar(details, ["agent", "agentId", "targetAgentId"]);
    const status = findScalar(details, ["status"]);
    const resultLine = summarizePamFailure(details) ?? agentResultSummary(result, details);
    parts = [
      agent ? `agent=${agent}` : undefined,
      status ? `status=${status}` : undefined,
      findScalar(details, ["target"]) ? `target=${findScalar(details, ["target"])}` : undefined,
      primaryId ? `${details.runId ?? nested.runId ? "run" : "invocation"}=${primaryId}` : undefined,
      details.invocationId ?? nested.invocationId ? `invocation=${details.invocationId ?? nested.invocationId}` : undefined,
      timing ? `duration=${timing}` : undefined,
      resultLine ? `result=${compactValue(resultLine, 120)}` : responseSize ? `response=${responseSize}` : undefined
    ];
  } else if (profile.family === "agent" || profile.family === "bg") {
    parts = [
      findScalar(details, ["agent", "agentId", "targetAgentId"]) ? `agent=${findScalar(details, ["agent", "agentId", "targetAgentId"])}` : undefined,
      findScalar(details, ["target"]) ? `target=${findScalar(details, ["target"])}` : undefined,
      primaryId ? `${details.backgroundId ?? nested.backgroundId ? "background" : details.runId ?? nested.runId ? "run" : "invocation"}=${primaryId}` : undefined,
      details.invocationId ?? nested.invocationId ? `invocation=${details.invocationId ?? nested.invocationId}` : undefined,
      timing ? `duration=${timing}` : undefined,
      responseSize ? `response=${responseSize}` : undefined
    ];
  } else if (isProfile(profile, "pam_agents") || isProfile(profile, "pam_list_agents")) {
    const agents = findArray(details, ["agents"]);
    const active = agents?.filter((agent: any) => /running|active|enabled|sdk-bound/i.test(`${agent?.status ?? ""} ${agent?.session?.bindingStatus ?? ""}`)).length;
    const missing = agents?.filter((agent: any) => /missing/i.test(`${agent?.status ?? ""} ${agent?.session?.bindingStatus ?? ""}`) || (!agent?.session && profile.name === "pam_agents")).length;
    parts = [agents ? `agents=${agents.length}` : undefined, active ? `active=${active}` : undefined, missing ? `missing=${missing}` : undefined];
  }
  const filtered = [...new Set(parts.filter((part): part is string => Boolean(part)))];
  return filtered.length ? filtered.join(" · ") : compactToolSummary(result);
}

function isProfile(profile: PamToolProfile, name: string): boolean {
  return profile.name === name;
}

function appendBackgroundSpawnSections(lines: string[], details: Record<string, any>, context: any, profile: PamToolProfile): void {
  appendSection(lines, "Background invocation:", expandedRefLines(details).filter(line => /^(background|invocation|run|task):/.test(line)));
  appendSection(lines, "Outcome:", expandedOutcomeLines(details, context));
  appendSection(lines, "Timing:", expandedTimingLines(details));
  appendSection(lines, "How to continue:", expandedInspectLines(details, profile));
}

function appendBackgroundStatusSections(lines: string[], result: any, details: Record<string, any>, context: any, profile: PamToolProfile): void {
  appendSection(lines, "Status:", [...expandedRefLines(details).filter(line => /^(background|invocation|run|task):/.test(line)), ...expandedOutcomeLines(details, context)]);
  const text = firstContentText(result);
  const finalResponse = typeof details.finalResponse === "string" ? details.finalResponse : undefined;
  appendSection(lines, "Progress:", [
    finalResponse || text ? "final response: available" : "final response: not available yet",
    findScalar(details, ["lastEvent", "lastEventType", "eventType"]) ? `last event: ${findScalar(details, ["lastEvent", "lastEventType", "eventType"])}` : undefined
  ].filter((line): line is string => Boolean(line)));
  appendSection(lines, "Timing:", expandedTimingLines(details));
  if (finalResponse) lines.push("Final response:", ...previewLines(finalResponse));
  appendSection(lines, "Controls:", expandedInspectLines(details, profile));
}

function appendAgentListSections(lines: string[], details: Record<string, any>, profile: PamToolProfile): void {
  const agents = findArray(details, ["agents"]);
  if (!agents?.length) {
    appendSection(lines, profile.name === "pam_agents" ? "Agent sessions:" : "Agent definitions:", ["none"]);
    return;
  }
  const rows = agents.slice(0, TABLE_ROW_LIMIT).map((agent: any) => {
    const record = asRecord(agent);
    const session = asRecord(record.session);
    const id = record.agentId ?? record.id ?? record.name ?? "unknown";
    const status = record.status ?? session.bindingStatus ?? "unknown";
    const third = profile.name === "pam_agents"
      ? (session.sessionPath ?? session.bindingStatus ?? "no binding")
      : (record.currentRevisionId ?? record.kind ?? record.sourcePath ?? "");
    return `  ${tableCell(id, 32).padEnd(32)} ${tableCell(status, 12).padEnd(12)} ${tableCell(third, 80)}`;
  });
  const active = agents.filter((agent: any) => /running|active|enabled|sdk-bound/i.test(`${agent?.status ?? ""} ${agent?.session?.bindingStatus ?? ""}`)).length;
  const missing = agents.filter((agent: any) => /missing/i.test(`${agent?.status ?? ""} ${agent?.session?.bindingStatus ?? ""}`) || (!agent?.session && profile.name === "pam_agents")).length;
  const title = profile.name === "pam_agents" ? "Agent sessions:" : "Agent definitions:";
  const thirdHeader = profile.name === "pam_agents" ? "session" : "revision/kind";
  lines.push(title, `  ${"id".padEnd(32)} ${"status".padEnd(12)} ${thirdHeader}`, ...rows);
  if (agents.length > TABLE_ROW_LIMIT) lines.push(`  … ${agents.length - TABLE_ROW_LIMIT} more agent(s)`);
  appendSection(lines, "Summary:", [`total: ${agents.length}`, `active: ${active}`, `missing bindings: ${missing}`]);
}

function structuredOutputStatus(details: Record<string, any>): string | undefined {
  const structured = findObject(details, ["structuredOutput", "schema", "validation"]);
  return findScalar(structured ?? details, ["status", "outputStatus", "validationStatus", "failureKind"]);
}

function appendTypedRunSections(lines: string[], result: any, details: Record<string, any>): void {
  const output = details.output ?? findObject(details, ["output"]);
  const structuredStatus = structuredOutputStatus(details);
  const valid = normalizedResultStatus(details, undefined) === "completed" && !/invalid|fail|error/i.test(String(structuredStatus ?? ""));
  appendSection(lines, "Typed run:", [
    findScalar(details, ["agent", "agentId"]) ? `agent: ${findScalar(details, ["agent", "agentId"])}` : undefined,
    `input: ${findScalar(details, ["inputValid", "inputSchemaValid"]) ?? "schema valid"}`,
    `output: ${structuredStatus ?? (valid ? "schema valid" : "schema invalid")}`,
    output !== undefined ? "structured output: captured" : undefined
  ].filter((line): line is string => Boolean(line)));
  if (output !== undefined) lines.push("Output preview:", ...previewLines(safeJson(output, 2), STRUCTURED_OUTPUT_PREVIEW_LINES, STRUCTURED_OUTPUT_PREVIEW_CHARS));
  appendSection(lines, "Usage:", expandedUsageLines(details));
  appendSection(lines, "Budget:", expandedBudgetLines(details));
  appendSection(lines, "Durable references:", expandedRefLines(details));
  appendSection(lines, "Inspect with:", expandedInspectLines(details));
}

function parallelChildren(details: Record<string, any>): any[] {
  return findArray(details, ["children", "results", "tasks", "runs"]) ?? [];
}

function childStatus(child: any): string {
  return String(findScalar(child, ["status", "state", "failureKind"]) ?? "unknown");
}

function parallelCounts(details: Record<string, any>, children = parallelChildren(details)): { total: number; succeeded: number; failed: number } {
  const total = Number(details.total ?? details.taskCount ?? children.length) || children.length;
  const isFailed = (status: string) => /fail|error|invalid|timeout|cancel/i.test(status);
  const isSucceeded = (status: string) => !isFailed(status) && /succeed|complete|done|valid/i.test(status);
  const succeeded = Number(details.succeeded ?? details.successes ?? children.filter(child => isSucceeded(childStatus(child))).length) || 0;
  const failed = Number(details.failed ?? details.failures ?? children.filter(child => isFailed(childStatus(child))).length) || 0;
  return { total, succeeded, failed };
}

function appendAgentCallSections(lines: string[], result: any, details: Record<string, any>, context: any, profile: PamToolProfile): void {
  const refs = collectPamFields(details);
  const agent = findScalar(details, ["agent", "agentId", "targetAgentId"]);
  const status = context?.isError ? "error" : findScalar(details, ["status"]);
  const task = agentTaskSummary(details);
  const duration = compactTiming(details);
  const progress = context?.isPartial ? latestAgentProgress(details) ?? "starting agent session…" : undefined;
  const failure = summarizePamFailure(details);
  const summary = agentResultSummary(result, details);
  const outcome = [
    agent ? `agent: ${agent}` : undefined,
    status ? `status: ${status}` : undefined,
    findScalar(details, ["target"]) ? `target: ${findScalar(details, ["target"])}` : undefined,
    duration ? `duration: ${duration}` : undefined,
    task ? `task: ${task}` : undefined,
    progress ? `progress: ${progress}` : undefined
  ].filter((line): line is string => Boolean(line));
  appendSection(lines, "Agent call:", outcome);
  if (failure) lines.push("Failure:", `  ${failure}`);
  else if (summary) lines.push(profile.name === "pam_call_agent" ? "Response:" : "Result:", ...previewLines(summary, 5, 900));
  appendSection(lines, "Outcome:", expandedOutcomeLines(details, context));
  const manifest = manifestInfo(details, refs);
  appendSection(lines, "Refs:", [
    details.runId ?? refs.runId ? `run: ${details.runId ?? refs.runId}` : undefined,
    details.taskId ?? refs.taskId ? `task: ${details.taskId ?? refs.taskId}` : undefined,
    details.invocationId ?? refs.invocationId ? `invocation: ${details.invocationId ?? refs.invocationId}` : undefined,
    details.backgroundId ?? refs.backgroundId ? `background: ${details.backgroundId ?? refs.backgroundId}` : undefined,
    details.messageId ?? refs.messageId ? `message: ${details.messageId ?? refs.messageId}` : undefined,
    details.artifactId ?? refs.artifactId ? `artifact: ${details.artifactId ?? refs.artifactId}` : undefined,
    details.programRunId ?? refs.programRunId ? `programRun: ${details.programRunId ?? refs.programRunId}` : undefined,
    details.nodeRunId ?? refs.nodeRunId ? `nodeRun: ${details.nodeRunId ?? refs.nodeRunId}` : undefined,
    manifest.ref ? `manifest: ${manifest.ref}` : undefined,
    manifest.path ? `manifest path: ${manifest.path}` : undefined
  ].filter((line): line is string => Boolean(line)));
  if (profile.name === "pam_run_typed") appendSection(lines, "Structured output:", [structuredOutputStatus(details) ?? (details.output !== undefined ? "schema valid" : undefined)].filter((line): line is string => Boolean(line)));
  appendSection(lines, "Usage:", expandedUsageLines(details));
  appendSection(lines, "Activity:", expandedActivityLines(details));
  appendSection(lines, "Inspect:", expandedInspectLines(details, profile).slice(0, 8));
}

function appendPamStatusSections(lines: string[], details: Record<string, any>): void {
  const status = asRecord(details.status) as Record<string, any>;
  appendSection(lines, "Health counts:", [
    status.ok !== undefined ? `ok: ${status.ok}` : undefined,
    status.agents !== undefined ? `agents: ${status.agents}` : undefined,
    status.runs !== undefined ? `runs: ${status.runs}` : undefined,
    status.queued !== undefined ? `queued: ${status.queued}` : undefined,
    status.running !== undefined ? `running: ${status.running}` : undefined
  ].filter((line): line is string => Boolean(line)));
  appendSection(lines, "Attention:", [
    details.attention?.open !== undefined ? `open: ${details.attention.open}` : undefined,
    details.attention?.acknowledged !== undefined ? `acknowledged: ${details.attention.acknowledged}` : undefined,
    status.annotations !== undefined ? `annotations: ${status.annotations}` : undefined,
    status.gateState?.status ? `gate: ${status.gateState.status}` : undefined
  ].filter((line): line is string => Boolean(line)));
  appendSection(lines, "Queue/runs:", [
    status.queued !== undefined ? `queued: ${status.queued}` : undefined,
    status.running !== undefined ? `running: ${status.running}` : undefined,
    status.runs !== undefined ? `runs: ${status.runs}` : undefined,
    status.activeRun?.runId ? `active run: ${status.activeRun.runId}` : undefined
  ].filter((line): line is string => Boolean(line)));
  const recentEvents = findArray(details, ["recentEvents"]);
  if (recentEvents?.length) {
    lines.push("Recent significant events:");
    for (const event of recentEvents.slice(-SIGNIFICANT_EVENT_LIMIT)) {
      const record = asRecord(event);
      lines.push(`  ${[record.eventType ?? record.type ?? "event", record.status && `status=${record.status}`, record.severity && `severity=${record.severity}`, record.runId && `run=${record.runId}`].filter(Boolean).join(" · ")}`);
    }
  }
}

function appendParallelSections(lines: string[], details: Record<string, any>): void {
  const children = parallelChildren(details);
  const counts = parallelCounts(details, children);
  appendSection(lines, "Parallel run:", [`total: ${counts.total}`, `succeeded: ${counts.succeeded}`, `failed: ${counts.failed}`, details.maxConcurrency !== undefined ? `max concurrency: ${details.maxConcurrency}` : undefined].filter((line): line is string => Boolean(line)));
  appendSection(lines, "Usage:", expandedUsageLines(details));
  appendSection(lines, "Budget:", expandedBudgetLines(details));
  if (children.length) {
    const sorted = [...children].sort((a, b) => Number(!/fail|error|invalid|timeout|cancel/i.test(childStatus(a))) - Number(!/fail|error|invalid|timeout|cancel/i.test(childStatus(b))));
    lines.push("Children:");
    for (const child of sorted.slice(0, TABLE_ROW_LIMIT)) {
      const status = childStatus(child);
      const glyph = statusGlyph(normalizedResultStatus(asRecord(child), undefined));
      const id = findScalar(child, ["agent", "agentId", "name", "taskId", "invocationId", "runId"]) ?? "child";
      const invocation = findScalar(child, ["invocationId", "runId", "taskId"]);
      lines.push(`  ${glyph} ${tableCell(id, 24).padEnd(24)} ${[invocation, status].filter(Boolean).join(" · ")}`);
    }
    if (children.length > TABLE_ROW_LIMIT) lines.push(`  … ${children.length - TABLE_ROW_LIMIT} more child task(s)`);
  }
  const failedChild = children.find(child => /fail|error|invalid|timeout|cancel/i.test(childStatus(child)));
  appendSection(lines, "Inspect failed:", failedChild ? expandedInspectLines(asRecord(failedChild)) : []);
}

function appendAuditSections(lines: string[], details: Record<string, any>): void {
  const manifest = manifestInfo(details);
  const session = sessionInfo(details);
  const policyDecision = findObject(details, ["policyDecision", "decision", "gateDecision"]);
  const replay = findObject(details, ["replay", "replayEligibility"]);
  const promptSnapshot = findObject(details, ["promptSnapshot", "promptSnapshotRef", "promptRef"]);
  const policyId = findScalar(details, ["policyId", "policy"]);
  const policyHash = findScalar(details, ["policyHash"]);
  const replayEligible = scalar(replay?.eligible) ?? findScalar(details, ["replayEligible", "replayable"]);
  const replayReason = scalar(replay?.reason) ?? scalar(replay?.disabledReason) ?? findScalar(details, ["replayReason", "replayDisabledReason", "replayStatus"]);
  const promptRef = scalar(promptSnapshot?.ref) ?? scalar(promptSnapshot?.id) ?? findScalar(details, ["promptSnapshotRef", "promptSnapshotId"]);
  const promptHash = scalar(promptSnapshot?.sha256) ?? scalar(promptSnapshot?.hash) ?? findScalar(details, ["promptSnapshotSha256", "promptSnapshotHash", "promptHash"]);
  appendSection(lines, "Audit:", [
    manifest.ref ? `manifest: ${manifest.ref}` : undefined,
    manifest.path ? `manifest path: ${manifest.path}` : undefined,
    manifest.hash ? `manifest sha256: ${manifest.hash}` : undefined,
    promptRef ? `prompt snapshot: ${promptRef}` : undefined,
    promptHash ? `prompt snapshot sha256: ${promptHash}` : undefined,
    policyId ? `policy: ${policyId}` : undefined,
    policyHash ? `policy hash: ${policyHash}` : undefined,
    policyDecision?.status ? `policy decision: ${policyDecision.status}` : undefined,
    policyDecision?.reason ? `policy reason: ${policyDecision.reason}` : undefined,
    replayEligible !== undefined ? `replay: ${String(replayEligible) === "true" ? "eligible" : String(replayEligible) === "false" ? "not eligible" : replayEligible}` : undefined,
    replayReason ? `replay reason: ${replayReason}` : undefined,
    session.ref ? `session: ${session.ref}` : undefined,
    session.path ? `session path: ${session.path}` : undefined
  ].filter((line): line is string => Boolean(line)));
}

function copyFriendlyLines(result: any, details: Record<string, any>, profile: PamToolProfile, status: string): string[] {
  return [
    "PAM Invocation Summary",
    `- Tool: ${profile.label}`,
    `- Family: ${profile.family}`,
    `- Status: ${status}`,
    ...expandedOutcomeLines(details, undefined).map(line => `- ${line}`),
    ...expandedRefLines(details).map(line => `- ${line}`),
    firstContentText(result) ? `- Summary: ${compactValue(oneLine(firstContentText(result)), 240)}` : undefined
  ].filter((line): line is string => Boolean(line));
}

function appendExpandedResultSections(lines: string[], result: any, details: Record<string, any>, context: any, profile: PamToolProfile): void {
  if (appendCompactFacadeSections(lines, result, details, profile)) return;
  if (isProfile(profile, "pam_spawn_agent")) return appendBackgroundSpawnSections(lines, details, context, profile);
  if (isProfile(profile, "pam_agent_status")) return appendBackgroundStatusSections(lines, result, details, context, profile);
  if (isProfile(profile, "pam_status")) return appendPamStatusSections(lines, details);
  if (isProfile(profile, "pam_agents") || isProfile(profile, "pam_list_agents")) return appendAgentListSections(lines, details, profile);
  if (isProfile(profile, "pam_run_typed")) return appendTypedRunSections(lines, result, details);
  if (isAgentCallProfile(profile)) return appendAgentCallSections(lines, result, details, context, profile);
  if (isProfile(profile, "pam_run_parallel")) return appendParallelSections(lines, details);
  const text = firstContentText(result);
  const responseFirst = isProfile(profile, "pam_call_agent");
  if (responseFirst && text) lines.push("Response:", ...previewLines(text));
  appendSection(lines, "Outcome:", expandedOutcomeLines(details, context));
  appendSection(lines, "Durable references:", expandedRefLines(details));
  appendSection(lines, "Timing:", expandedTimingLines(details));
  appendSection(lines, "Usage:", expandedUsageLines(details));
  appendSection(lines, "Budget:", expandedBudgetLines(details));
  appendSection(lines, "Activity:", expandedActivityLines(details));
  if (!responseFirst && text) lines.push("Output:", ...previewLines(text));
  appendSection(lines, "Inspect with:", expandedInspectLines(details, profile));
}

function rawLinesToSections(lines: string[]): toolBox.ToolBoxSection[] {
  const sections: toolBox.ToolBoxSection[] = [];
  let current: toolBox.ToolBoxSection | undefined;
  for (const line of lines) {
    if (/^[^\s].*:$/.test(line)) {
      current = { title: line, lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { title: "Details:", lines: [] };
      sections.push(current);
    }
    current.lines.push(line.startsWith("  ") ? line.slice(2) : line);
  }
  return sections.filter(section => section.lines.length);
}

function pamToolBoxProfile(config?: PamToolRendererConfig): PamToolProfile {
  const profile = pamToolProfile(config);
  return {
    ...profile,
    argPriority: PAM_CALL_ARG_PRIORITY,
    answerOnly: profile.name === "pam_call_agent",
    lineStyle: pamStyledLine,
    splitNarrowLine: pamNarrowLines,
    status: ctx => {
      const status = normalizedResultStatus(ctx.details as Record<string, any>, ctx.context, ctx.options.isPartial);
      return { status, glyph: `${statusGlyph(status)} PAM`, themeToken: statusThemeToken(status) };
    },
    summarize: ctx => compactProfileSummary(ctx.result, ctx.details as Record<string, any>, profile, ctx.options.isPartial),
    sections: [ctx => {
      const raw: string[] = [];
      appendExpandedResultSections(raw, ctx.result, ctx.details as Record<string, any>, ctx.context, profile);
      return rawLinesToSections(raw);
    }],
    auditSections: [ctx => {
      const raw: string[] = [];
      appendAuditSections(raw, ctx.details as Record<string, any>);
      return rawLinesToSections(raw);
    }],
    copyLines: ctx => copyFriendlyLines(ctx.result, ctx.details as Record<string, any>, profile, ctx.status)
  };
}

function createPamToolBoxRenderers(profile: PamToolProfile) {
  return toolBox.createRenderers({
    modeStore: pamModeStore,
    profile,
    defaultArgPriority: PAM_CALL_ARG_PRIORITY,
    getDetails: result => asRecord((result as any)?.details),
    getText: firstContentText,
    activityItems: details => findArray(details, ["activities", "recentEvents"]),
    activityType: activityType
  });
}

export function pamToolCallRenderer(config?: PamToolRendererConfig) {
  return createPamToolBoxRenderers(pamToolBoxProfile(config)).renderCall;
}

export function pamToolResultRenderer(result: any, { expanded, isPartial, profile: suppliedProfile }: { expanded?: boolean; isPartial?: boolean; profile?: PamToolProfile } = {}, theme?: any, context?: any) {
  const profile = suppliedProfile ? pamToolBoxProfile(suppliedProfile) : pamToolBoxProfile();
  return createPamToolBoxRenderers(profile).renderResult(result, { expanded, isPartial }, theme, context);
}

export function pamToolRenderers(config?: PamToolRendererConfig) {
  const renderers = createPamToolBoxRenderers(pamToolBoxProfile(config));
  return {
    renderCall: renderers.renderCall,
    renderResult: renderers.renderResult
  };
}
