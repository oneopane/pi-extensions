import { access, mkdir } from "node:fs/promises";
import { constants } from "node:fs";
import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });
async function writable(id: string, title: string, path: string): Promise<PamDoctorItem> { try { await mkdir(path, { recursive: true }); await access(path, constants.R_OK | constants.W_OK); return item(id, "ok", title, path); } catch (error) { return item(id, "error", title, path, { evidence: error instanceof Error ? error.message : String(error), recommendedFix: "Check filesystem permissions." }); } }

export async function storageDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items = [
    await writable("storage.root", "Store directory writable", ctx.store.dir),
    await writable("storage.manifests", "Invocation manifests directory writable", ctx.store.invocationManifestsDir),
    await writable("storage.prompts", "Prompt snapshots directory writable", ctx.store.promptSnapshotsDir),
  ];
  try { await ctx.store.init(); await ctx.store.load(); items.push(item("storage.load", "ok", "Store init/load", `backend=${ctx.store.getBackendKind()}`, { evidence: ctx.store.getBackendCapabilities() })); }
  catch (error) { items.push(item("storage.load", "error", "Store init/load failed", error instanceof Error ? error.message : String(error))); }
  try { await ctx.store.record("pam.doctor.dry_run", [{ ok: true }], { inputs: [{ scope: "storage" }] }); items.push(item("storage.events", "ok", "Event append dry record", ctx.store.eventsPath)); }
  catch (error) { items.push(item("storage.events", "error", "Event append failed", error instanceof Error ? error.message : String(error))); }
  return items;
}
