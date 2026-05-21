import type { ServiceContext } from "../services";
import type { PamDoctorItem } from "./types";

const item = (id: string, severity: PamDoctorItem["severity"], title: string, detail: string, extra: Partial<PamDoctorItem> = {}): PamDoctorItem => ({ id, severity, title, detail, ...extra });

export async function sessionDoctor(ctx: ServiceContext): Promise<PamDoctorItem[]> {
  const state = await ctx.store.load();
  const invocations = Object.values(state.invocations ?? {}) as any[];
  const withSessions = invocations.filter(invocation => invocation.session?.sessionId || invocation.session?.sessionPath);
  const failedBindings = invocations.filter(invocation => invocation.session?.bindingStatus === "failed");
  const interactable = invocations.filter(invocation => invocation.session?.interactable);
  return [
    item("sessions.bindings", failedBindings.length ? "warning" : "ok", "Agent session bindings", `${withSessions.length}/${invocations.length} invocation(s) have session binding metadata; failed=${failedBindings.length}.`, { evidence: { total: invocations.length, withSessions: withSessions.length, failed: failedBindings.length } }),
    item("sessions.interactable", interactable.length ? "ok" : "info", "Interactable sessions", interactable.length ? `${interactable.length} invocation session(s) are marked interactable.` : "No interactable invocation sessions are currently recorded in the store.")
  ];
}
