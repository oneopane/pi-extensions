import { enqueueLearningsFromAudits, createLearningProposal, transitionLearningProposal, supersedeLearningProposal } from "../learning";
import { createPamImprovementKitForServices } from "../integrations/improvementKit";
import type { ServiceContext } from "./context";

export async function enqueueLearningsService(ctx: ServiceContext, paths: string[], outDir?: string) { return enqueueLearningsFromAudits(ctx.store, paths, outDir); }

export async function listLearningCandidatesService(_ctx: ServiceContext) {
  const kit = createPamImprovementKitForServices();
  return (await kit.improvements.listCandidates({ domain: "pam" })).map(candidate => ({
    candidateId: candidate.id,
    dedupeKey: candidate.dedupeKey,
    status: candidate.status,
    owner: "reviewer",
    priority: candidate.priority,
    frequency: candidate.frequency,
    severity: candidate.severity,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
    evidence: candidate.evidence as any[],
    proposal: {
      targetType: candidate.proposedChange.targetType,
      summary: candidate.proposedChange.summary,
      safeMode: "proposal-only" as const,
      mutationAllowedBeforeApproval: false as const
    }
  }));
}

export async function createLearningProposalService(ctx: ServiceContext, candidateId: string, outDir?: string) { return createLearningProposal(ctx.store, candidateId, outDir); }
export async function transitionLearningProposalService(ctx: ServiceContext, proposalId: string, action: "approve" | "reject" | "verify" | "rollback" | "record-action", options: Parameters<typeof transitionLearningProposal>[3] = {}) { return transitionLearningProposal(ctx.store, proposalId, action, options); }
export async function supersedeLearningProposalService(ctx: ServiceContext, oldProposalId: string, newProposalId: string, note = "") { return supersedeLearningProposal(ctx.store, oldProposalId, newProposalId, note); }
