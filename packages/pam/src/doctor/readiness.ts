import type { PamDoctorItem, PamDoctorSeverity } from "./types";

export type ReadinessStatus = "ready" | "degraded" | "not_ready" | "unknown" | "deferred";
export type ReadinessSlot = {
  status: ReadinessStatus;
  severity: PamDoctorSeverity;
  summary: string;
  itemIds?: string[];
};

export const readinessSlots = ["registry", "approvedAgents", "sdkDispatch", "dummySmoke", "executorMode", "policyEnforcement", "childTools", "processAxi", "sessionIndexing", "jjEvidence", "lastOrchestrationFailure"] as const;
export type ReadinessSlotName = (typeof readinessSlots)[number];

const severityRank: Record<PamDoctorSeverity, number> = { ok: 0, info: 1, warning: 2, error: 3 };
const statusRank: Record<ReadinessStatus, number> = { ready: 0, deferred: 1, unknown: 2, degraded: 3, not_ready: 4 };

function isRecord(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function explicitReadinessStatus(item: PamDoctorItem): ReadinessStatus | undefined {
  const evidence = item.evidence;
  const status = isRecord(evidence) ? evidence.readinessStatus : undefined;
  return status === "ready" || status === "degraded" || status === "not_ready" || status === "unknown" || status === "deferred" ? status : undefined;
}
function statusFromSeverity(severity: PamDoctorSeverity): ReadinessStatus {
  if (severity === "error") return "not_ready";
  if (severity === "warning") return "degraded";
  if (severity === "ok") return "ready";
  return "unknown";
}
function aggregateSeverity(items: PamDoctorItem[]): PamDoctorSeverity {
  return items.reduce((severity, item) => severityRank[item.severity] > severityRank[severity] ? item.severity : severity, "ok" as PamDoctorSeverity);
}
function aggregateStatus(items: PamDoctorItem[], severity: PamDoctorSeverity): ReadinessStatus {
  const explicit = items.map(explicitReadinessStatus).filter(Boolean) as ReadinessStatus[];
  if (!explicit.length) return statusFromSeverity(severity);
  return explicit.reduce((status, next) => statusRank[next] > statusRank[status] ? next : status, "ready" as ReadinessStatus);
}

function slotFromItems(items: PamDoctorItem[], ids: string[], summary: string): ReadinessSlot {
  const matched = items.filter(item => ids.some(id => item.id.startsWith(id)));
  if (!matched.length) return { status: "unknown", severity: "info", summary: `${summary}: not checked in this scope.`, itemIds: [] };
  const severity = aggregateSeverity(matched);
  const status = aggregateStatus(matched, severity);
  return { status, severity, summary: matched.map(item => `${item.id}: ${item.detail}`).join(" | ").slice(0, 800), itemIds: matched.map(item => item.id) };
}

function deferred(summary: string): ReadinessSlot {
  return { status: "deferred", severity: "info", summary, itemIds: [] };
}

export function buildDoctorChecks(items: PamDoctorItem[]): Record<ReadinessSlotName, ReadinessSlot> {
  return {
    registry: slotFromItems(items, ["registry."], "Registry"),
    approvedAgents: slotFromItems(items, ["agent.count", "agent."], "Approved/active typed agents"),
    sdkDispatch: slotFromItems(items, ["runtime.sdk-dispatch"], "SDK dispatch"),
    dummySmoke: slotFromItems(items, ["runtime.dummy-smoke"], "Dummy end-to-end smoke"),
    executorMode: slotFromItems(items, ["daemon.config", "daemon.reachability", "runtime.backend"], "Executor mode"),
    policyEnforcement: slotFromItems(items, ["policy."], "Policy registry and enforcement evidence"),
    childTools: slotFromItems(items, ["policy.child-tools", "runtime.child-tools"], "Child tool exposure"),
    processAxi: slotFromItems(items, ["daemon.process-axi"], "process-axi diagnostic refs"),
    sessionIndexing: slotFromItems(items, ["sessions."], "Session indexing/bindings"),
    jjEvidence: deferred("jj evidence refs are deferred in this slice; no bounded producer has recorded real jj evidence refs."),
    lastOrchestrationFailure: slotFromItems(items, ["runtime.snapshot", "runtime.last-failure"], "Last orchestration failure"),
  };
}
