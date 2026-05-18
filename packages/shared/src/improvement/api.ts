import type { CreateProposalOptions, EvidenceRef, FeedbackDomain, FeedbackDomainRegistration, FeedbackFilter, FeedbackRecord, ImprovementActionRunner, ImprovementCandidate, ImprovementCandidateInput, ImprovementProposal, RecordFeedbackInput, TransitionProposalOptions } from "./types";
import type { SessionExcerptParams, SessionExcerptResponse, SessionSearchParams, SessionSearchResponse } from "./evidence/sessionSearch";

export interface DomainRegistryApi {
  register(registration: FeedbackDomainRegistration): Promise<FeedbackDomain> | FeedbackDomain;
  list(): FeedbackDomain[];
  get(id: string): FeedbackDomain | undefined;
}

export interface FeedbackApi {
  registerDomain(registration: FeedbackDomainRegistration): Promise<FeedbackDomain> | FeedbackDomain;
  listDomains(): FeedbackDomain[];
  getDomain(id: string): FeedbackDomain | undefined;
  record(input: RecordFeedbackInput): Promise<FeedbackRecord>;
  list(filter?: FeedbackFilter): Promise<FeedbackRecord[]>;
  get(id: string): Promise<FeedbackRecord | undefined>;
  update(id: string, patch: Partial<FeedbackRecord>): Promise<FeedbackRecord>;
  resolve(id: string, options?: { note?: string }): Promise<FeedbackRecord>;
}

export interface EvidenceApi {
  searchSessions(params: SessionSearchParams): Promise<SessionSearchResponse>;
  excerptSession(params: SessionExcerptParams): Promise<SessionExcerptResponse>;
  linkEvidence(input: { feedbackId?: string; proposalId?: string; evidence: Array<EvidenceRef | string> }): Promise<void>;
}

export interface ImprovementsApi {
  upsertCandidate(input: ImprovementCandidateInput): Promise<ImprovementCandidate>;
  listCandidates(filter?: { domain?: string; status?: string; limit?: number }): Promise<ImprovementCandidate[]>;
  createProposal(candidateId: string, options?: CreateProposalOptions): Promise<ImprovementProposal>;
  listProposals(filter?: { domain?: string; lifecycle?: string; limit?: number }): Promise<ImprovementProposal[]>;
  transitionProposal(proposalId: string, action: "approve" | "reject" | "record-action" | "verify" | "rollback", options?: TransitionProposalOptions): Promise<ImprovementProposal>;
  supersedeProposal(oldProposalId: string, newProposalId: string, note?: string): Promise<void>;
  registerActionRunner(runner: ImprovementActionRunner): void;
  listActionRunners(filter?: { domain?: string }): ImprovementActionRunner[];
  onProposalApproved(callback: (proposal: ImprovementProposal) => Promise<void> | void): void;
}

export interface FormsApi {
  skeleton(schema: unknown): unknown;
  usesJsonFallback(schema: unknown): boolean;
  validate(schema: unknown, value: unknown): { ok: boolean; issues: unknown[] };
  collect<T = unknown>(ctx: unknown, options: unknown): Promise<{ status: "submitted"; value: T } | { status: "cancelled" } | { status: "invalid"; issues: unknown[] }>;
  wizard<TStepIds extends string>(ctx: unknown, options: unknown): Promise<{ status: "submitted"; value: Record<TStepIds, unknown> } | { status: "cancelled" } | { status: "invalid"; issues: unknown[] }>;
}

export interface ImprovementKitApi {
  feedback: FeedbackApi;
  evidence: EvidenceApi;
  improvements: ImprovementsApi;
  forms: FormsApi;
  domains: DomainRegistryApi;
}
