import { statusSnapshotService, type ServiceContext } from "../services";
import { smokeTestPiSdkAdapter } from "../sdkDispatch";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function runtimeDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const items: PamDoctorItem[] = [];
  try {
    const snapshot = await statusSnapshotService(ctx);
    items.push(item("runtime.snapshot", "ok", "Runtime snapshot", `runs=${snapshot.counts.runs} queued=${snapshot.counts.queued} running=${snapshot.counts.running}`, { evidence: snapshot.counts }));
    items.push(item("runtime.backend", snapshot.backend === "unknown" ? "info" : "ok", "Dispatch backend", snapshot.backend));
  } catch (error) { items.push(item("runtime.snapshot", "error", "Runtime snapshot failed", error instanceof Error ? error.message : String(error))); }
  const sdkSmoke = await smokeTestPiSdkAdapter();
  items.push(item("runtime.sdk-dispatch", sdkSmoke.ok ? "ok" : "error", "SDK dispatch path", sdkSmoke.ok ? "Pi SDK createAgentSession available" : `Pi SDK unavailable: ${sdkSmoke.blocker ?? "unknown error"}`, { evidence: sdkSmoke }));
  if (process.env.PAM_FAKE_SDK_DISPATCH === "1") items.push(item("runtime.sdk-dispatch.fake", "info", "Fake SDK dispatch", "PAM_FAKE_SDK_DISPATCH=1 is enabled for tests/diagnostics only"));
  items.push(item("runtime.dummy-smoke", "info", "Dummy model smoke", "Dummy end-to-end smoke is not run by read-only doctor; use targeted tests for active smoke evidence.", { evidence: { readinessStatus: "deferred" } }));
  return items;
}
