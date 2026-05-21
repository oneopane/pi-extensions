import { statusSnapshotService, type ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function runtimeDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items: PamDoctorItem[] = [];
  try {
    const snapshot = await statusSnapshotService(ctx);
    items.push(item("runtime.snapshot", "ok", "Runtime snapshot", `runs=${snapshot.counts.runs} queued=${snapshot.counts.queued} running=${snapshot.counts.running}`, { evidence: snapshot.counts }));
    items.push(item("runtime.backend", snapshot.backend === "unknown" ? "info" : "ok", "Dispatch backend", snapshot.backend));
  } catch (error) { items.push(item("runtime.snapshot", "error", "Runtime snapshot failed", error instanceof Error ? error.message : String(error))); }
  items.push(item("runtime.sdk-dispatch", process.env.PAM_FAKE_SDK_DISPATCH === "1" ? "info" : "ok", "SDK dispatch path", process.env.PAM_FAKE_SDK_DISPATCH === "1" ? "fake dispatch enabled" : "SDK dispatch module available"));
  return items;
}
