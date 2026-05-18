import type { CreateProposalOptions, ImprovementCandidate, ImprovementProposal, TransitionProposalOptions } from "../types";
import { normalizeEvidenceRefs } from "../evidence/evidenceRefs";
import { id, nowIso } from "../../storage/ids";

export function buildProposal(candidate: ImprovementCandidate, options: CreateProposalOptions = {}): ImprovementProposal {
  const now = nowIso();
  return {
    id: id("prop"),
    domain: candidate.domain,
    candidateId: candidate.id,
    lifecycle: "proposed",
    proposedChange: {
      targetType: candidate.proposedChange.targetType,
      summary: candidate.proposedChange.summary,
      mutationPolicy: "no-mutation-before-approval"
    },
    reviewerGate: {
      required: true,
      status: "pending",
      evidence: normalizeEvidenceRefs(options.evidence)
    },
    verification: {
      status: "pending",
      commands: []
    },
    rollback: {
      required: true,
      pointer: options.rollbackPointer ?? `proposal:${candidate.id}`,
      status: "pending"
    },
    createdAt: now,
    updatedAt: now
  };
}

export type ProposalAction = "approve" | "reject" | "record-action" | "verify" | "rollback";

export function transitionProposal(proposal: ImprovementProposal, action: ProposalAction, options: TransitionProposalOptions = {}): ImprovementProposal {
  switch (action) {
    case "approve": return approveProposal(proposal, options);
    case "reject": return rejectProposal(proposal, options);
    case "record-action": return recordAction(proposal, options);
    case "verify": return verifyProposal(proposal, options);
    case "rollback": return rollbackProposal(proposal, options);
    default: throw new Error(`Unknown proposal transition: ${action}`);
  }
}

function approveProposal(proposal: ImprovementProposal, options: TransitionProposalOptions): ImprovementProposal {
  requireReviewerDecision(options, "approve");
  if (proposal.lifecycle !== "proposed") throw new Error(`Cannot approve proposal in lifecycle ${proposal.lifecycle}`);
  return {
    ...proposal,
    lifecycle: "approved",
    reviewerGate: {
      ...proposal.reviewerGate,
      status: "approved",
      reviewer: options.reviewer,
      note: options.note,
      evidence: normalizeEvidenceRefs(options.evidence),
      decidedAt: nowIso()
    },
    updatedAt: nowIso()
  };
}

function rejectProposal(proposal: ImprovementProposal, options: TransitionProposalOptions): ImprovementProposal {
  requireReviewerDecision(options, "reject");
  if (proposal.lifecycle !== "proposed") throw new Error(`Cannot reject proposal in lifecycle ${proposal.lifecycle}`);
  return {
    ...proposal,
    lifecycle: "rejected",
    reviewerGate: {
      ...proposal.reviewerGate,
      status: "rejected",
      reviewer: options.reviewer,
      note: options.note,
      evidence: normalizeEvidenceRefs(options.evidence),
      decidedAt: nowIso()
    },
    updatedAt: nowIso()
  };
}

function recordAction(proposal: ImprovementProposal, options: TransitionProposalOptions): ImprovementProposal {
  if (proposal.lifecycle !== "approved") throw new Error("Proposal must be approved before recording an accepted action");
  if (!options.actionType?.trim()) throw new Error("record-action requires actionType");
  if (!options.summary?.trim()) throw new Error("record-action requires summary");
  return {
    ...proposal,
    acceptedAction: {
      actionType: options.actionType,
      summary: options.summary,
      targetPaths: options.targetPaths ?? [],
      evidence: normalizeEvidenceRefs(options.evidence),
      recordedAt: nowIso()
    },
    updatedAt: nowIso()
  };
}

function verifyProposal(proposal: ImprovementProposal, options: TransitionProposalOptions): ImprovementProposal {
  if (proposal.lifecycle !== "approved") throw new Error("Proposal must be approved before verification");
  if (!proposal.acceptedAction) throw new Error("Proposal requires a recorded accepted action before verification");
  const status = options.verificationStatus ?? "passed";
  return {
    ...proposal,
    lifecycle: status === "passed" ? "verified" : "approved",
    verification: {
      status,
      commands: options.commands ?? [],
      evidence: normalizeEvidenceRefs(options.evidence),
      verifiedAt: nowIso()
    },
    updatedAt: nowIso()
  };
}

function rollbackProposal(proposal: ImprovementProposal, options: TransitionProposalOptions): ImprovementProposal {
  if (!proposal.acceptedAction && proposal.lifecycle !== "verified") throw new Error("Proposal requires accepted action or verification before rollback");
  return {
    ...proposal,
    lifecycle: "rolledBack",
    rollback: {
      ...proposal.rollback,
      pointer: options.rollbackPointer ?? proposal.rollback.pointer,
      status: "completed",
      evidence: normalizeEvidenceRefs(options.evidence),
      rolledBackAt: nowIso()
    },
    updatedAt: nowIso()
  };
}

function requireReviewerDecision(options: TransitionProposalOptions, action: string): void {
  if (!options.reviewer?.trim()) throw new Error(`${action} requires reviewer`);
  if (!options.note?.trim()) throw new Error(`${action} requires note`);
  if (!options.evidence?.length) throw new Error(`${action} requires evidence`);
}
