import type { FeedbackKind } from "@oneopane/shared/improvement";
import type { ServiceContext } from "./context";
import type { PamLogContext } from "./sessions";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";

export type PamFeedbackRequest =
  | { action: "note"; note: string; topic?: string; sessionPath?: string; evidence?: string[] }
  | { action: "decision"; decision: string; reason: string; topic: string; sessionPath?: string; evidence?: string[] }
  | { action: "list"; n?: number };

export async function pamFeedbackService(_ctx: ServiceContext, request: PamFeedbackRequest, log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
  if (request.action === "list") {
    return { ok: true, records: await kit.feedback.list({ domain: "pam", limit: request.n ?? 10 }) };
  }

  const isDecision = request.action === "decision";
  const record = await kit.feedback.record({
    domain: "pam",
    category: isDecision ? "decision" : "note",
    kind: (isDecision ? "decision" : "note") as FeedbackKind,
    title: request.topic,
    body: isDecision ? `${request.decision}\n\nReason:\n${request.reason}` : request.note,
    evidence: (request.evidence ?? []) as any,
    sessionPath: request.sessionPath ?? log.sessionPath,
    source: { type: log.actorId === "pam-llm" ? "model" : "user", id: log.actorId ?? "pi-user" }
  });
  return { ok: true, record };
}

export type PamProtocolFeedbackRequest =
  | { action: "discuss"; topic?: string; notes: string; sessionPath?: string; evidence?: string[] }
  | { action: "iteration"; workerIterations?: number; validatorIterations?: number; reason?: string; sessionPath?: string }
  | { action: "oracle"; kind?: string; question: string; sessionPath?: string; evidence?: string[] }
  | { action: "parallel"; planId?: string; items: string[]; sessionPath?: string };

export async function pamProtocolFeedbackService(_ctx: ServiceContext, request: PamProtocolFeedbackRequest, log: PamLogContext = {}) {
  const kit = createPamImprovementKitForServices();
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
  return { ok: true, record };
}

export function buildPamFeedbackMessage(feedback: string): string {
  return `You are helping improve the Persistent Agent Mesh. Parse the user's freeform feedback/request into concrete durable records and, when useful, delegate multi-step session evidence work to the session-librarian. Use feedback_record with domain=pam for notes/decisions/protocol records/annotations. If doing a narrow lookup directly, use pam_session_search followed by pam_session_excerpt. After tool calls, summarize: feedback recorded, evidence found, proposed next improvements, and any open questions. User feedback/request:\n\n${feedback}`;
}
