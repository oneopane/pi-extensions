import type { WorkflowGateDecision } from "../types";
import { id, now } from "../store";
import { GovernanceRepo } from "../core/storage/governanceRepo";
import type { ServiceContext } from "./context";

export async function recordGateDecisionService(ctx: ServiceContext, request: Omit<WorkflowGateDecision, "decisionId" | "createdAt"> & { decisionId?: string }): Promise<WorkflowGateDecision> {
  const decision: WorkflowGateDecision = { ...request, decisionId: request.decisionId ?? id("gate-decision"), createdAt: now() };
  await new GovernanceRepo(ctx.store).recordGateDecision(decision);
  await ctx.store.record("pam.gate.decision", [decision], { runId: decision.runId ?? "gates", inputs: [{ gateId: decision.gateId, status: decision.status, severity: decision.severity, reason: decision.reason }], causality: { runId: decision.runId, taskId: decision.taskId } });
  return decision;
}

export async function warningGateService(ctx: ServiceContext, request: { gateId: string; reason: string; runId?: string; taskId?: string; invocationId?: string; agentId?: string; evidenceRefs?: string[]; severity?: "info" | "warn" | "error" | "critical" }): Promise<WorkflowGateDecision> {
  return recordGateDecisionService(ctx, { gateId: request.gateId, status: "warn", severity: request.severity ?? "warn", reason: request.reason, runId: request.runId, taskId: request.taskId, invocationId: request.invocationId, agentId: request.agentId, evidenceRefs: request.evidenceRefs ?? [], metadata: { warningOnly: true } });
}
