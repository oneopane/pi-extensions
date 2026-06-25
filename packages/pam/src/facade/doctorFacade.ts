import type { ServiceContext } from "../services";
import { formatPamDoctorReport, runPamDoctor, type PamDoctorItem, type PamDoctorReport, type PamDoctorScope, type PamDoctorSeverity } from "../doctor";
import { normalizeDoctorContract } from "./contracts";
import type { PamDoctorParams, PamFacadeToolResult } from "./types";

const rank: Record<PamDoctorSeverity, number> = { ok: 0, info: 1, warning: 2, error: 3 };
const aliases: Record<string, PamDoctorScope> = { setup: "all", agents: "agent", workflows: "workflow" };
const plannedScopes: PamDoctorScope[] = ["all", "registry", "agent", "workflow", "policy", "storage", "runtime", "daemon", "sessions", "artifacts", "audit", "ui"];

function aggregate(items: PamDoctorItem[]): PamDoctorSeverity {
  return items.reduce((severity, item) => rank[item.severity] > rank[severity] ? item.severity : severity, "ok" as PamDoctorSeverity);
}

function counts(items: PamDoctorItem[]): Record<PamDoctorSeverity, number> {
  return items.reduce((acc, item) => { acc[item.severity] += 1; return acc; }, { ok: 0, info: 0, warning: 0, error: 0 } as Record<PamDoctorSeverity, number>);
}

function normalizeScope(scope: unknown): PamDoctorScope {
  if (scope === undefined || scope === null || scope === "") return "all";
  if (typeof scope !== "string") throw new Error(`Unknown PAM doctor scope: ${String(scope)}`);
  const normalized = aliases[scope] ?? scope;
  if (!plannedScopes.includes(normalized as PamDoctorScope)) throw new Error(`Unknown PAM doctor scope: ${scope}`);
  return normalized as PamDoctorScope;
}

function filterById(report: PamDoctorReport, id?: string): PamDoctorReport {
  if (!id) return report;
  const needle = id.toLowerCase();
  const items = report.items.filter(item => {
    if (item.id.toLowerCase() === needle || item.id.toLowerCase().includes(needle)) return true;
    if (item.title.toLowerCase().includes(needle) || item.detail.toLowerCase().includes(needle)) return true;
    return JSON.stringify(item.evidence ?? {}).toLowerCase().includes(needle);
  });
  if (items.length === 0) {
    items.push({ id: `${report.scope}.id-filter`, severity: "info", title: "No diagnostics matched id", detail: `No ${report.scope} diagnostic items matched id '${id}'.` });
  }
  return { ...report, severity: aggregate(items), items };
}

function formatSummary(report: PamDoctorReport, itemCounts: Record<PamDoctorSeverity, number>): string {
  const actionable = report.items.filter(item => item.severity === "error" || item.severity === "warning").slice(0, 5);
  const header = `PAM doctor ${report.scope}: ${report.severity} (ok=${itemCounts.ok}, info=${itemCounts.info}, warning=${itemCounts.warning}, error=${itemCounts.error})`;
  if (actionable.length === 0) return `${header}\nNo warnings or errors.`;
  return [header, ...actionable.map(item => `${item.severity.toUpperCase()} ${item.id}: ${item.title}`)].join("\n");
}

export async function pamDoctorFacadeService(ctx: ServiceContext, params: PamDoctorParams & { scope?: unknown } = {}): Promise<PamFacadeToolResult> {
  const scope = normalizeScope(params.scope);
  const fix = params.fix ?? "none";
  const format = params.format ?? "summary";
  if (fix !== "none" && fix !== "safe") throw new Error(`Unsupported PAM doctor fix mode: ${fix}`);
  if (format !== "summary" && format !== "detailed" && format !== "json") throw new Error(`Unsupported PAM doctor format: ${format}`);

  const report = filterById(await runPamDoctor(ctx, scope), params.id);
  const itemCounts = counts(report.items);
  const details = normalizeDoctorContract(report, itemCounts, { id: params.id, fix });
  const text = format === "json"
    ? JSON.stringify(details, null, 2)
    : format === "detailed"
      ? `${formatPamDoctorReport(report)}\ncounts=${JSON.stringify(itemCounts)}`
      : formatSummary(report, itemCounts);
  return { content: [{ type: "text", text }], details };
}
