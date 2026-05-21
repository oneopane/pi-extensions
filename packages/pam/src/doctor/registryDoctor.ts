import { access } from "node:fs/promises";
import { reloadTypedRegistryService, type ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function registryDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items: PamDoctorItem[] = [];
  try {
    const snapshot = await reloadTypedRegistryService(ctx, { cwd: ctx.store.cwd });
    items.push(item("registry.reload", snapshot.errors.length ? "error" : "ok", "Registry reload", `agents=${snapshot.agents.length} prompts=${snapshot.prompts.length} policies=${snapshot.policies.length} errors=${snapshot.errors.length}`, { evidence: snapshot.errors, recommendedFix: snapshot.errors.length ? "Fix registry TypeScript errors and run pam_registry reload." : undefined }));
    const ids = snapshot.agents.map((a: any) => a.id);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    items.push(item("registry.duplicates", duplicates.length ? "warning" : "ok", "Duplicate agent IDs", duplicates.length ? duplicates.join(", ") : "No duplicate typed agent IDs detected.", { evidence: duplicates }));
  } catch (error) {
    items.push(item("registry.reload", "error", "Registry reload failed", error instanceof Error ? error.message : String(error), { recommendedFix: "Inspect trusted-local PAM definition files." }));
  }
  return items;
}

export async function readableSourceItem(id: string, sourcePath?: string): Promise<PamDoctorItem> {
  if (!sourcePath) return item(`agent.${id}.source`, "error", "Source path missing", `Agent ${id} has no sourcePath.`);
  try { await access(sourcePath); return item(`agent.${id}.source`, "ok", "Source path readable", sourcePath); }
  catch (error) { return item(`agent.${id}.source`, "error", "Source path not readable", sourcePath, { evidence: error instanceof Error ? error.message : String(error), recommendedFix: "Restore or remove the broken registry definition." }); }
}
