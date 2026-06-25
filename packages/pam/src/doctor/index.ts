import type { ServiceContext } from "../services";
import type { PamDoctorItem, PamDoctorReport, PamDoctorScope, PamDoctorSeverity } from "./types";
import { agentDoctor } from "./agentDoctor";
import { registryDoctor } from "./registryDoctor";
import { runtimeDoctor } from "./runtimeDoctor";
import { storageDoctor } from "./storageDoctor";
import { workflowDoctor } from "./workflowDoctor";
import { policyDoctor } from "./policyDoctor";
import { daemonDoctor } from "./daemonDoctor";
import { sessionDoctor } from "./sessionDoctor";
import { artifactDoctor } from "./artifactDoctor";
import { auditDoctor } from "./auditDoctor";
import { uiDoctor } from "./uiDoctor";
export * from "./types";
export * from "./readiness";
export * from "./agentDoctor";
export * from "./registryDoctor";
export * from "./runtimeDoctor";
export * from "./storageDoctor";
export * from "./workflowDoctor";
export * from "./policyDoctor";
export * from "./daemonDoctor";
export * from "./sessionDoctor";
export * from "./artifactDoctor";
export * from "./auditDoctor";
export * from "./uiDoctor";

const scopes: PamDoctorScope[] = ["registry", "agent", "workflow", "policy", "storage", "runtime", "daemon", "sessions", "artifacts", "audit", "ui"];
const rank: Record<PamDoctorSeverity, number> = { ok: 0, info: 1, warning: 2, error: 3 };
function aggregate(items: PamDoctorItem[]): PamDoctorSeverity { return items.reduce((s, i) => rank[i.severity] > rank[s] ? i.severity : s, "ok" as PamDoctorSeverity); }

export async function runPamDoctor(ctx: ServiceContext, scope: PamDoctorScope = "all"): Promise<PamDoctorReport> {
  if (scope !== "all" && !scopes.includes(scope)) throw new Error(`Unknown PAM doctor scope: ${scope}`);
  const selected = scope === "all" ? scopes : [scope];
  const items: PamDoctorItem[] = [];
  for (const s of selected) {
    if (s === "registry") items.push(...await registryDoctor(ctx));
    else if (s === "agent") items.push(...await agentDoctor(ctx));
    else if (s === "workflow") items.push(...await workflowDoctor(ctx));
    else if (s === "policy") items.push(...await policyDoctor(ctx));
    else if (s === "storage") items.push(...await storageDoctor(ctx));
    else if (s === "runtime") items.push(...await runtimeDoctor(ctx));
    else if (s === "daemon") items.push(...await daemonDoctor(ctx));
    else if (s === "sessions") items.push(...await sessionDoctor(ctx));
    else if (s === "artifacts") items.push(...await artifactDoctor(ctx));
    else if (s === "audit") items.push(...await auditDoctor(ctx));
    else if (s === "ui") items.push(...await uiDoctor(ctx));
  }
  return { scope, severity: aggregate(items), items };
}

export function formatPamDoctorReport(report: PamDoctorReport): string {
  return [`PAM doctor ${report.scope}: ${report.severity}`, ...report.items.map(i => `${i.severity.toUpperCase()} ${i.id}: ${i.title} — ${i.detail}${i.recommendedFix ? `\n  fix: ${i.recommendedFix}` : ""}`)].join("\n");
}
