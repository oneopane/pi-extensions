import { createFlow } from "../flow";
import { callAgentService, showTypedRegistryAgentService, spawnAgentService, type ServiceContext } from "../services";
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

function compactRunText(result: any): string {
  const status = result.status ?? "completed";
  const output = result.output ?? result.structuredOutput?.output ?? result.finalResponse ?? result.result?.finalResponse;
  const refs = [result.runId && `run=${result.runId}`, result.invocationId && `invocation=${result.invocationId}`, result.taskId && `task=${result.taskId}`, result.backgroundId && `background=${result.backgroundId}`].filter(Boolean).join(" · ");
  const body = typeof output === "string" ? output : output !== undefined ? JSON.stringify(output, null, 2) : result.summary ?? `PAM run ${status}`;
  return refs ? `${body}\nstatus=${status} · ${refs}` : `${body}\nstatus=${status}`;
}

export async function pamRunFacadeService(ctx: ServiceContext, params: PamRunParams): Promise<PamFacadeToolResult> {
  const target = params.target;
  let typed: any | undefined;
  try { typed = await showTypedRegistryAgentService(ctx, target); } catch {}
  if (!typed) throw new Error(`Unknown PAM target: ${target}. Run pam_registry action=reload or use pam_registry action=route to inspect available agents.`);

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
    return { content: [{ type: "text", text: compactRunText(result) }], details: { ...result, definition: typed } };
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
    return { content: [{ type: "text", text: compactRunText(result) }], details: { ...result, definition: typed } };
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
  return { content: [{ type: "text", text: compactRunText(result) }], details: { ...result, definition: typed } };
}
