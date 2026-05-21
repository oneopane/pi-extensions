export type PamDoctorSeverity = "ok" | "info" | "warning" | "error";
export type PamDoctorScope = "registry" | "agent" | "workflow" | "policy" | "storage" | "runtime" | "daemon" | "sessions" | "artifacts" | "audit" | "ui" | "all";

export interface PamDoctorItem {
  id: string;
  severity: PamDoctorSeverity;
  title: string;
  detail: string;
  evidence?: unknown;
  recommendedFix?: string;
  safeFixAvailable?: boolean;
}

export interface PamDoctorReport {
  scope: PamDoctorScope;
  severity: PamDoctorSeverity;
  items: PamDoctorItem[];
}
