import { DEFAULT_DOMAIN_ID } from "../constants";
import type { CreateProposalOptions, ImprovementActionRunner, ImprovementCandidate, ImprovementCandidateInput, ImprovementProposal, StoreState, TransitionProposalOptions } from "../types";
import type { ImprovementKitStore } from "../../storage/store";
import { ActionRunnerRegistry } from "./actionRunners";
import { buildCandidate, candidateKey, mergeCandidate } from "./candidates";
import { buildProposal, transitionProposal as transitionProposalRecord, type ProposalAction } from "./proposals";

export class ImprovementsService {
  private runners = new ActionRunnerRegistry();
  private approvalCallbacks: Array<(proposal: ImprovementProposal) => Promise<void> | void> = [];

  constructor(private store: ImprovementKitStore) {}

  async upsertCandidate(input: ImprovementCandidateInput): Promise<ImprovementCandidate> {
    if (!input.dedupeKey?.trim()) throw new Error("Improvement candidate requires dedupeKey");
    if (!input.proposedChange?.targetType?.trim()) throw new Error("Improvement candidate requires proposedChange.targetType");
    if (!input.proposedChange?.summary?.trim()) throw new Error("Improvement candidate requires proposedChange.summary");
    const domain = input.domain ?? DEFAULT_DOMAIN_ID;
    let candidate!: ImprovementCandidate;
    await this.store.update("candidate.upsert", (state: StoreState) => {
      const existing = Object.values(state.candidates).find(item => candidateKey(item.domain, item.dedupeKey) === candidateKey(domain, input.dedupeKey));
      candidate = existing ? mergeCandidate(existing, { ...input, domain }) : buildCandidate({ ...input, domain });
      state.candidates[candidate.id] = candidate;
    });
    await this.store.record("improvement.candidate.upserted", { candidate });
    return candidate;
  }

  async listCandidates(filter: { domain?: string; status?: string; limit?: number } = {}): Promise<ImprovementCandidate[]> {
    let candidates = Object.values((await this.store.load()).candidates);
    if (filter.domain) candidates = candidates.filter(candidate => candidate.domain === filter.domain);
    if (filter.status) candidates = candidates.filter(candidate => candidate.status === filter.status);
    candidates.sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt));
    return candidates.slice(0, filter.limit ?? candidates.length);
  }

  async createProposal(candidateId: string, options: CreateProposalOptions = {}): Promise<ImprovementProposal> {
    let proposal!: ImprovementProposal;
    let updatedCandidate!: ImprovementCandidate;
    await this.store.update("proposal.create", (state: StoreState) => {
      const candidate = state.candidates[candidateId];
      if (!candidate) throw new Error(`Unknown improvement candidate: ${candidateId}`);
      proposal = buildProposal(candidate, options);
      updatedCandidate = { ...candidate, status: "proposed", updatedAt: proposal.updatedAt };
      state.proposals[proposal.id] = proposal;
      state.candidates[candidateId] = updatedCandidate;
    });
    await this.store.record("improvement.proposal.created", { proposal, candidate: updatedCandidate });
    return proposal;
  }

  async listProposals(filter: { domain?: string; lifecycle?: string; limit?: number } = {}): Promise<ImprovementProposal[]> {
    let proposals = Object.values((await this.store.load()).proposals);
    if (filter.domain) proposals = proposals.filter(proposal => proposal.domain === filter.domain);
    if (filter.lifecycle) proposals = proposals.filter(proposal => proposal.lifecycle === filter.lifecycle);
    proposals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return proposals.slice(0, filter.limit ?? proposals.length);
  }

  async transitionProposal(proposalId: string, action: ProposalAction, options: TransitionProposalOptions = {}): Promise<ImprovementProposal> {
    let proposal!: ImprovementProposal;
    let candidate: ImprovementCandidate | undefined;
    await this.store.update("proposal.transition", (state: StoreState) => {
      const current = state.proposals[proposalId];
      if (!current) throw new Error(`Unknown improvement proposal: ${proposalId}`);
      proposal = transitionProposalRecord(current, action, options);
      state.proposals[proposal.id] = proposal;
      const currentCandidate = state.candidates[proposal.candidateId];
      if (currentCandidate) {
        const status = proposal.lifecycle === "rolledBack" ? "rolledBack" : proposal.lifecycle === "verified" ? "verified" : proposal.lifecycle === "rejected" ? "rejected" : proposal.lifecycle === "approved" ? "approved" : currentCandidate.status;
        candidate = { ...currentCandidate, status, updatedAt: proposal.updatedAt };
        state.candidates[currentCandidate.id] = candidate;
      }
    });
    await this.store.record(eventTypeForAction(action), { proposal, candidate });
    if (action === "approve") {
      for (const callback of this.approvalCallbacks) await callback(proposal);
    }
    return proposal;
  }

  async supersedeProposal(oldProposalId: string, newProposalId: string, note?: string): Promise<void> {
    let oldProposal: ImprovementProposal | undefined;
    let newProposal: ImprovementProposal | undefined;
    await this.store.update("proposal.supersede", (state: StoreState) => {
      oldProposal = state.proposals[oldProposalId];
      newProposal = state.proposals[newProposalId];
      if (!oldProposal) throw new Error(`Unknown old improvement proposal: ${oldProposalId}`);
      if (!newProposal) throw new Error(`Unknown new improvement proposal: ${newProposalId}`);
      oldProposal = { ...oldProposal, supersededBy: newProposalId, notes: note ? [...(oldProposal.notes ?? []), note] : oldProposal.notes, updatedAt: new Date().toISOString() };
      newProposal = { ...newProposal, supersedes: [...new Set([...(newProposal.supersedes ?? []), oldProposalId])], notes: note ? [...(newProposal.notes ?? []), note] : newProposal.notes, updatedAt: new Date().toISOString() };
      state.proposals[oldProposalId] = oldProposal;
      state.proposals[newProposalId] = newProposal;
    });
    await this.store.record("improvement.proposal.superseded", { oldProposal, newProposal, note });
  }

  registerActionRunner(runner: ImprovementActionRunner): void {
    this.runners.register(runner);
  }

  listActionRunners(filter: { domain?: string } = {}): ImprovementActionRunner[] {
    return this.runners.list(filter);
  }

  onProposalApproved(callback: (proposal: ImprovementProposal) => Promise<void> | void): void {
    this.approvalCallbacks.push(callback);
  }
}

function eventTypeForAction(action: ProposalAction): string {
  switch (action) {
    case "approve": return "improvement.proposal.approved";
    case "reject": return "improvement.proposal.rejected";
    case "record-action": return "improvement.proposal.action_recorded";
    case "verify": return "improvement.proposal.verified";
    case "rollback": return "improvement.proposal.rolled_back";
  }
}
