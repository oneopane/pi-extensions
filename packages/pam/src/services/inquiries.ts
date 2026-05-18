import { executeReadOnlyInquiry } from "../inquiry";
import { GovernanceRepo } from "../core/storage/governanceRepo";
import type { ServiceContext } from "./context";
export async function createInquiryService(ctx: ServiceContext, request: { question: string; runId?: string; taskId?: string; agentId?: string; sessionPath?: string }) { return new GovernanceRepo(ctx.store).createInquiry(request); }
export async function answerInquiryService(ctx: ServiceContext, inquiryId: string, answer: string) { return new GovernanceRepo(ctx.store).answerInquiry(inquiryId, answer); }
export async function executeInquiryService(ctx: ServiceContext, inquiryId: string, options: { invokePi?: boolean; piBin?: string; timeoutMs?: number } = {}) { return executeReadOnlyInquiry(ctx.store, inquiryId, options); }
export async function listInquiriesService(ctx: ServiceContext) { return new GovernanceRepo(ctx.store).listInquiries(); }
