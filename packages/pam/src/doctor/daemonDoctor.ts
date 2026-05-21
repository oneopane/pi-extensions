import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function daemonDoctor(_ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const disabled = process.env.PAM_DAEMON_DISABLED === "1" || process.env.PAM_DAEMON_DISABLED === "true";
  const endpoint = process.env.PAM_DAEMON_ENDPOINT ?? "auto";
  return [
    item("daemon.config", disabled ? "info" : "ok", "Daemon configuration", disabled ? "PAM daemon integration is disabled by PAM_DAEMON_DISABLED." : `Daemon endpoint configuration is '${endpoint}'.`, { evidence: { disabled, endpoint } }),
    item("daemon.reachability", "info", "Daemon reachability", "No live daemon client is attached to this doctor context; background work will use the configured runtime path or local fallback.", { recommendedFix: disabled ? "Unset PAM_DAEMON_DISABLED when daemon-backed execution is required." : undefined })
  ];
}
