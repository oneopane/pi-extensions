import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { id, now, redactJson, SCHEMA_VERSION, type MeshStore } from "./store";
import { RuntimeRepo } from "./core/storage/runtimeRepo";
import { createPamImprovementKitForServices } from "./integrations/improvementKit";
import type { Json, MeshEvent, MeshState } from "./core/types/runtime";

export interface OperationalReport {
  schemaVersion: string;
  artifactType: "operationalReport";
  artifactId: string;
  runId: string;
  producedBy: string;
  generatedAt: string;
  repoSnapshot: { workingDirectory: string };
  inputs: Json[];
  status: "projection-only";
  nextHandoff: Json;
  sourceOfTruth: false;
  redaction: { policyId: string; applied: boolean; redactedFields: string[]; notes: string };
  window: { since?: string; until?: string; eventCount: number };
  meshHealth: Json;
  auditTrends: Json;
  recurrentFailures: Json[];
  agentQuality: Json[];
  tokenCostBudgets: Json;
  improvementImpact: Json;
  artifactHealth: Json;
  durableGraph: Json;
}

async function loadEvents(store: MeshStore): Promise<MeshEvent[]> {
  const text = await readFile(store.eventsPath, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map(line => JSON.parse(line));
}
function inWindow(ev: MeshEvent, since?: string, until?: string): boolean { return (!since || ev.generatedAt >= since) && (!until || ev.generatedAt <= until); }
function groupCount<T extends string>(items: T[]): Record<T, number> { return items.reduce((acc, k) => { acc[k] = (acc[k] ?? 0) + 1; return acc; }, {} as Record<T, number>); }
function pct(n: number, d: number): number { return d ? Math.round((n / d) * 10000) / 100 : 0; }
function redacted<T>(value: T): { value: T; fields: string[] } { const fields: string[] = []; return { value: redactJson(value, fields) as T, fields }; }
async function loadArtifactJsons(store: MeshStore, state: MeshState, types: string[]): Promise<any[]> {
  const out: any[] = [];
  for (const artifact of Object.values(state.artifacts).filter(a => a.artifactType && types.includes(a.artifactType))) {
    try { out.push(JSON.parse(await readFile(resolve(store.cwd, artifact.path), "utf8"))); } catch { /* metadata-only or unavailable artifact */ }
  }
  return out;
}
async function loadInvocationPolicySnapshot(path?: string): Promise<any | undefined> {
  if (!path) return undefined;
  try {
    const manifest = JSON.parse(await readFile(path, "utf8"));
    return { invocationId: manifest.invocationId, policyId: manifest.policyId, policyHash: manifest.policyHash, availableTools: manifest.availableTools, enforcementSnapshot: manifest.policyEnforcementSnapshot ?? manifest.policyRenderedConfig };
  } catch { return undefined; }
}
function addCount(map: Record<string, number>, key: string | undefined, by = 1): void { if (!key) return; map[key] = (map[key] ?? 0) + by; }
function auditSignalSummary(audits: any[]): { gateStatus: Record<string, number>; protocolViolations: number; missingEvidence: number; gapCandidates: Record<string, number>; fixRecords: number; finalOutcomes: Record<string, number>; toolFailures: Record<string, number>; parserErrors: number; blockers: number; byAgent: Record<string, any> } {
  const summary = { gateStatus: {} as Record<string, number>, protocolViolations: 0, missingEvidence: 0, gapCandidates: {} as Record<string, number>, fixRecords: 0, finalOutcomes: {} as Record<string, number>, toolFailures: {} as Record<string, number>, parserErrors: 0, blockers: 0, byAgent: {} as Record<string, any> };
  const agentBucket = (agentId: string) => summary.byAgent[agentId] ??= { gateWarnFail: 0, missingEvidence: 0, toolFailures: 0, gapCandidates: 0, tokens: 0, cost: 0 };
  for (const audit of audits) {
    addCount(summary.finalOutcomes, audit.finalOutcome ?? audit.status);
    if (audit.artifactType === "gateResult") { const decision = audit.decision ?? audit.status; addCount(summary.gateStatus, decision); summary.blockers += Array.isArray(audit.blockingReasons) ? audit.blockingReasons.length : 0; for (const check of audit.checks ?? []) if (["fail", "blocked", "warn"].includes(check.status ?? check.decision)) addCount(summary.gapCandidates, check.gapId ?? check.id ?? check.checkId ?? `gate-${decision}`); }
    for (const gate of audit.gates ?? []) { addCount(summary.gateStatus, gate.status); if (gate.status === "warn" || gate.status === "fail") for (const t of audit.tasks ?? []) agentBucket(t.agentId).gateWarnFail++; }
    summary.protocolViolations += Array.isArray(audit.protocolViolations) ? audit.protocolViolations.length : 0;
    summary.missingEvidence += Array.isArray(audit.missingEvidence) ? audit.missingEvidence.length : 0;
    for (const missing of audit.missingEvidence ?? []) addCount(summary.gapCandidates, missing.evidenceId ?? missing.id ?? missing.type ?? "missing-evidence");
    summary.parserErrors += Array.isArray(audit.parserErrors) ? audit.parserErrors.length : Number(audit.rollup?.parseErrors ?? 0);
    summary.fixRecords += Array.isArray(audit.fixRecords) ? audit.fixRecords.length : 0;
    for (const gap of audit.gapCandidates ?? []) { addCount(summary.gapCandidates, gap.gapId ?? gap.id ?? "unknown-gap"); if (gap.blocking && !gap.fixId && !gap.acceptedRisk) summary.blockers++; for (const t of audit.tasks ?? []) agentBucket(t.agentId).gapCandidates++; }
    for (const failure of audit.toolFailures ?? []) addCount(summary.toolFailures, failure.toolName ?? failure.role ?? "tool-failure");
    for (const t of audit.tasks ?? []) { const b = agentBucket(t.agentId); b.missingEvidence += Array.isArray(audit.missingEvidence) ? audit.missingEvidence.length : 0; }
    for (const agent of audit.agents ?? []) agentBucket(agent.agentId ?? agent.id ?? "unknown");
  }
  return summary;
}

export async function buildOperationalReport(store: MeshStore, opts: { since?: string; until?: string; budgetTokens?: number; budgetCost?: number } = {}): Promise<OperationalReport> {
  const state = await store.load();
  const events = (await loadEvents(store)).filter(ev => inWindow(ev, opts.since, opts.until));
  const tasks = Object.values(state.tasks).filter(t => !opts.since || t.updatedAt >= opts.since).filter(t => !opts.until || t.updatedAt <= opts.until);
  const runs = Object.values(state.runs).filter(r => !opts.since || r.updatedAt >= opts.since).filter(r => !opts.until || r.updatedAt <= opts.until);
  const eventsByType = groupCount(events.map(e => e.eventType));
  const auditArtifacts = await loadArtifactJsons(store, state, ["sessionAudit", "runAudit", "gateResult"]);
  const auditSignals = auditSignalSummary(auditArtifacts);
  const dispatchFailures = events.filter(e => ["pi.dispatch.failed", "pi.dispatch.timeout", "task.blocked.depth_limit", "pi.dispatch.semantic_failure"].includes(e.eventType));
  const failureKeys = [
    ...dispatchFailures.map(e => `${e.eventType}:${(e.outputs?.[0] as any)?.agentId ?? "unknown"}`),
    ...Object.entries(auditSignals.toolFailures).flatMap(([key, count]) => Array(count).fill(`tool:${key}`)),
    ...Object.entries(auditSignals.gapCandidates).flatMap(([key, count]) => Array(count).fill(key.startsWith("missing") || key.includes("evidence") ? `missing-evidence:${key}` : `gap:${key}`)),
    ...Object.entries(auditSignals.gateStatus).filter(([status]) => status === "warn" || status === "fail").flatMap(([status, count]) => Array(count).fill(`gate:${status}`)),
    ...Array(auditSignals.parserErrors).fill("parser:parse-error"),
    ...Array(auditSignals.protocolViolations).fill("protocol:violation")
  ];
  const recurrentFailures = Object.entries(groupCount(failureKeys)).filter(([, count]) => count > 1).map(([key, count]) => ({ key, count, source: key.includes(":") && !key.startsWith("pi.") ? "audit artifacts" : "canonical mesh events", remediation: "inspect linked run/session audits; reports are not authoritative" }));
  const byAgent = Object.values(state.agents).map(agent => {
    const agentTasks = tasks.filter(t => t.agentId === agent.agentId);
    const succeeded = agentTasks.filter(t => t.status === "succeeded").length;
    const failed = agentTasks.filter(t => t.status === "failed" || t.status === "blocked").length;
    const auditEvents = events.filter(e => e.causality?.taskId && agentTasks.some(t => t.taskId === e.causality.taskId));
    const auditQuality = auditSignals.byAgent[agent.agentId] ?? { gateWarnFail: 0, missingEvidence: 0, toolFailures: 0, gapCandidates: 0, tokens: 0, cost: 0 };
    return { agentId: agent.agentId, role: agent.role, status: agent.status, tasks: agentTasks.length, successRatePct: pct(succeeded, agentTasks.length), failureRatePct: pct(failed, agentTasks.length), auditEventCount: auditEvents.length, gateWarnFailCount: auditQuality.gateWarnFail, missingEvidenceCount: auditQuality.missingEvidence, toolFailureCount: auditQuality.toolFailures, gapCandidateCount: auditQuality.gapCandidates };
  });
  let totalTokens = 0, totalCost = 0;
  for (const ev of events) for (const out of ev.outputs ?? []) { const any = out as any; totalTokens += Number(any?.usage?.totalTokens ?? any?.totalTokens ?? 0); totalCost += Number(any?.usage?.cost?.total ?? any?.cost?.total ?? any?.cost ?? 0); }
  const kit = createPamImprovementKitForServices();
  const [improvementCandidates, proposals] = await Promise.all([kit.improvements.listCandidates({ domain: "pam" }), kit.improvements.listProposals({ domain: "pam" })]);
  const improvementImpact = { candidates: improvementCandidates.length, proposals: proposals.length, approved: proposals.filter(p => p.lifecycle === "approved").length, verified: proposals.filter(p => p.lifecycle === "verified").length, rolledBack: proposals.filter(p => p.lifecycle === "rolledBack").length, safety: "Improvement Kit source of truth; no automatic prompt/skill/schema mutation" };
  const invocations = Object.values(state.invocations ?? {});
  const agentMessages = Object.values(state.agentMessages ?? {});
  const gateDecisions = Object.values(state.gateDecisions ?? {});
  const policySnapshots = (await Promise.all(invocations.map(i => loadInvocationPolicySnapshot(i.manifestRef?.path)))).filter(Boolean);
  const durableGraph = { invocations: invocations.length, messages: agentMessages.length, gateDecisions: gateDecisions.length, callEdges: invocations.map(i => ({ invocationId: i.invocationId, callerAgentId: i.callerAgentId, targetAgentId: i.targetAgentId, parentInvocationId: i.parentInvocationId, runId: i.runId, taskId: i.taskId, status: i.status, policyId: i.manifestRef ? policySnapshots.find((p: any) => p.invocationId === i.invocationId)?.policyId : undefined })), messageEdges: agentMessages.map(m => ({ messageId: m.messageId, fromAgentId: m.fromAgentId, toAgentId: m.toAgentId, runId: m.runId, invocationId: m.invocationId, status: m.status })), sessionRefs: Object.values(state.agents).map(a => ({ agentId: a.agentId, role: a.role, session: a.session })), gates: gateDecisions.map(g => ({ decisionId: g.decisionId, gateId: g.gateId, status: g.status, severity: g.severity, runId: g.runId, taskId: g.taskId, invocationId: g.invocationId })), policySnapshots };
  const raw = { schemaVersion: SCHEMA_VERSION, artifactType: "operationalReport" as const, artifactId: id("operational-report"), runId: "mesh-operations", producedBy: "persistent-agent-mesh", generatedAt: now(), repoSnapshot: { workingDirectory: store.cwd }, inputs: [{ store: store.dir, since: opts.since, until: opts.until } as Json], status: "projection-only" as const, nextHandoff: { suggestedAgent: "validator" }, sourceOfTruth: false as const, redaction: { policyId: "PAM-REDACTION-0", applied: false, redactedFields: [], notes: "Report is a redacted projection over canonical state/events/artifacts and must not be used as source of truth." }, window: { since: opts.since, until: opts.until, eventCount: events.length }, meshHealth: { agents: Object.keys(state.agents).length, enabledAgents: Object.values(state.agents).filter(a => a.status === "enabled").length, runs: runs.length, queued: state.inbox.length, runningOrOutbox: state.outbox.length, tasksByStatus: groupCount(tasks.map(t => t.status)), runStatus: groupCount(runs.map(r => r.status)) }, auditTrends: { eventsByType, sessionAudits: Object.values(state.artifacts).filter(a => a.artifactType === "sessionAudit").length, runAudits: Object.values(state.artifacts).filter(a => a.artifactType === "runAudit").length, gateResults: Object.values(state.artifacts).filter(a => a.artifactType === "gateResult").length, gateStatus: { ...auditSignals.gateStatus, ...groupCount(gateDecisions.map(g => g.status)) }, protocolViolations: auditSignals.protocolViolations, missingEvidence: auditSignals.missingEvidence, parserErrors: auditSignals.parserErrors, gapCandidates: auditSignals.gapCandidates, fixRecords: auditSignals.fixRecords, unresolvedBlockers: auditSignals.blockers, finalOutcomes: auditSignals.finalOutcomes, annotationsBySeverity: {}, annotationsByClassification: {} }, recurrentFailures, agentQuality: byAgent, tokenCostBudgets: { observedTokens: totalTokens, observedCost: Math.round(totalCost * 10000) / 10000, tokenBudget: opts.budgetTokens, costBudget: opts.budgetCost, tokenBudgetUsedPct: opts.budgetTokens ? pct(totalTokens, opts.budgetTokens) : undefined, costBudgetUsedPct: opts.budgetCost ? pct(totalCost, opts.budgetCost) : undefined, note: "Only usage/cost fields present in canonical events are counted." }, improvementImpact, artifactHealth: { artifacts: Object.keys(state.artifacts).length, attachments: Object.keys(state.attachments).length, metadataOnly: Object.values(state.artifacts).filter(a => a.policyDecision === "metadata-only").length }, durableGraph };
  const safe = redacted(raw);
  safe.value.redaction.applied = safe.fields.length > 0;
  safe.value.redaction.redactedFields = safe.fields;
  return safe.value;
}

export async function writeOperationalReport(store: MeshStore, opts: { outDir?: string; since?: string; until?: string; budgetTokens?: number; budgetCost?: number } = {}): Promise<{ path: string; report: OperationalReport }> {
  const report = await buildOperationalReport(store, opts);
  const outDir = opts.outDir ?? join(store.dir, "reports");
  await mkdir(outDir, { recursive: true });
  const path = join(outDir, `${report.artifactId}.json`);
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`);
  await new RuntimeRepo(store).linkArtifact({ artifactId: report.artifactId, path, artifactType: "operationalReport", mimeType: "application/json" });
  return { path, report };
}

export async function buildLiveRunProjection(store: MeshStore, runId: string): Promise<Json> {
  const state: MeshState = await store.load();
  const events = (await loadEvents(store)).filter(e => e.runId === runId || e.causality?.runId === runId);
  const run = state.runs[runId];
  return redacted({ schemaVersion: SCHEMA_VERSION, artifactType: "liveRunProjection", runId, sourceOfTruth: false, generatedAt: now(), run, tasks: Object.values(state.tasks).filter(t => t.runId === runId).map(t => ({ taskId: t.taskId, agentId: t.agentId, status: t.status, depth: t.depth, remainingDepth: t.remainingDepth, updatedAt: t.updatedAt })), invocations: Object.values(state.invocations ?? {}).filter(i => i.runId === runId).map(i => ({ invocationId: i.invocationId, callerAgentId: i.callerAgentId, targetAgentId: i.targetAgentId, parentInvocationId: i.parentInvocationId, taskId: i.taskId, status: i.status, session: i.session })), messages: Object.values(state.agentMessages ?? {}).filter(m => m.runId === runId).map(m => ({ messageId: m.messageId, fromAgentId: m.fromAgentId, toAgentId: m.toAgentId, status: m.status, invocationId: m.invocationId })), gates: Object.values(state.gateDecisions ?? {}).filter(g => g.runId === runId).map(g => ({ decisionId: g.decisionId, gateId: g.gateId, status: g.status, severity: g.severity, invocationId: g.invocationId })), recentEvents: events.slice(-20).map(e => ({ eventId: e.eventId, eventType: e.eventType, generatedAt: e.generatedAt, causality: e.causality })) }).value as Json;
}
