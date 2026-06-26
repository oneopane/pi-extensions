import { createFlow } from "../flow";
import { callAgentService, showTypedRegistryAgentService, spawnAgentService, type ServiceContext } from "../services";
import { compactIssue, compactNextSteps, compactRunText, normalizeRunContract, PAM_COMPACT_CONTRACT_VERSION } from "./contracts";
import type { PamFacadeToolResult, PamRunParams } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function wantsTyped(params: PamRunParams): boolean {
  if (params.inputMode === "json") return true;
  if (params.inputMode === "text") return false;
  return isRecord(params.input);
}

function textTask(input: unknown): string {
  if (typeof input === "string") return input;
  if (input === undefined) return "";
  return JSON.stringify(input, null, 2);
}

function resultEnvelope(params: PamRunParams, result: unknown, definition: unknown): PamFacadeToolResult {
  const details = normalizeRunContract(params, result, definition);
  return { content: [{ type: "text", text: compactRunText(details) }], details };
}

function issueEnvelope(params: PamRunParams, code: string, message: string): PamFacadeToolResult {
  const details = {
    contractVersion: PAM_COMPACT_CONTRACT_VERSION,
    tool: "pam_run",
    action: "run",
    status: "issues",
    runId: null,
    invocationId: null,
    target: params.target,
    mode: params.execution === "background" ? "background" : "sync",
    artifactRefs: [],
    policyRef: params.policy ? { kind: "policy", id: params.policy, source: "params.policy" } : null,
    manifestRef: null,
    logRefs: [],
    issues: [compactIssue("error", code, message)],
    next: compactNextSteps([
      { tool: "pam_registry_compact", action: "route", description: "Route among loaded typed PAM targets." },
      { tool: "pam_registry_compact", action: "reload", description: "Reload trusted-local PAM definitions if the target was just added." }
    ])
  };
  return { content: [{ type: "text", text: compactRunText(details) }], details };
}

export async function pamRunFacadeService(ctx: ServiceContext, params: PamRunParams): Promise<PamFacadeToolResult> {
  const target = params.target;
  let typed: any | undefined;
  try { typed = await showTypedRegistryAgentService(ctx, target); } catch {}
  if (!typed) return issueEnvelope(params, "unknown-target", `Unknown PAM target: ${target}.`);

  if (params.execution === "background") {
    const result = await spawnAgentService(ctx, {
      agent: target,
      task: textTask(params.input),
      cwd: params.cwd,
      context: params.context,
      timeoutMs: params.timeoutMs,
      artifacts: params.artifacts,
      model: params.model,
      policy: params.policy,
      target: "new"
    } as any);
    return resultEnvelope(params, result, typed);
  }

  if (wantsTyped(params)) {
    const result = await createFlow({ store: ctx.store }).call(target, params.input ?? {}, {
      context: params.context,
      artifacts: params.artifacts,
      timeoutMs: params.timeoutMs,
      model: params.model,
      policy: params.policy,
      cwd: params.cwd
    }).run();
    return resultEnvelope(params, result, typed);
  }

  const result = await callAgentService(ctx, {
    agent: target,
    task: textTask(params.input),
    cwd: params.cwd,
    context: params.context,
    timeoutMs: params.timeoutMs,
    artifacts: params.artifacts,
    model: params.model,
    policy: params.policy,
    target: "new"
  } as any);
  return resultEnvelope(params, result, typed);
}
