import { DEFAULT_DOMAIN_ID } from "../constants";
import type { ImprovementCandidate, ImprovementCandidateInput } from "../types";
import { dedupeEvidence, normalizeEvidenceRefs } from "../evidence/evidenceRefs";
import { id, nowIso } from "../../storage/ids";

export function candidateKey(domain: string, dedupeKey: string): string {
  return `${domain}\0${dedupeKey}`;
}

export function buildCandidate(input: ImprovementCandidateInput): ImprovementCandidate {
  const now = nowIso();
  const severity = input.severity ?? "info";
  const priority = input.priority ?? priorityForSeverity(severity);
  return {
    id: id("cand"),
    domain: input.domain ?? DEFAULT_DOMAIN_ID,
    dedupeKey: input.dedupeKey,
    status: "queued",
    priority,
    frequency: 1,
    severity,
    evidence: normalizeEvidenceRefs(input.evidence),
    proposedChange: {
      targetType: input.proposedChange.targetType,
      summary: input.proposedChange.summary,
      mutationAllowedBeforeApproval: false
    },
    createdAt: now,
    updatedAt: now
  };
}

export function mergeCandidate(existing: ImprovementCandidate, input: ImprovementCandidateInput): ImprovementCandidate {
  const severity = strongerSeverity(existing.severity, input.severity ?? existing.severity);
  return {
    ...existing,
    frequency: existing.frequency + 1,
    severity,
    priority: Math.max(existing.priority, input.priority ?? priorityForSeverity(severity)) + 1,
    evidence: dedupeEvidence([...existing.evidence, ...normalizeEvidenceRefs(input.evidence)]),
    proposedChange: {
      targetType: input.proposedChange.targetType || existing.proposedChange.targetType,
      summary: input.proposedChange.summary || existing.proposedChange.summary,
      mutationAllowedBeforeApproval: false
    },
    updatedAt: nowIso()
  };
}

function priorityForSeverity(severity: string): number {
  switch (severity) {
    case "critical": return 100;
    case "error": return 75;
    case "warn": return 50;
    default: return 25;
  }
}

function strongerSeverity(a: string, b: string): string {
  const order = ["info", "warn", "error", "critical"];
  return order.indexOf(b) > order.indexOf(a) ? b : a;
}
