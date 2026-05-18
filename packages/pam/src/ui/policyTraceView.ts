import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PamObjectRef } from "../core/objects";
import { formatPamObjectRef } from "../core/objects";
import type { ServiceContext } from "../services/context";
import { policyTraceService, type PolicyTraceProjection } from "../services/policyTrace";
import { textBlock } from "./components";

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

function jsonLine(value: unknown): string { return JSON.stringify(value, null, 2).replace(/\n/g, " ").slice(0, 400); }

export function policyTraceLines(trace: PolicyTraceProjection): string[] {
  return [
    trace.title,
    `target: ${formatPamObjectRef(trace.target)}`,
    `policy: ${trace.policyId ?? "unknown"}${trace.policyHash ? ` · ${trace.policyHash.slice(0, 16)}` : ""}`,
    "",
    "Declared policy:",
    `  ${jsonLine(trace.declaredPolicy)}`,
    "",
    "Enforced tools:",
    `  mode=${trace.enforcedTools.mode ?? "unknown"} readOnly=${trace.enforcedTools.readOnly ?? "unknown"}`,
    `  allowlist=${trace.enforcedTools.allowlist.length ? trace.enforcedTools.allowlist.join(", ") : "none"}`,
    `  available=${trace.enforcedTools.availableTools.length ? trace.enforcedTools.availableTools.join(", ") : "unknown"}`,
    "",
    "Runtime guards:",
    ...(trace.runtimeGuards.length ? trace.runtimeGuards.map(guard => `  ${guard.severity ?? "info"} ${guard.ruleId}${guard.reason ? ` — ${guard.reason}` : ""}`) : ["  none recorded"]),
    "",
    "Matched gate decisions:",
    ...(trace.matchedGateDecisions.length ? trace.matchedGateDecisions.map(gate => `  ${gate.status}/${gate.severity} ${gate.gateId} ${gate.reason}${gate.runId ? ` run=${gate.runId}` : ""}${gate.taskId ? ` task=${gate.taskId}` : ""}${gate.invocationId ? ` invocation=${gate.invocationId}` : ""}`) : ["  none"]),
    "",
    "Manifest policy snapshots:",
    ...(trace.manifestSnapshots.length ? trace.manifestSnapshots.map(snapshot => `  manifest:${snapshot.manifestId} policy=${snapshot.policyId} tools=${snapshot.availableTools.join(",") || "none"}`) : ["  none"]),
    "",
    "Notes:",
    ...trace.notes.map(note => `  ${note}`),
    "",
    "esc close"
  ];
}

export async function openPolicyTraceView(_pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, ref: PamObjectRef): Promise<PolicyTraceProjection> {
  const trace = await policyTraceService(serviceCtx, ref);
  const lines = policyTraceLines(trace);
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.custom !== "function") {
    notify(ctx, lines.join("\n"), trace.matchedGateDecisions.some(decision => decision.status === "block") ? "warning" : "info");
    return trace;
  }
  await contextObject(ctx).ui.custom((_tui: any, theme: any, _kb: any, done: (value: null) => void) => {
    const accent = (text: string) => theme?.fg ? theme.fg("accent", text) : text;
    const block = textBlock([accent(`PAM Policy Trace · ${formatPamObjectRef(ref)}`), ...lines.slice(1)]);
    return { render: (width: number) => block.render(width), invalidate: () => block.invalidate(), handleInput: (data: string) => { if (data === "\u001b" || data === "escape" || data === "q") done(null); } };
  }, { overlay: true, overlayOptions: { width: "85%", margin: 1 } });
  return trace;
}
