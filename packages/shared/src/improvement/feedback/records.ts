import { DEFAULT_DOMAIN_ID } from "../constants";
import type { FeedbackDomain, FeedbackKind, FeedbackRecord, FeedbackSeverity, RecordFeedbackInput } from "../types";
import { id, nowIso } from "../../storage/ids";
import { normalizeEvidenceRefs } from "../evidence/evidenceRefs";

export function buildFeedbackRecord(input: RecordFeedbackInput, domain: FeedbackDomain): FeedbackRecord {
  const now = nowIso();
  const category = input.category ?? domain.defaultCategory ?? "note";
  const categoryDefinition = domain.categories.find(item => item.id === category);
  const kind = input.kind ?? categoryDefinition?.kind ?? kindFromCategory(category);
  const severity = input.severity ?? domain.defaultSeverity ?? "info";
  validateFeedbackKind(kind);
  validateFeedbackSeverity(severity);
  return {
    id: id("fb"),
    domain: domain.id || DEFAULT_DOMAIN_ID,
    category,
    kind,
    title: input.title,
    body: input.body,
    payload: input.payload,
    severity,
    status: "recorded",
    target: input.target,
    labels: [...new Set(input.labels ?? [])],
    evidence: normalizeEvidenceRefs(input.evidence),
    source: input.source ?? { type: "user" },
    sessionPath: input.sessionPath,
    createdAt: now,
    updatedAt: now
  };
}

export function kindFromCategory(category: string): FeedbackKind {
  if (["note", "decision", "issue", "annotation", "protocol", "question"].includes(category)) return category as FeedbackKind;
  return "note";
}

export function validateFeedbackKind(kind: string): asserts kind is FeedbackKind {
  if (!["note", "decision", "issue", "annotation", "protocol", "question"].includes(kind)) throw new Error(`Invalid feedback kind: ${kind}`);
}

export function validateFeedbackSeverity(severity: string): asserts severity is FeedbackSeverity {
  if (!["info", "warn", "error", "critical"].includes(severity)) throw new Error(`Invalid feedback severity: ${severity}`);
}
