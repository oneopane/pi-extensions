import type { EvidenceRef, StoreState } from "../types";
import type { ImprovementKitStore } from "../../storage/store";

export function normalizeEvidenceRef(input: EvidenceRef | string): EvidenceRef {
  if (typeof input !== "string") return input;
  const text = input.trim();
  if (/^https?:\/\//i.test(text)) return { kind: "url", url: text };
  if (text.startsWith("session:")) return { kind: "session", ref: text.slice("session:".length) };
  if (text.startsWith("artifact:")) return { kind: "artifact", ref: text.slice("artifact:".length) };
  if (text.startsWith("ref:")) return { kind: "ref", ref: text.slice("ref:".length) };
  if (text.startsWith("text:")) return { kind: "text", text: text.slice("text:".length) };
  const fileMatch = text.match(/^(?:file:)?(.+?)(?::(\d+)(?:-(\d+))?)?$/);
  if (fileMatch && (text.startsWith("file:") || /[/.]/.test(fileMatch[1]))) {
    return { kind: "file", path: fileMatch[1], lineStart: fileMatch[2] ? Number(fileMatch[2]) : undefined, lineEnd: fileMatch[3] ? Number(fileMatch[3]) : undefined };
  }
  return { kind: "ref", ref: text };
}

export function normalizeEvidenceRefs(input: Array<EvidenceRef | string> | undefined): EvidenceRef[] {
  return dedupeEvidence((input ?? []).map(normalizeEvidenceRef));
}

export function dedupeEvidence(evidence: EvidenceRef[]): EvidenceRef[] {
  const seen = new Set<string>();
  const out: EvidenceRef[] = [];
  for (const ref of evidence) {
    const key = JSON.stringify(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

export async function linkEvidence(store: ImprovementKitStore, input: { feedbackId?: string; proposalId?: string; evidence: Array<EvidenceRef | string> }): Promise<void> {
  const evidence = normalizeEvidenceRefs(input.evidence);
  if (!evidence.length) return;
  let record;
  let proposal;
  await store.update("evidence.link", (state: StoreState) => {
    if (input.feedbackId) {
      record = state.feedbackRecords[input.feedbackId];
      if (!record) throw new Error(`Unknown feedback record: ${input.feedbackId}`);
      record.evidence = dedupeEvidence([...(record.evidence ?? []), ...evidence]);
      record.updatedAt = new Date().toISOString();
    }
    if (input.proposalId) {
      proposal = state.proposals[input.proposalId];
      if (!proposal) throw new Error(`Unknown improvement proposal: ${input.proposalId}`);
      proposal.reviewerGate.evidence = dedupeEvidence([...(proposal.reviewerGate.evidence ?? []), ...evidence]);
      proposal.updatedAt = new Date().toISOString();
    }
  });
  if (record || proposal) await store.record("feedback.evidence.linked", { feedbackId: input.feedbackId, proposalId: input.proposalId, evidence, record, proposal });
}
