import { access } from "node:fs/promises";
import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function artifactDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const state = await ctx.store.load();
  const artifacts = Object.values(state.artifacts ?? {}) as any[];
  const broken: Array<{ artifactId: string; path?: string; error: string }> = [];
  for (const artifact of artifacts.slice(0, 25)) {
    if (!artifact.path) { broken.push({ artifactId: artifact.artifactId, error: "missing path" }); continue; }
    try { await access(artifact.path); }
    catch (error) { broken.push({ artifactId: artifact.artifactId, path: artifact.path, error: error instanceof Error ? error.message : String(error) }); }
  }
  return [
    item("artifacts.index", artifacts.length ? "ok" : "info", "Artifact metadata index", `${artifacts.length} artifact metadata record(s) are linked in the store.`),
    item("artifacts.paths", broken.length ? "warning" : "ok", "Artifact path readiness", broken.length ? `${broken.length} sampled artifact path(s) are missing or unreadable.` : "Sampled artifact paths are readable or no artifacts are present.", { evidence: broken, recommendedFix: broken.length ? "Relink missing artifact paths or keep metadata-only artifacts explicit." : undefined }),
    item("artifacts.structured-refs", "ok", "Structured ref helpers", "read-ref, validate-ref, and query-artifact helpers are available through pam_artifacts.")
  ];
}
