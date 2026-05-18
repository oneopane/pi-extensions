import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { FeedbackRecord, ImprovementCandidate, ImprovementProposal } from "../improvement/types";
import { mergeDomain } from "../improvement/domains/registry";
import { dedupeEvidence, normalizeEvidenceRefs } from "../improvement/evidence/evidenceRefs";
import { ImprovementKitStore } from "./store";

export interface PamImportOptions {
  pamRoot: string;
  storeDir?: string;
  pamStorePath?: string;
}

export interface PamImportReport {
  feedback: number;
  candidates: number;
  proposals: number;
  sessionSearches: number;
  skipped: number;
  warnings: string[];
}

const PAM_LOG_DIR = join("docs", "plans", "persistent-agent-mesh-audit-learning", "logs");

export async function importPamFeedback(options: PamImportOptions): Promise<PamImportReport> {
  const pamRoot = resolve(options.pamRoot);
  const store = new ImprovementKitStore(options.storeDir);
  const report: PamImportReport = { feedback: 0, candidates: 0, proposals: 0, sessionSearches: 0, skipped: 0, warnings: [] };
  await ensurePamDomain(store);

  await importSelfImprovement(store, join(pamRoot, PAM_LOG_DIR, "self-improvement.jsonl"), report);
  await importProtocol(store, join(pamRoot, PAM_LOG_DIR, "protocol-design.jsonl"), report);
  await importSessionSearches(store, join(pamRoot, PAM_LOG_DIR, "session-search.jsonl"), report);

  const statePath = options.pamStorePath ?? firstExisting([
    join(pamRoot, "state.json"),
    join(pamRoot, "store", "state.json"),
    join(pamRoot, ".pam", "state.json"),
    join(process.env.HOME ?? "", ".pi", "agent", "pam", "state.json")
  ]);
  if (statePath) await importPamState(store, statePath, report);
  return report;
}

async function ensurePamDomain(store: ImprovementKitStore): Promise<void> {
  await store.init();
  const state = await store.load();
  const domain = mergeDomain(state.domains.pam, {
    id: "pam",
    displayName: "Persistent Agent Mesh",
    categories: [
      { id: "note", label: "Note", kind: "note" },
      { id: "decision", label: "Decision", kind: "decision" },
      { id: "annotation", label: "Annotation", kind: "annotation" },
      { id: "protocol", label: "Protocol/design feedback", kind: "protocol" },
      { id: "iteration-control", label: "Iteration control", kind: "protocol" }
    ],
    targetTypes: [
      { type: "run", label: "Run" },
      { type: "task", label: "Task" },
      { type: "agent", label: "Agent" },
      { type: "invocation", label: "Invocation" },
      { type: "session", label: "Session" }
    ],
    reviewPolicy: { approvalRequiredBeforeMutation: true, proposalRequiredFor: ["protocol", "iteration-control"] }
  });
  await store.record("domain.registered", { domain });
}

async function importSelfImprovement(store: ImprovementKitStore, path: string, report: PamImportReport): Promise<void> {
  for (const item of await readJsonlLoose(path, report)) {
    const type = str(item.type);
    const legacyId = str(item.id) ?? stableHash(item);
    const isDecision = type === "decision";
    const record = feedbackRecord(`pam-self-${legacyId}`, {
      category: isDecision ? "decision" : "note",
      kind: isDecision ? "decision" : "note",
      title: str(item.topic),
      body: isDecision ? [str(item.decision), str(item.reason) && `Reason:\n${str(item.reason)}`].filter(Boolean).join("\n\n") : str(item.note) ?? JSON.stringify(item),
      evidence: evidenceFromLegacy(item.evidence),
      sessionPath: str(item.sessionPath),
      createdAt: str(item.createdAt)
    });
    if (await putFeedback(store, record)) report.feedback += 1; else report.skipped += 1;
  }
}

async function importProtocol(store: ImprovementKitStore, path: string, report: PamImportReport): Promise<void> {
  for (const item of await readJsonlLoose(path, report)) {
    const legacyId = str(item.id) ?? stableHash(item);
    const type = str(item.type) ?? "discussion";
    const record = feedbackRecord(`pam-protocol-${legacyId}`, {
      category: type === "iteration-control" ? "iteration-control" : "protocol",
      kind: "protocol",
      title: str(item.topic) ?? type,
      body: str(item.notes) ?? str(item.reason) ?? str(item.question) ?? JSON.stringify(item),
      payload: item,
      evidence: evidenceFromLegacy(item.evidence),
      sessionPath: str(item.sessionPath),
      createdAt: str(item.createdAt)
    });
    if (await putFeedback(store, record)) report.feedback += 1; else report.skipped += 1;
  }
}

async function importSessionSearches(store: ImprovementKitStore, path: string, report: PamImportReport): Promise<void> {
  for (const item of await readJsonlLoose(path, report)) {
    const legacyId = str(item.id) ?? stableHash(item);
    const eventId = `pam-session-search-${legacyId}`;
    const exists = (await store.readEvents()).some(event => event.id === eventId || ((event.payload as any)?.legacyId === legacyId && event.type === "feedback.session_search.recorded"));
    if (exists) { report.skipped += 1; continue; }
    await store.appendEvent({ id: eventId, type: "feedback.session_search.recorded", timestamp: str(item.createdAt) ?? new Date().toISOString(), payload: { legacyId, domain: "pam", result: item } });
    report.sessionSearches += 1;
  }
}

async function importPamState(store: ImprovementKitStore, statePath: string, report: PamImportReport): Promise<void> {
  let state: any;
  try { state = JSON.parse(await readFile(statePath, "utf8")); }
  catch (error) { report.warnings.push(`Could not read PAM state ${statePath}: ${error instanceof Error ? error.message : String(error)}`); return; }
  for (const annotation of Object.values(obj(state.annotations))) {
    const a = obj(annotation);
    const id = str(a.annotationId) ?? stableHash(a);
    const record = feedbackRecord(`pam-annotation-${id}`, {
      category: "annotation",
      kind: "annotation",
      title: str(a.classification) ?? "annotation",
      body: str(a.note) ?? JSON.stringify(a),
      severity: severity(str(a.severity)),
      labels: arr(a.labels).filter(isString),
      target: targetFromAnnotation(a),
      evidence: [...evidenceFromLegacy(a.artifactIds), ...normalizeEvidenceRefs(str(a.sessionPath) ? [`session:${str(a.sessionPath)}`] : [])],
      sessionPath: str(a.sessionPath),
      createdAt: str(a.createdAt)
    });
    if (await putFeedback(store, record)) report.feedback += 1; else report.skipped += 1;
  }
  for (const candidate of Object.values(obj(state.learningCandidates))) {
    const c = obj(candidate);
    const mapped = mapCandidate(c);
    if (await putCandidate(store, mapped)) report.candidates += 1; else report.skipped += 1;
  }
  for (const proposal of Object.values(obj(state.learningProposals))) {
    const p = obj(proposal);
    const mapped = mapProposal(p);
    if (await putProposal(store, mapped)) report.proposals += 1; else report.skipped += 1;
  }
}

function feedbackRecord(id: string, input: Partial<FeedbackRecord>): FeedbackRecord {
  const at = input.createdAt ?? new Date().toISOString();
  return {
    id,
    domain: "pam",
    category: input.category ?? "note",
    kind: input.kind ?? "note",
    title: input.title,
    body: input.body ?? "",
    payload: input.payload,
    severity: input.severity ?? "info",
    status: input.status ?? "recorded",
    target: input.target,
    labels: input.labels ?? [],
    evidence: input.evidence ?? [],
    source: { type: "import", id: "pam-legacy" },
    sessionPath: input.sessionPath,
    createdAt: at,
    updatedAt: input.updatedAt ?? at
  };
}

function mapCandidate(c: Record<string, unknown>): ImprovementCandidate {
  const at = str(c.createdAt) ?? new Date().toISOString();
  const proposal = obj(c.proposal);
  return {
    id: str(c.candidateId) ?? `pam-candidate-${stableHash(c)}`,
    domain: "pam",
    dedupeKey: str(c.dedupeKey) ?? stableHash(c),
    status: status(str(c.status)),
    priority: Number(c.priority) || 25,
    frequency: Number(c.frequency) || 1,
    severity: str(c.severity) ?? "info",
    evidence: evidenceFromLegacy(c.evidence),
    proposedChange: {
      targetType: str(proposal.targetType) ?? "runbook",
      summary: str(proposal.summary) ?? JSON.stringify(proposal),
      mutationAllowedBeforeApproval: false
    },
    createdAt: at,
    updatedAt: str(c.updatedAt) ?? at
  };
}

function mapProposal(p: Record<string, unknown>): ImprovementProposal {
  const at = str(p.createdAt) ?? str(p.generatedAt) ?? new Date().toISOString();
  const gate = obj(p.reviewerGate);
  const change = obj(p.proposedChange);
  const verification = obj(p.verification);
  const rollback = obj(p.rollback);
  const action = obj(p.acceptedAction);
  return {
    id: str(p.proposalId) ?? str(p.artifactId) ?? `pam-proposal-${stableHash(p)}`,
    domain: "pam",
    candidateId: str(p.candidateId) ?? "unknown",
    lifecycle: lifecycle(str(p.lifecycle)),
    proposedChange: {
      targetType: str(change.targetType) ?? "runbook",
      summary: str(change.summary) ?? "Imported PAM learning proposal",
      mutationPolicy: "no-mutation-before-approval"
    },
    reviewerGate: {
      required: true,
      status: reviewerStatus(str(gate.status)),
      reviewer: str(gate.reviewer),
      decidedAt: str(gate.decidedAt),
      evidence: evidenceFromLegacy(gate.evidence)
    },
    acceptedAction: Object.keys(action).length ? {
      actionType: str(action.actionType) ?? "manual",
      summary: str(action.summary) ?? "Imported accepted action",
      targetPaths: arr(action.targetPaths).filter(isString),
      evidence: evidenceFromLegacy(action.evidence),
      recordedAt: str(action.recordedAt) ?? at
    } : undefined,
    verification: {
      status: verificationStatus(str(verification.status)),
      commands: arr(verification.commands).filter(isString),
      evidence: evidenceFromLegacy(verification.evidence),
      verifiedAt: str(verification.verifiedAt)
    },
    rollback: {
      required: true,
      pointer: str(rollback.pointer) ?? `proposal:${str(p.proposalId) ?? str(p.artifactId) ?? "unknown"}`,
      status: str(rollback.status) === "completed" ? "completed" : "pending",
      evidence: evidenceFromLegacy(rollback.evidence),
      rolledBackAt: str(rollback.rolledBackAt)
    },
    supersedes: arr(p.supersedes).filter(isString),
    supersededBy: arr(p.supersededBy).filter(isString)[0] ?? str(p.supersededBy),
    createdAt: at,
    updatedAt: str(p.updatedAt) ?? at
  };
}

async function putFeedback(store: ImprovementKitStore, record: FeedbackRecord): Promise<boolean> {
  let inserted = false;
  await store.update("importPam.feedback", state => { if (!state.feedbackRecords[record.id]) { state.feedbackRecords[record.id] = record; inserted = true; } });
  if (inserted) await store.record("feedback.record.created", { record });
  return inserted;
}

async function putCandidate(store: ImprovementKitStore, candidate: ImprovementCandidate): Promise<boolean> {
  let inserted = false;
  await store.update("importPam.candidate", state => { if (!state.candidates[candidate.id]) { state.candidates[candidate.id] = candidate; inserted = true; } });
  if (inserted) await store.record("improvement.candidate.upserted", { candidate });
  return inserted;
}

async function putProposal(store: ImprovementKitStore, proposal: ImprovementProposal): Promise<boolean> {
  let inserted = false;
  await store.update("importPam.proposal", state => { if (!state.proposals[proposal.id]) { state.proposals[proposal.id] = proposal; inserted = true; } });
  if (inserted) await store.record("improvement.proposal.created", { proposal });
  return inserted;
}

async function readJsonlLoose(path: string, report: PamImportReport): Promise<Record<string, unknown>[]> {
  if (!existsSync(path)) return [];
  const text = await readFile(path, "utf8");
  const out: Record<string, unknown>[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); }
    catch (error) { report.warnings.push(`Malformed JSONL ${path}:${index + 1}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return out;
}

function evidenceFromLegacy(value: unknown) { return normalizeEvidenceRefs(arr(value).map(item => typeof item === "string" ? item : `text:${JSON.stringify(item)}`)); }
function targetFromAnnotation(a: Record<string, unknown>) { return str(a.runId) ? { type: "run", id: str(a.runId)! } : str(a.taskId) ? { type: "task", id: str(a.taskId)! } : str(a.agentId) ? { type: "agent", id: str(a.agentId)! } : undefined; }
function firstExisting(paths: string[]): string | undefined { return paths.find(path => path && existsSync(path)); }
function stableHash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16); }
function obj(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function arr(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function str(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
function isString(value: unknown): value is string { return typeof value === "string"; }
function severity(value?: string): "info" | "warn" | "error" | "critical" { return value === "critical" || value === "error" || value === "warn" ? value : "info"; }
function status(value?: string): ImprovementCandidate["status"] { return value === "proposed" || value === "approved" || value === "rejected" || value === "verified" || value === "rolledBack" ? value : "queued"; }
function lifecycle(value?: string): ImprovementProposal["lifecycle"] { return value === "approved" || value === "rejected" || value === "verified" || value === "rolledBack" ? value : "proposed"; }
function reviewerStatus(value?: string): "pending" | "approved" | "rejected" { return value === "approved" || value === "rejected" ? value : "pending"; }
function verificationStatus(value?: string): "pending" | "passed" | "failed" { return value === "passed" || value === "failed" ? value : "pending"; }
