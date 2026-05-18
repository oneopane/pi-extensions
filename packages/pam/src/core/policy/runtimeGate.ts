import type { EffectivePolicy, WorkflowGateDecision } from "../../types";
import type { MeshStore } from "../../store";
import { GovernanceRepo } from "../storage/governanceRepo";

export interface PamPolicyDecision {
  decisionId: string;
  allowed: boolean;
  reason: string;
  severity: "info" | "warn" | "error" | "critical";
  ruleId: string;
  toolName?: string;
  eventType?: string;
}

type JsonObject = Record<string, unknown>;
export interface RuntimeGuardRule {
  ruleId: string;
  severity: PamPolicyDecision["severity"];
  applies(event: JsonObject, effectivePolicy?: EffectivePolicy): boolean;
  reason: string;
}

function safe(value: unknown): JsonObject { return value && typeof value === "object" ? value as JsonObject : {}; }
function commandFrom(input: unknown): string { const value = safe(input).command; return typeof value === "string" ? value : ""; }
function decisionId(): string { return `policy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

export const runtimeGuardRules: RuntimeGuardRule[] = [
  { ruleId: "PAM-TOOL-BASH-RM-RF", severity: "critical", reason: "PAM policy blocks broad recursive remove commands.", applies(event) { const e = safe(event); return e.toolName === "bash" && /\brm\s+(-rf?|--recursive)\s+\/?(?:\s|$)/i.test(commandFrom(safe(e.input))); } },
  { ruleId: "PAM-TOOL-SECRET-FILE", severity: "error", reason: "PAM policy blocks direct writes to .env files.", applies(event) { const e = safe(event); const input = safe(e.input); return (e.toolName === "write" || e.toolName === "edit") && typeof input.path === "string" && /(^|\/)\.env(?:\.|$)/.test(input.path); } }
];

const runtimeGuardImplementations = new Map(runtimeGuardRules.map(rule => [rule.ruleId, rule]));
function activeRuntimeGuards(effectivePolicy?: EffectivePolicy): RuntimeGuardRule[] {
  if (!effectivePolicy) return runtimeGuardRules;
  return effectivePolicy.runtimeGuards.map(guard => {
    const implementation = runtimeGuardImplementations.get(guard.ruleId);
    return implementation ? { ...implementation, severity: guard.severity, reason: guard.reason ?? implementation.reason } : undefined;
  }).filter((rule): rule is RuntimeGuardRule => Boolean(rule));
}

export function evaluateToolPolicy(event: unknown, effectivePolicy?: EffectivePolicy): PamPolicyDecision {
  const e = safe(event);
  const toolName = typeof e.toolName === "string" ? e.toolName : undefined;
  const matched = activeRuntimeGuards(effectivePolicy).find(rule => rule.applies(e, effectivePolicy));
  if (matched) return { decisionId: decisionId(), allowed: false, reason: matched.reason, severity: matched.severity, ruleId: matched.ruleId, toolName, eventType: "tool_call" };
  return { decisionId: decisionId(), allowed: true, reason: effectivePolicy ? `Allowed by compiled PAM policy ${effectivePolicy.policyId}.` : "Allowed by default PAM policy.", severity: "info", ruleId: "PAM-DEFAULT-ALLOW", toolName, eventType: "tool_call" };
}

export async function recordPolicyDecision(store: MeshStore, decision: PamPolicyDecision, event: unknown, sessionPath?: string): Promise<void> {
  const e = safe(event);
  const toolCallId = typeof e.toolCallId === "string" ? e.toolCallId : undefined;
  const turnId = typeof e.turnId === "string" ? e.turnId : undefined;
  const sessionId = typeof e.sessionId === "string" ? e.sessionId : undefined;
  const gateDecision: WorkflowGateDecision = { decisionId: decision.decisionId, gateId: decision.ruleId, status: decision.allowed ? (decision.severity === "warn" ? "warn" : "pass") : "block", severity: decision.severity, reason: decision.reason, runId: typeof e.runId === "string" ? e.runId : undefined, taskId: typeof e.taskId === "string" ? e.taskId : undefined, evidenceRefs: toolCallId ? [`toolCall:${toolCallId}`] : [], createdAt: new Date().toISOString(), metadata: { toolName: decision.toolName, sessionPath, turnId, sessionId } as any };
  await new GovernanceRepo(store).recordGateDecision(gateDecision);
  await store.record("pam.gate.decision", [gateDecision], { actor: { type: "system", id: "pam-policy" }, inputs: [{ ruleId: decision.ruleId, allowed: decision.allowed, severity: decision.severity }], causality: { runId: gateDecision.runId, taskId: gateDecision.taskId } });
  await store.record("policy.decision", [{ ...decision, sessionPath, toolCallId, turnId, sessionId, causedBy: { eventType: "tool_call", toolCallId, turnId, sessionId } }], { actor: { type: "system", id: "pam-policy" }, inputs: [{ eventType: decision.eventType, toolName: decision.toolName, ruleId: decision.ruleId, allowed: decision.allowed, reason: decision.reason, sessionPath, toolCallId, turnId, sessionId }], causality: { runId: typeof e.runId === "string" ? e.runId : undefined, taskId: typeof e.taskId === "string" ? e.taskId : undefined } });
}
