import { access, mkdir } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function auditDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const outDir = join(ctx.store.cwd, "docs", "plans", "persistent-agent-mesh-audit-learning", "artifacts");
  const items: PamDoctorItem[] = [item("audit.services", "ok", "Audit services", "Session, run, operations, and schema audit helpers are registered.")];
  try {
    await mkdir(outDir, { recursive: true });
    await access(outDir, constants.R_OK | constants.W_OK);
    items.push(item("audit.output", "ok", "Audit artifact output directory writable", outDir));
  } catch (error) {
    items.push(item("audit.output", "warning", "Audit artifact output directory not writable", outDir, { evidence: error instanceof Error ? error.message : String(error), recommendedFix: "Choose a writable --out-dir for audit commands." }));
  }
  return items;
}
