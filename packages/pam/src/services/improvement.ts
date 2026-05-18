import { join } from "node:path";
import type { ServiceContext } from "./context";
import { appendJsonlFile, nowIso, pamFeedbackLegacyMirrorEnabled, pamLogDir, tailJsonlFile, type PamLogContext } from "./sessions";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";

export type ImproveRequest =
  | { action: "note"; note: string; topic?: string; sessionPath?: string; evidence?: string[] }
  | { action: "decision"; decision: string; reason: string; topic: string; sessionPath?: string; evidence?: string[] }
  | { action: "list"; n?: number };

export async function improveService(ctx: ServiceContext, request: ImproveRequest, log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
  const legacyPath = join(pamLogDir(log), "self-improvement.jsonl");
  if (request.action === "list") {
    const records = await kit.feedback.list({ domain: "pam", limit: request.n ?? 10 });
    const entries = records.map(record => kitRecordToLegacyImprove(record));
    if (entries.length >= (request.n ?? 10)) return { ok: true, entries: entries.slice(0, request.n ?? 10) };
    const legacy = await tailJsonlFile(legacyPath, request.n ?? 10).catch(() => []);
    const seen = new Set(entries.map(entry => entry.id));
    return { ok: true, entries: [...entries, ...legacy.filter(entry => !seen.has(String(entry.id)))].slice(0, request.n ?? 10) };
  }

  const isDecision = request.action === "decision";
  const record = await kit.feedback.record({
    domain: "pam",
    category: isDecision ? "decision" : "note",
    kind: isDecision ? "decision" : "note",
    title: isDecision ? request.topic : request.topic,
    body: isDecision ? `${request.decision}\n\nReason:\n${request.reason}` : request.note,
    evidence: (request.evidence ?? []) as any,
    sessionPath: request.sessionPath ?? log.sessionPath,
    source: { type: log.actorId === "pam-llm" ? "model" : "user", id: log.actorId ?? "pi-user" }
  });
  const legacyRecord = isDecision
    ? { type: "decision", id: record.id, createdAt: record.createdAt, topic: request.topic, decision: request.decision, reason: request.reason, evidence: request.evidence ?? [], sessionPath: request.sessionPath ?? log.sessionPath }
    : { type: "note", id: record.id, createdAt: record.createdAt, topic: request.topic, note: request.note, sessionPath: request.sessionPath ?? log.sessionPath, evidence: request.evidence ?? [] };
  await mirrorLegacy(ctx, legacyPath, `self_improvement.${request.action}`, legacyRecord, log);
  return { ok: true, record: legacyRecord, kitRecord: record };
}

export type ProtocolRequest =
  | { action: "discuss"; topic?: string; notes: string; sessionPath?: string; evidence?: string[] }
  | { action: "iteration"; workerIterations?: number; validatorIterations?: number; reason?: string; sessionPath?: string }
  | { action: "oracle"; kind?: string; question: string; sessionPath?: string; evidence?: string[] }
  | { action: "parallel"; planId?: string; items: string[]; sessionPath?: string };

export async function protocolService(ctx: ServiceContext, request: ProtocolRequest, log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
  const legacyPath = join(pamLogDir(log), "protocol-design.jsonl");
  const now = nowIso();
  const type = request.action === "discuss" ? "discussion" : request.action === "iteration" ? "iteration-control" : request.action === "oracle" ? "oracle-routing" : "parallelization";
  const body = request.action === "discuss" ? request.notes : request.action === "iteration" ? request.reason ?? "" : request.action === "oracle" ? request.question : request.items.join(", ");
  const payload = request.action === "iteration"
    ? { workerIterations: request.workerIterations ?? 0, validatorIterations: request.validatorIterations ?? 0, reason: request.reason ?? "" }
    : request;
  const record = await kit.feedback.record({
    domain: "pam",
    category: request.action === "iteration" ? "iteration-control" : "protocol",
    kind: "protocol",
    title: request.action === "discuss" ? request.topic ?? "general" : type,
    body,
    payload,
    evidence: (("evidence" in request ? request.evidence : []) ?? []) as any,
    sessionPath: request.sessionPath ?? log.sessionPath,
    source: { type: log.actorId === "pam-llm" ? "model" : "user", id: log.actorId ?? "pi-user" }
  });
  const base = { id: record.id, createdAt: record.createdAt ?? now, sessionPath: request.sessionPath ?? log.sessionPath };
  const legacyRecord = request.action === "discuss" ? { ...base, type, topic: request.topic ?? "general", notes: request.notes, evidence: request.evidence ?? [] }
    : request.action === "iteration" ? { ...base, type, workerIterations: request.workerIterations ?? 0, validatorIterations: request.validatorIterations ?? 0, reason: request.reason ?? "" }
    : request.action === "oracle" ? { ...base, type, kind: request.kind ?? "decision", question: request.question, evidence: request.evidence ?? [] }
    : { ...base, type, planId: request.planId, items: request.items };
  const eventType = request.action === "discuss" ? "protocol.discussion" : request.action === "iteration" ? "protocol.iteration_control" : request.action === "oracle" ? "protocol.oracle_routing" : "protocol.parallelization";
  await mirrorLegacy(ctx, legacyPath, eventType, legacyRecord, log);
  return { ok: true, record: legacyRecord, kitRecord: record };
}

function kitRecordToLegacyImprove(record: any): Record<string, unknown> {
  if (record.kind === "decision") {
    const [decision, reasonBlock] = String(record.body ?? "").split("\n\nReason:\n");
    return { type: "decision", id: record.id, createdAt: record.createdAt, topic: record.title, decision, reason: reasonBlock, evidence: record.evidence ?? [], sessionPath: record.sessionPath };
  }
  return { type: record.kind ?? "note", id: record.id, createdAt: record.createdAt, topic: record.title, note: String(record.body ?? "").split("\n")[0], evidence: record.evidence ?? [], sessionPath: record.sessionPath };
}

async function mirrorLegacy(ctx: ServiceContext, path: string, eventType: string, record: Record<string, unknown>, log: PamLogContext): Promise<void> {
  if (!pamFeedbackLegacyMirrorEnabled()) return;
  await appendJsonlFile(path, record);
  await ctx.store.record(eventType, [record], { inputs: [record], actor: { type: "operator", id: log.actorId ?? "pi-user" } });
}

export function buildThinkMessage(feedback: string): string { return `You are helping improve the Persistent Agent Mesh. Parse the user's freeform feedback/request into concrete durable records and, when useful, delegate multi-step session evidence work to the session-librarian. Use pam_record_insight for notes/decisions/protocol records/annotations. If doing a narrow lookup directly, use pam_session_search followed by pam_session_excerpt. After tool calls, summarize: insights recorded, evidence found, proposed next improvements, and any open questions. User feedback/request:\n\n${feedback}`; }
