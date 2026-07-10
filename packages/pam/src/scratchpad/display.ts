import type { PamScratchpadStatus, PamScratchpadWorktreeScope } from "./types";

export type ScratchpadDisplayStatus = PamScratchpadStatus | "preview_ok" | "preview_issues" | "running" | "missing" | "unknown";

export interface ScratchpadChildSnapshot {
  id: number;
  agentId: string;
  label?: string;
  status: string;
  phase?: string;
  policy?: string;
  runId?: string;
  taskId?: string;
  invocationId?: string;
  worktreeScope?: PamScratchpadWorktreeScope;
}

export interface ScratchpadInlineAgentSnapshot {
  localId: string;
  agentId?: string;
  policy?: string;
  model?: string;
}

export interface ScratchpadPhaseSnapshot {
  title: string;
  status?: string;
  observationRef?: string;
}

export interface ScratchpadSnapshot {
  action?: "preview" | "run" | "show";
  status: ScratchpadDisplayStatus;
  ok?: boolean;
  sourceHash?: string;
  programRunId?: string;
  currentPhase?: string;
  phases: ScratchpadPhaseSnapshot[];
  children: ScratchpadChildSnapshot[];
  inlineAgents: ScratchpadInlineAgentSnapshot[];
  logs: string[];
  agents: string[];
  missingAgents: string[];
  flowShape: string[];
  evidenceRefs: string[];
  observationRefs: string[];
  finalOutputRefs: unknown[];
  finalOutputPreview?: string;
  warningCount: number;
  diagnosticCount: number;
  issueCount: number;
  eventCount: number;
}

export interface ScratchpadDisplayOptions {
  maxChildren?: number;
  maxInlineAgents?: number;
  maxLogs?: number;
  showFinalOutput?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringValue(value: unknown): string | undefined {
  if (["string", "number", "boolean"].includes(typeof value)) return String(value);
  return undefined;
}

function stringArray(value: unknown): string[] {
  return array(value).flatMap(item => {
    const text = stringValue(item);
    return text ? [text] : [];
  });
}

function shorten(value: string, limit = 64): string {
  return value.length > limit ? `${value.slice(0, Math.max(0, limit - 1))}…` : value;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function statusLabel(status: string): string {
  switch (status) {
    case "preview_ok": return "preview ok";
    case "preview_issues": return "preview issues";
    case "succeeded": return "succeeded";
    case "output_invalid": return "output invalid";
    default: return status || "unknown";
  }
}

function doneStatus(status: string): boolean {
  return /^(?:succeeded|success|done|completed|ok)$/i.test(status);
}

function runningStatus(status: string): boolean {
  return /running|queued|pending|active|started/i.test(status);
}

function errorStatus(status: string): boolean {
  return /fail|error|invalid|timeout|block|cancel|missing/i.test(status);
}

function statusIcon(status: string): string {
  if (doneStatus(status) || status === "preview_ok") return "✓";
  if (runningStatus(status)) return "●";
  if (errorStatus(status) || status === "preview_issues") return status === "blocked" || status === "timeout" ? "!" : "✗";
  return "○";
}

function childLabel(child: ScratchpadChildSnapshot): string {
  const label = child.label && child.label !== child.agentId ? `${child.label} (${child.agentId})` : child.agentId;
  return shorten(label, 56);
}

function worktreeSuffix(scope: PamScratchpadWorktreeScope | undefined): string | undefined {
  if (!scope) return undefined;
  const introduced = scope.changedPathsIntroduced ?? [];
  const cleared = scope.changedPathsCleared ?? [];
  const dirty = scope.dirtyAfter ? "dirty" : scope.dirtyBefore && !scope.dirtyAfter ? "cleaned" : undefined;
  if (!dirty && !introduced.length && !cleared.length && !scope.summaryChanged) return undefined;
  const paths = introduced.length ? introduced : cleared;
  const pathText = paths.slice(0, 3).map(path => shorten(path, 36)).join(", ");
  const more = paths.length > 3 ? ` +${paths.length - 3} more` : "";
  const count = introduced.length ? `+${introduced.length}` : cleared.length ? `-${cleared.length}` : scope.summaryChanged ? "changed" : "";
  return [dirty, count ? `${count} paths` : undefined, pathText ? `${pathText}${more}` : undefined].filter(Boolean).join(" ");
}

function childSuffix(child: ScratchpadChildSnapshot): string {
  const refs = [
    worktreeSuffix(child.worktreeScope),
    child.runId ? `run ${shorten(child.runId, 28)}` : undefined,
    child.invocationId ? `invocation ${shorten(child.invocationId, 28)}` : undefined,
    child.taskId ? `task ${shorten(child.taskId, 28)}` : undefined,
    child.policy ? `policy ${child.policy}` : undefined,
  ].filter(Boolean);
  return refs.length ? ` · ${refs.join(" · ")}` : "";
}

function phaseTitle(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  const record = asRecord(value);
  return stringValue(record.title) ?? stringValue(record.name) ?? stringValue(record.summary);
}

function normalizePhase(value: unknown): ScratchpadPhaseSnapshot | undefined {
  const title = phaseTitle(value);
  if (!title) return undefined;
  const record = asRecord(value);
  return { title, status: stringValue(record.status), observationRef: stringValue(record.observationRef) };
}

function normalizeChild(value: unknown, index: number): ScratchpadChildSnapshot | undefined {
  const record = asRecord(value);
  const agentId = stringValue(record.agentId) ?? stringValue(record.agent) ?? stringValue(record.target) ?? stringValue(record.id) ?? `child-${index + 1}`;
  const worktreeScope = isRecord(record.worktreeScope) ? record.worktreeScope as unknown as PamScratchpadWorktreeScope : undefined;
  return {
    id: index + 1,
    agentId,
    label: stringValue(record.label),
    status: stringValue(record.status) ?? "unknown",
    phase: stringValue(record.phase),
    policy: stringValue(record.policy),
    runId: stringValue(record.runId),
    taskId: stringValue(record.taskId),
    invocationId: stringValue(record.invocationId),
    worktreeScope,
  };
}

function normalizeInlineAgent(value: unknown): ScratchpadInlineAgentSnapshot | undefined {
  if (typeof value === "string") return { localId: value };
  const record = asRecord(value);
  const localId = stringValue(record.localId) ?? stringValue(record.id) ?? stringValue(record.agentId);
  if (!localId) return undefined;
  return { localId, agentId: stringValue(record.agentId), policy: stringValue(record.policy), model: stringValue(record.model) };
}

function logMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  const record = asRecord(value);
  return stringValue(record.message) ?? stringValue(record.summary);
}

export function createScratchpadSnapshot(detailsInput: Record<string, unknown>): ScratchpadSnapshot {
  const details = asRecord(detailsInput);
  const preview = asRecord(details.preview);
  const action = stringValue(details.action) as ScratchpadSnapshot["action"] | undefined;
  const sourceHash = stringValue(details.sourceHash) ?? stringValue(preview.sourceHash);
  const ok = typeof details.ok === "boolean" ? details.ok : typeof preview.ok === "boolean" ? preview.ok : undefined;
  const rawStatus = stringValue(details.status);
  const status: ScratchpadDisplayStatus = rawStatus ? rawStatus as ScratchpadDisplayStatus : ok === undefined ? "unknown" : ok ? "preview_ok" : "preview_issues";
  const phases = array(details.phases).map(normalizePhase).filter((value): value is ScratchpadPhaseSnapshot => !!value);
  const children = array(details.childInvocationRefs).map(normalizeChild).filter((value): value is ScratchpadChildSnapshot => !!value);
  const inlineAgents = (array(details.inlineAgentRefs).length ? array(details.inlineAgentRefs) : array(details.inlineAgents)).map(normalizeInlineAgent).filter((value): value is ScratchpadInlineAgentSnapshot => !!value);
  const logs = array(details.logs).map(logMessage).filter((value): value is string => !!value);
  const currentPhase = /running|queued|pending/i.test(status) ? phases.at(-1)?.title : undefined;
  const warnings = array(details.warnings).length ? array(details.warnings) : array(preview.warnings);
  const validation = asRecord(details.validation ?? preview.validation);
  const diagnostics = array(validation.diagnostics);
  const finalOutputRefs = array(details.finalOutputRefs);
  const eventRefs = array(details.eventRefs);
  return {
    action,
    status,
    ok,
    sourceHash,
    programRunId: stringValue(details.programRunId),
    currentPhase,
    phases,
    children,
    inlineAgents,
    logs,
    agents: unique(stringArray(details.agents).length ? stringArray(details.agents) : stringArray(preview.agents)),
    missingAgents: unique(stringArray(details.missingAgents).length ? stringArray(details.missingAgents) : stringArray(preview.missingAgents)),
    flowShape: stringArray(details.flowShape).length ? stringArray(details.flowShape) : stringArray(preview.flowShape),
    evidenceRefs: stringArray(details.evidenceRefs),
    observationRefs: stringArray(details.observationRefs),
    finalOutputRefs,
    finalOutputPreview: stringValue(details.finalOutputPreview),
    warningCount: warnings.length,
    diagnosticCount: diagnostics.length,
    issueCount: array(details.issues).length,
    eventCount: eventRefs.length,
  };
}

export function renderScratchpadLines(snapshot: ScratchpadSnapshot, options: ScratchpadDisplayOptions = {}): string[] {
  const maxChildren = options.maxChildren ?? 8;
  const maxInlineAgents = options.maxInlineAgents ?? 4;
  const maxLogs = options.maxLogs ?? 2;
  const done = snapshot.children.filter(child => doneStatus(child.status)).length;
  const running = snapshot.children.filter(child => runningStatus(child.status)).length;
  const errors = snapshot.children.filter(child => errorStatus(child.status)).length;
  const childSummary = snapshot.children.length
    ? ` (${done}/${snapshot.children.length} children done${running ? `, ${running} running` : ""}${errors ? `, ${errors} issues` : ""})`
    : snapshot.agents.length && snapshot.action === "preview" ? ` (${snapshot.agents.length} agent${snapshot.agents.length === 1 ? "" : "s"})` : "";
  const ids = [
    snapshot.programRunId ? `programRun ${shorten(snapshot.programRunId, 40)}` : undefined,
    snapshot.sourceHash ? `source ${snapshot.sourceHash.slice(0, 12)}` : undefined,
  ].filter(Boolean).join(" · ");
  const lines = [`◆ Scratchpad: ${statusLabel(snapshot.status)}${childSummary}${ids ? ` · ${ids}` : ""}`];

  if (snapshot.flowShape.length) lines.push(`  shape: ${snapshot.flowShape.join(" → ")}`);
  if (snapshot.agents.length) lines.push(`  agents: ${snapshot.agents.map(agent => shorten(agent, 48)).join(", ")}`);
  if (snapshot.missingAgents.length) lines.push(`  missing: ${snapshot.missingAgents.map(agent => shorten(agent, 48)).join(", ")}`);

  const phaseNames = unique([
    ...snapshot.phases.map(phase => phase.title),
    ...snapshot.children.flatMap(child => child.phase ? [child.phase] : []),
    ...(snapshot.currentPhase ? [snapshot.currentPhase] : []),
  ]);
  const renderedChildren = new Set<ScratchpadChildSnapshot>();
  for (const phase of phaseNames) {
    const children = snapshot.children.filter(child => child.phase === phase);
    for (const child of children) renderedChildren.add(child);
    const phaseRecord = snapshot.phases.find(item => item.title === phase);
    const phaseDone = children.filter(child => doneStatus(child.status)).length;
    const phaseRunning = children.filter(child => runningStatus(child.status)).length;
    const phaseErrors = children.filter(child => errorStatus(child.status)).length;
    const marker = phaseRunning || snapshot.currentPhase === phase ? "▶" : phaseErrors ? "!" : "✓";
    lines.push(`  ${marker} ${shorten(phase, 64)} ${phaseDone}/${children.length}${phaseRecord?.status ? ` · ${phaseRecord.status}` : ""}${phaseRunning ? ` · ${phaseRunning} running` : ""}${phaseErrors ? ` · ${phaseErrors} issues` : ""}`);
    for (const child of children.slice(-maxChildren)) lines.push(`    #${child.id} ${statusIcon(child.status)} ${childLabel(child)}${childSuffix(child)}`);
    if (children.length > maxChildren) lines.push(`    … ${children.length - maxChildren} earlier child call(s)`);
  }

  const unphased = snapshot.children.filter(child => !renderedChildren.has(child));
  if (unphased.length) {
    lines.push("  Children:");
    for (const child of unphased.slice(-maxChildren)) lines.push(`    #${child.id} ${statusIcon(child.status)} ${childLabel(child)}${childSuffix(child)}`);
    if (unphased.length > maxChildren) lines.push(`    … ${unphased.length - maxChildren} earlier child call(s)`);
  }

  const visibleInlineAgents = snapshot.inlineAgents.slice(-maxInlineAgents);
  if (visibleInlineAgents.length) {
    lines.push("  Inline agents:");
    for (const agent of visibleInlineAgents) {
      const target = agent.agentId && agent.agentId !== agent.localId ? ` → ${shorten(agent.agentId, 48)}` : "";
      const suffix = [agent.policy, agent.model].filter(Boolean).join(" · ");
      lines.push(`    ${shorten(agent.localId, 40)}${target}${suffix ? ` · ${suffix}` : ""}`);
    }
    if (snapshot.inlineAgents.length > visibleInlineAgents.length) lines.push(`    … ${snapshot.inlineAgents.length - visibleInlineAgents.length} earlier inline agent(s)`);
  }

  const refParts = [
    snapshot.evidenceRefs.length ? `evidence=${snapshot.evidenceRefs.length}` : undefined,
    snapshot.observationRefs.length ? `observations=${snapshot.observationRefs.length}` : undefined,
    snapshot.finalOutputRefs.length ? `finalOutputs=${snapshot.finalOutputRefs.length}` : undefined,
    snapshot.eventCount ? `events=${snapshot.eventCount}` : undefined,
  ].filter(Boolean);
  if (refParts.length) lines.push(`  refs: ${refParts.join(" · ")}`);
  const issueParts = [
    snapshot.warningCount ? `warnings=${snapshot.warningCount}` : undefined,
    snapshot.diagnosticCount ? `diagnostics=${snapshot.diagnosticCount}` : undefined,
    snapshot.issueCount ? `issues=${snapshot.issueCount}` : undefined,
  ].filter(Boolean);
  if (issueParts.length) lines.push(`  ${issueParts.join(" · ")}`);

  const visibleLogs = snapshot.logs.slice(-maxLogs);
  if (visibleLogs.length) {
    if (lines.length > 1) lines.push("");
    for (const log of visibleLogs) lines.push(`  log: ${shorten(log, 160)}`);
  }
  if (options.showFinalOutput && snapshot.finalOutputPreview) {
    lines.push("", "  final output:", ...snapshot.finalOutputPreview.split("\n").slice(0, 8).map(line => `    ${line}`));
  }
  return lines;
}

export function renderScratchpadText(snapshot: ScratchpadSnapshot, completed = false, options: ScratchpadDisplayOptions = {}): string {
  return [completed ? "PAM scratchpad completed" : "PAM scratchpad running", ...renderScratchpadLines(snapshot, options)].join("\n");
}
