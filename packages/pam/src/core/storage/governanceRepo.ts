import type { MeshStore } from "../../store";
import type { InquiryRecord, WorkflowGateDecision } from "../../types";
import { id, now } from "./storeCore";

export class GovernanceRepo {
  constructor(private readonly store: MeshStore) {}

  async createInquiry(args: { question: string; runId?: string; taskId?: string; agentId?: string; sessionPath?: string; evidence?: unknown[] }): Promise<InquiryRecord> {
    const inquiry = await this.store.update("governance.createInquiry", state => { const at = now(); const inquiry: InquiryRecord = { inquiryId: id("inquiry"), question: args.question, runId: args.runId, taskId: args.taskId, agentId: args.agentId, sessionPath: args.sessionPath, status: "created", evidence: (args.evidence ?? []) as any, createdAt: at, isolation: { readOnly: true, mutatedActiveState: false, activePromptUnchanged: true, activeSessionUnchanged: true, worktreeUnchanged: true, queuesUnchanged: true, outputPathUnchanged: true } }; state.inquiries[inquiry.inquiryId] = inquiry; return inquiry; });
    await this.store.record("inquiry.created", [inquiry], { runId: args.runId ?? "inquiry", actor: { type: "operator", id: "mesh-operator" }, inputs: [{ question: args.question, links: { runId: args.runId, taskId: args.taskId, agentId: args.agentId, sessionPath: args.sessionPath } }], causality: { runId: args.runId, taskId: args.taskId } });
    return inquiry;
  }

  async answerInquiry(inquiryId: string, answer: string, evidence: unknown[] = []): Promise<InquiryRecord> {
    const inquiry = await this.store.update("governance.answerInquiry", state => { const inquiry = state.inquiries[inquiryId]; if (!inquiry) throw new Error(`Unknown inquiry: ${inquiryId}`); inquiry.answer = answer; inquiry.evidence = [...inquiry.evidence, ...(evidence as any[])]; inquiry.status = "answered"; inquiry.answeredAt = now(); return inquiry; });
    await this.store.record("inquiry.answered", [inquiry], { runId: inquiry.runId ?? "inquiry", actor: { type: "system", id: "read-only-inquiry" }, inputs: [{ inquiryId, answer }], causality: { runId: inquiry.runId, taskId: inquiry.taskId } });
    return inquiry;
  }

  async recordGateDecision(decision: WorkflowGateDecision): Promise<WorkflowGateDecision> {
    return this.store.update("governance.recordGateDecision", state => { state.gateDecisions ??= {}; state.gateDecisions[decision.decisionId] = decision; return decision; });
  }

  async listInquiries(): Promise<InquiryRecord[]> { const state = await this.store.load(); return Object.values(state.inquiries); }
}

export function governanceRepo(store: MeshStore): GovernanceRepo { return new GovernanceRepo(store); }
