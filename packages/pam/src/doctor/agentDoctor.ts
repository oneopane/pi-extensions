import { listTypedRegistryAgentsService, listTypedRegistryPoliciesService, type ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";
import { readableSourceItem } from "./registryDoctor";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function agentDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items: PamDoctorItem[] = [];
  const [agents, policies] = await Promise.all([listTypedRegistryAgentsService(ctx), listTypedRegistryPoliciesService(ctx)]);
  const policyIds = new Set(policies.map((p: any) => p.id));
  items.push(item("agent.count", agents.length ? "ok" : "warning", "Typed agents", `${agents.length} typed agent definition(s) loaded.`, { recommendedFix: agents.length ? undefined : "Add or reload typed PAM agents." }));
  for (const agent of agents as any[]) {
    items.push(item(`agent.${agent.id}.revision`, agent.currentRevisionId ? "ok" : "error", "Active revision", agent.currentRevisionId ?? "missing", { evidence: { status: agent.status, kind: agent.kind } }));
    items.push(await readableSourceItem(agent.id, agent.sourcePath));
    items.push(item(`agent.${agent.id}.schema`, agent.inputSchema && agent.outputSchema ? "ok" : "error", "Schemas present", `input=${Boolean(agent.inputSchema)} output=${Boolean(agent.outputSchema)}`));
    const policy = agent.defaults?.policy;
    if (policy) items.push(item(`agent.${agent.id}.policy`, policyIds.has(policy) || ["no-tools", "read-only", "verify", "repo-edit", "shell-limited", "full-local"].includes(policy) ? "ok" : "warning", "Default policy resolves", policy, { recommendedFix: policyIds.has(policy) ? undefined : "Define this policy or use a named built-in policy." }));
  }
  return items;
}
