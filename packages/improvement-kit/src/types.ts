export type FeedbackKind = "note" | "decision" | "issue" | "annotation" | "protocol" | "question";
export type FeedbackSeverity = "info" | "warn" | "error" | "critical";

export interface FormUiSchema {
  [key: string]: unknown;
}

export interface ReviewPolicy {
  approvalRequiredBeforeMutation?: boolean;
  proposalRequiredFor?: string[];
}

export interface FeedbackCategory {
  id: string;
  label: string;
  description?: string;
  kind?: FeedbackKind;
  schema?: unknown;
  uiSchema?: FormUiSchema;
}

export interface FeedbackTargetType {
  type: string;
  label: string;
  refPattern?: string;
  description?: string;
}

export interface FeedbackTargetRef {
  type: string;
  id: string;
  label?: string;
}

export interface EvidenceRef {
  kind: "session" | "file" | "artifact" | "url" | "ref" | "text";
  ref?: string;
  path?: string;
  lineStart?: number;
  lineEnd?: number;
  url?: string;
  text?: string;
  sha256?: string;
}

export interface FeedbackSource {
  type?: "user" | "model" | "extension" | "import" | "system";
  id?: string;
  label?: string;
}

export interface RecordFeedbackInput {
  domain?: string;
  category?: string;
  kind?: FeedbackKind;
  title?: string;
  body: string;
  payload?: unknown;
  severity?: FeedbackSeverity;
  labels?: string[];
  target?: FeedbackTargetRef;
  evidence?: EvidenceRef[];
  source?: FeedbackSource;
  sessionPath?: string;
}

export interface FeedbackRecord {
  id: string;
  domain: string;
  category: string;
  kind: FeedbackKind;
  title?: string;
  body: string;
  payload?: unknown;
  severity: FeedbackSeverity;
  status: "recorded" | "triaged" | "accepted" | "rejected" | "resolved";
  target?: FeedbackTargetRef;
  labels: string[];
  evidence: EvidenceRef[];
  source: FeedbackSource;
  sessionPath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImprovementCandidateInput {
  domain?: string;
  dedupeKey: string;
  severity?: string;
  priority?: number;
  evidence?: EvidenceRef[];
  proposedChange: {
    targetType: string;
    summary: string;
  };
}

export type ImprovementStatus = "queued" | "proposed" | "approved" | "rejected" | "verified" | "rolledBack";
export type ProposalLifecycle = "proposed" | "approved" | "rejected" | "verified" | "rolledBack";

export interface ImprovementCandidate {
  id: string;
  domain: string;
  dedupeKey: string;
  status: ImprovementStatus;
  priority: number;
  frequency: number;
  severity: string;
  evidence: EvidenceRef[];
  proposedChange: {
    targetType: string;
    summary: string;
    mutationAllowedBeforeApproval: false;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ImprovementAcceptedAction {
  actionType: string;
  summary: string;
  targetPaths: string[];
  evidence: EvidenceRef[];
  recordedAt: string;
}

export interface ImprovementProposal {
  id: string;
  domain: string;
  candidateId: string;
  lifecycle: ProposalLifecycle;
  proposedChange: {
    targetType: string;
    summary: string;
    mutationPolicy: "no-mutation-before-approval";
  };
  reviewerGate: {
    required: true;
    status: "pending" | "approved" | "rejected";
    reviewer?: string;
    decidedAt?: string;
    note?: string;
    evidence: EvidenceRef[];
  };
  acceptedAction?: ImprovementAcceptedAction;
  verification: {
    status: "pending" | "passed" | "failed";
    commands: string[];
    evidence?: EvidenceRef[];
    verifiedAt?: string;
  };
  rollback: {
    required: true;
    pointer: string;
    status: "pending" | "completed";
    evidence?: EvidenceRef[];
    rolledBackAt?: string;
  };
  supersedes?: string[];
  supersededBy?: string;
  notes?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateProposalOptions {
  rollbackPointer?: string;
  evidence?: EvidenceRef[];
}

export interface TransitionProposalOptions {
  reviewer?: string;
  note?: string;
  evidence?: Array<EvidenceRef | string>;
  actionType?: string;
  summary?: string;
  targetPaths?: string[];
  commands?: string[];
  verificationStatus?: "passed" | "failed";
  rollbackPointer?: string;
}

export interface ImprovementActionResult {
  ok: boolean;
  summary: string;
  evidence?: EvidenceRef[];
}

export interface ImprovementActionRunner {
  id: string;
  domain?: string;
  label: string;
  description?: string;
  canRun(proposal: ImprovementProposal): boolean | Promise<boolean>;
  run(proposal: ImprovementProposal, ctx: unknown): Promise<ImprovementActionResult>;
}

export interface FeedbackDomainRegistration {
  id: string;
  displayName: string;
  description?: string;
  categories?: FeedbackCategory[];
  targetTypes?: FeedbackTargetType[];
  defaultCategory?: string;
  defaultSeverity?: FeedbackSeverity;
  reviewPolicy?: ReviewPolicy;
  autoDiscovered?: boolean;
  hooks?: {
    onFeedbackRecorded?(record: FeedbackRecord): Promise<void> | void;
    deriveCandidates?(record: FeedbackRecord): Promise<ImprovementCandidateInput[]> | ImprovementCandidateInput[];
    resolveTargetLabel?(target: FeedbackTargetRef): Promise<string | undefined> | string | undefined;
  };
}

export interface FeedbackDomain extends Omit<FeedbackDomainRegistration, "hooks"> {
  categories: FeedbackCategory[];
  targetTypes: FeedbackTargetType[];
  autoDiscovered: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackFilter {
  domain?: string;
  category?: string;
  kind?: FeedbackKind;
  status?: FeedbackRecord["status"];
  limit?: number;
}

export interface StoreState {
  schemaVersion: 1;
  domains: Record<string, FeedbackDomain>;
  feedbackRecords: Record<string, FeedbackRecord>;
  candidates: Record<string, ImprovementCandidate>;
  proposals: Record<string, ImprovementProposal>;
}

export interface StoreEvent<TPayload = unknown> {
  id: string;
  type: string;
  timestamp: string;
  payload: TPayload;
}
