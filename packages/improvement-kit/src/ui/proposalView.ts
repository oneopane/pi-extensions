import type { ImprovementCandidate, ImprovementProposal } from "@oneopane/shared/improvement";

export function candidateLine(candidate: ImprovementCandidate): string {
  return `${candidate.id} ${candidate.domain} ${candidate.status} priority=${candidate.priority} frequency=${candidate.frequency} severity=${candidate.severity} ${candidate.proposedChange.targetType}: ${candidate.proposedChange.summary}`;
}

export function proposalLine(proposal: ImprovementProposal): string {
  const reviewer = proposal.reviewerGate.reviewer ? ` reviewer=${proposal.reviewerGate.reviewer}` : "";
  return `${proposal.id} ${proposal.domain} ${proposal.lifecycle} candidate=${proposal.candidateId}${reviewer} ${proposal.proposedChange.targetType}: ${proposal.proposedChange.summary}`;
}
