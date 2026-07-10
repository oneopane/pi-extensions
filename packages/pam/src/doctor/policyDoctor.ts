import { listTypedRegistryPoliciesService, type ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });
const builtIns = ["no-tools", "read-only", "verify", "repo-edit", "shell-limited", "full-local"];

export async function policyDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const policies = await listTypedRegistryPoliciesService(ctx);
  return [
    item("policy.builtins", "ok", "Built-in policies", `Built-in policy aliases available: ${builtIns.join(", ")}.`, { evidence: builtIns }),
    item("policy.registry", policies.length ? "ok" : "info", "Registered policies", `${policies.length} project/global policy definition(s) loaded.`, { evidence: policies.map((policy: any) => policy.id) })
  ];
}
