import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPamStore, pamToolSurface } from "./src/registerSupport";
import { evaluateToolPolicy, recordPolicyDecision } from "./src/policy";
import { registerCoreTools } from "./src/registerCoreTools";
import { registerOpsTools } from "./src/registerOpsTools";
import { registerFacadeTools } from "./src/facade/registerFacadeTools";
import { registerUi } from "./src/registerUi";
import { registerPamImprovementKitDomain } from "./src/integrations/improvementKit";

type JsonObject = Record<string, unknown>;
const baseDir = dirname(fileURLToPath(import.meta.url));
const store = () => getPamStore();
function safe(value: unknown): JsonObject { return value && typeof value === "object" ? value as JsonObject : {}; }
function getSessionPath(ctx: unknown): string | undefined { const sessionManager = safe(safe(ctx).sessionManager); const getSessionFile = sessionManager.getSessionFile; return typeof getSessionFile === "function" ? getSessionFile.call(sessionManager) : undefined; }
function hasUi(ctx: unknown): boolean { return safe(ctx).hasUI === true && !!safe(ctx).ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = safe(safe(ctx).ui); const fn = ui.notify; if (hasUi(ctx) && typeof fn === "function") fn.call(ui, message, level); }
function setStatus(ctx: unknown, key: string, value: string): void { const ui = safe(safe(ctx).ui); const fn = ui.setStatus; if (hasUi(ctx) && typeof fn === "function") fn.call(ui, key, value); }
async function telemetry(eventType: string, event: unknown, ctx: unknown): Promise<void> {
  const c = safe(ctx); const sessionManager = safe(c.sessionManager); const getSessionFile = sessionManager.getSessionFile;
  const sessionPath = typeof getSessionFile === "function" ? getSessionFile.call(sessionManager) : undefined;
  await store().record(`pi.extension.${eventType}`, [{ eventType, keys: Object.keys(safe(event)).sort(), sessionPath }], { actor: { type: "system", id: "pi-extension" }, inputs: [{ eventType, sessionPath }] });
}

export default function persistentAgentMesh(pi: ExtensionAPI) {
  registerPamImprovementKitDomain(pi);
  const surface = pamToolSurface();
  if (surface === "full" || surface === "both") {
    registerCoreTools(pi);
    registerOpsTools(pi);
  }
  if (surface === "compact" || surface === "both") registerFacadeTools(pi);
  registerUi(pi);

  pi.on("resources_discover", () => ({
    skillPaths: [join(baseDir, "resources", "skills", "pam-orchestration", "SKILL.md")],
    promptPaths: [
      join(baseDir, "resources", "prompts", "pam-run.md"),
      join(baseDir, "resources", "prompts", "pam-debug.md"),
      join(baseDir, "resources", "prompts", "pam-design-agent.md")
    ]
  }));

  // Keep the global policy hook at the extension entrypoint while delegating rule
  // evaluation and persistence to the runtime gate wrappers.
  pi.on("tool_call", async (event, ctx) => {
    await telemetry("tool_call", event, ctx);
    const effectivePolicy = safe(event).effectivePolicy;
    const decision = evaluateToolPolicy(event, effectivePolicy && typeof effectivePolicy === "object" ? effectivePolicy as any : undefined);
    await recordPolicyDecision(store(), decision, event, getSessionPath(ctx));
    if (decision.severity !== "info" || !decision.allowed) {
      notify(ctx, `${decision.allowed ? "PAM policy notice" : "PAM policy blocked"}: ${decision.reason}`, decision.allowed ? "warning" : "error");
      setStatus(ctx, "pam-policy", decision.allowed ? `PAM gate: ${decision.ruleId}` : `PAM blocked: ${decision.ruleId}`);
    }
    if (!decision.allowed) return { block: true, reason: decision.reason };
    return undefined;
  });
}
