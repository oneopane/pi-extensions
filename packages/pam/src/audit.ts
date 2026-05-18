// P11/P12/P13: session/run audit artifacts and default gates.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { MeshEvent, MeshState } from "./core/types/runtime";
import { MeshStore, now, SCHEMA_VERSION } from "./store";
import { RuntimeRepo } from "./core/storage/runtimeRepo";
import { parsePiSession } from "./sessionParser";

async function events(store: MeshStore): Promise<MeshEvent[]> { const text = await readFile(store.eventsPath, "utf8").catch(() => ""); return text.split("\n").filter(Boolean).map(l => JSON.parse(l)); }
function envelope(type: string, id: string, runId: string, cwd: string, inputs: unknown[]) { return { schemaVersion: SCHEMA_VERSION, artifactType: type, artifactId: id, runId, producedBy: "persistent-agent-mesh", generatedAt: now(), repoSnapshot: { workingDirectory: cwd }, inputs, status: "generated", nextHandoff: { suggestedAgent: "reviewer" } }; }
function stableId(prefix: string, value: string): string { return `${prefix}-${createHash("sha256").update(value).digest("hex").slice(0, 16)}`; }
function aggregateInquiryIsolation(inquiries: any[]): any | undefined { if (!inquiries.length) return undefined; return { count: inquiries.length, mutatedActiveState: inquiries.some(i => i.isolation?.mutatedActiveState !== false), allReadOnly: inquiries.every(i => i.isolation?.readOnly === true), evidence: inquiries.map(i => ({ inquiryId: i.inquiryId, isolation: i.isolation })) }; }
function requiredPlanIds(audit: any): string[] { return audit.artifactType === "runAudit" ? ["P10A", "P10B", "P10C", "P10D", "P10E", "P11", "P12", "P13"] : ["P10", "P10A", "P10B", "P10C", "P10D", "P10E", "P11", "P13"]; }
async function readAuditJson(store: MeshStore, path: string): Promise<any | undefined> { try { return JSON.parse(await readFile(join(store.cwd, path), "utf8")); } catch { return undefined; } }
async function readInvocationManifest(path?: string): Promise<any | undefined> {
  if (!path) return undefined;
  try {
    const manifest = JSON.parse(await readFile(path, "utf8"));
    return { invocationId: manifest.invocationId, policyId: manifest.policyId, policyHash: manifest.policyHash, availableTools: manifest.availableTools, enforcementSnapshot: manifest.policyEnforcementSnapshot ?? manifest.policyRenderedConfig };
  } catch { return undefined; }
}
export function evaluateDefaultGates(audit: any): any[] {
  const gates = [];
  const gaps = audit.gapCandidates ?? [];
  const tasks = audit.tasks ?? [];
  gates.push({ gateId: "P13-schema-validity", status: audit.schemaVersion && audit.artifactType && audit.artifactId ? "pass" : "fail", evidence: [audit.artifactId] });
  gates.push({ gateId: "P13-evidence-completeness", status: (audit.evidenceSpans?.length ?? audit.evidence?.length ?? 0) > 0 ? "pass" : "warn", evidence: audit.evidenceSpans ?? audit.evidence ?? [] });
  gates.push({ gateId: "P13-source-mutation-policy", status: audit.inquiries?.length && !audit.inquiryIsolation ? "warn" : audit.inquiryIsolation?.mutatedActiveState ? "fail" : "pass", evidence: audit.inquiryIsolation?.evidence ?? ["no inquiry mutation evidence required"] });
  const implemented = audit.implementedPlanIds ?? [];
  const required = requiredPlanIds(audit);
  const phaseIdsWellFormed = implemented.every((id: string) => /^P10[A-E]?$|^P11$|^P12$|^P13$/.test(id));
  const missingRequired = required.filter(id => !implemented.includes(id));
  gates.push({ gateId: "P13-phase-integrity", status: phaseIdsWellFormed && missingRequired.length === 0 ? "pass" : "fail", evidence: { implementedPlanIds: implemented, requiredPlanIds: required, missingRequired } });
  gates.push({ gateId: "P13-depth-budget", status: tasks.some((t: any) => Number(t.remainingDepth ?? 0) < 0 || t.status === "blocked") ? "fail" : "pass", evidence: tasks.map((t: any) => ({ taskId: t.taskId, depth: t.depth, remainingDepth: t.remainingDepth, status: t.status })) });
  gates.push({ gateId: "P13-unresolved-gap-fix-blockers", status: gaps.some((g: any) => g.blocking && !g.fixId && !g.acceptedRisk) ? "fail" : "pass", evidence: gaps });
  gates.push({ gateId: "P13-artifact-handoff-readiness", status: audit.artifactId && audit.nextHandoff && (!audit.artifacts || audit.artifacts.every((a: any) => a.artifactId && a.path)) ? "pass" : "warn", evidence: audit.artifacts ?? [audit.artifactId] });
  gates.push({ gateId: "P13-audit-linkage", status: audit.artifactType === "runAudit" && tasks.length && !(audit.sessionAudits?.length) ? "warn" : "pass", evidence: audit.artifactType === "runAudit" ? (audit.sessionAudits ?? []) : (audit.linkedEventIds ?? []) });
  gates.push({ gateId: "P13-artifact-linter-readiness", status: audit.gapCandidates && audit.nextHandoff && audit.repoSnapshot ? "pass" : "fail", evidence: [{ artifactId: audit.artifactId, gapCandidateCount: gaps.length }] });
  return gates;
}
export async function generateSessionAudit(store: MeshStore, sessionPath: string, outDir = "docs/plans/persistent-agent-mesh-audit-learning/artifacts"): Promise<any> {
  const parsed = await parsePiSession(sessionPath); const s = await store.load(); const evs = await events(store);
  const linked = evs.filter(e => JSON.stringify(e).includes(sessionPath));
  const inquiries = Object.values((s as any).inquiries ?? {}).filter((i: any) => i.sessionPath === sessionPath || i.source?.sessionPath === sessionPath);
  const artifactId = stableId("session-audit", `${parsed.header?.id ?? "unknown"}:${sessionPath}`);
  const toolFailures = parsed.activeBranch.filter(e => e.type === "message" && (e.message?.isError || e.message?.stopReason === "error" || e.message?.errorMessage)).map(e => ({ entryId: e.id, role: e.message?.role, toolName: e.message?.toolName, errorMessage: e.message?.errorMessage }));
  const protocolViolations = parsed.parserErrors.map(e => ({ violationId: `parse-error-line-${e.line}`, severity: "warn", ...e }));
  const missingEvidence = parsed.activeBranch.length ? [] : [{ evidenceId: "missing-active-branch", severity: "warn", message: "No active branch entries parsed" }];
  const audit: any = { ...envelope("sessionAudit", artifactId, linked[0]?.runId ?? "session-audit", store.cwd, [{ sessionPath }]), implementedPlanIds: ["P10", "P10A", "P10B", "P10C", "P10D", "P10E", "P11", "P13"], sessionPath, sessionId: parsed.header?.id, timeline: parsed.activeBranch.map(e => ({ id: e.id, type: e.type, role: e.message?.role, timestamp: e.timestamp })), rollup: parsed.rollup, parserErrors: parsed.parserErrors, toolFailures, protocolViolations, missingEvidence, evidenceSpans: parsed.evidenceSpans, inquiries, inquiryAnswers: inquiries.filter((i: any) => i.answer).map((i: any) => ({ inquiryId: i.inquiryId, answer: i.answer, evidence: i.evidence })), inquiryIsolation: aggregateInquiryIsolation(inquiries), linkedEventIds: linked.map(e => e.eventId), artifactLineage: linked.flatMap(e => e.artifactLinks ?? []), learningCandidates: [], gapCandidates: [] };
  if (parsed.rollup.errors || parsed.rollup.aborted) audit.gapCandidates.push({ gapId: "GAP-session-errors", blocking: false, count: parsed.rollup.errors + parsed.rollup.aborted });
  if (parsed.rollup.parseErrors) audit.gapCandidates.push({ gapId: "GAP-session-parse-errors", blocking: false, count: parsed.rollup.parseErrors });
  for (const failure of toolFailures) audit.gapCandidates.push({ gapId: `GAP-tool-${failure.entryId}`, blocking: false, failure });
  if (audit.gapCandidates.length) audit.learningCandidates.push({ learningId: `LC-${artifactId}`, sourceGapIds: audit.gapCandidates.map((g: any) => g.gapId), recommendation: "Review recurring parser/tool/audit gaps before prompt or gate changes." });
  audit.gates = evaluateDefaultGates(audit); await mkdir(outDir, { recursive: true }); const path = join(outDir, `${artifactId}.json`); await writeFile(path, `${JSON.stringify(audit, null, 2)}\n`); await new RuntimeRepo(store).linkArtifact({ artifactId, path, artifactType: "sessionAudit" }).catch(() => undefined); return { path, audit };
}
export async function generateRunAudit(store: MeshStore, runId: string, outDir = "docs/plans/persistent-agent-mesh-audit-learning/artifacts"): Promise<any> {
  const s: MeshState = await store.load(); const evs = (await events(store)).filter(e => e.runId === runId || e.causality.runId === runId); const tasks = Object.values(s.tasks).filter(t => t.runId === runId); const agents = tasks.map(t => s.agents[t.agentId]).filter(Boolean);
  const inquiries = Object.values((s as any).inquiries ?? {}).filter((i: any) => i.runId === runId || i.source?.runId === runId);
  const runLinkedArtifactIds = new Set(evs.flatMap(e => (e.artifactLinks ?? []).map(l => l.artifactId)));
  const artifacts = Object.values(s.artifacts).filter(a => runLinkedArtifactIds.has(a.artifactId));
  const sessionAudits = [] as any[];
  for (const artifact of Object.values(s.artifacts).filter(a => a.artifactType === "sessionAudit")) {
    const json = await readAuditJson(store, artifact.path);
    if (runLinkedArtifactIds.has(artifact.artifactId) || json?.runId === runId || json?.linkedRunIds?.includes?.(runId) || json?.linkedEventIds?.some?.((id: string) => evs.some(e => e.eventId === id))) sessionAudits.push(artifact);
  }
  const gateResults = artifacts.filter(a => a.artifactType === "gateResult");
  const invocations = Object.values(s.invocations ?? {}).filter(i => i.runId === runId);
  const invocationManifests = (await Promise.all(invocations.map(i => readInvocationManifest(i.manifestRef?.path)))).filter(Boolean);
  const gapCandidates = tasks.filter(t => t.status === "failed" || t.status === "blocked").map(t => ({ gapId: `GAP-task-${t.taskId}`, blocking: t.status === "blocked", taskId: t.taskId }));
  const finalOutcome = tasks.some(t => t.status === "blocked") ? "blocked" : tasks.some(t => t.status === "failed") ? "failed" : tasks.every(t => t.status === "succeeded") ? "succeeded" : "incomplete";
  const audit: any = { ...envelope("runAudit", stableId("run-audit", runId), runId, store.cwd, [{ runId }]), implementedPlanIds: ["P10A", "P10B", "P10C", "P10D", "P10E", "P11", "P12", "P13"], run: s.runs[runId], finalOutcome, tasks, agents, invocations: invocations.map(i => ({ invocationId: i.invocationId, targetAgentId: i.targetAgentId, parentInvocationId: i.parentInvocationId, taskId: i.taskId, status: i.status, manifestRef: i.manifestRef })), invocationManifests, eventIds: evs.map(e => e.eventId), artifacts, sessionAudits, gateResults, inquiries, inquiryAnswers: inquiries.filter((i: any) => i.answer).map((i: any) => ({ inquiryId: i.inquiryId, answer: i.answer, evidence: i.evidence })), inquiryIsolation: aggregateInquiryIsolation(inquiries), evidence: evs.slice(0, 50).map(e => ({ eventId: e.eventId, eventType: e.eventType })), gapCandidates, fixRecords: evs.filter(e => e.eventType.includes("fix") || e.eventType.includes("FIX")).map(e => ({ eventId: e.eventId, eventType: e.eventType })) };
  audit.gates = evaluateDefaultGates(audit); await mkdir(outDir, { recursive: true }); const path = join(outDir, `${audit.artifactId}.json`); await writeFile(path, `${JSON.stringify(audit, null, 2)}\n`); await new RuntimeRepo(store).linkArtifact({ artifactId: audit.artifactId, path, artifactType: "runAudit" }).catch(() => undefined); return { path, audit };
}
