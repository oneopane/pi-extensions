import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function daemonDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const disabled = process.env.PAM_DAEMON_DISABLED === "1" || process.env.PAM_DAEMON_DISABLED === "true";
  const endpoint = process.env.PAM_DAEMON_ENDPOINT ?? "auto";
  const state = await ctx.store.load();
  const backgrounds = Object.values(state.backgroundInvocations ?? {}) as any[];
  const withProcessRefs = backgrounds.filter(background => background.processJobRef?.jobId);
  return [
    item("daemon.config", disabled ? "info" : "ok", "Daemon configuration", disabled ? "PAM daemon integration is disabled by PAM_DAEMON_DISABLED." : `Daemon endpoint configuration is '${endpoint}'.`, { evidence: { disabled, endpoint, readinessStatus: disabled ? "unknown" : "ready" } }),
    item("daemon.reachability", "info", "Daemon reachability", "No live daemon client is attached to this doctor context; background work will use the configured runtime path or local fallback.", { evidence: { readinessStatus: "unknown" }, recommendedFix: disabled ? "Unset PAM_DAEMON_DISABLED when daemon-backed execution is required." : undefined }),
    item("daemon.process-axi.refs", withProcessRefs.length ? "ok" : "info", "process-axi refs", withProcessRefs.length ? `${withProcessRefs.length} background invocation(s) have process-axi refs/log metadata.` : "No process-axi background refs are recorded yet; detached-run log readiness is unknown until a background run produces a processJobRef.", { evidence: { readinessStatus: withProcessRefs.length ? "ready" : "unknown", backgrounds: backgrounds.length, withProcessRefs: withProcessRefs.length } })
  ];
}
