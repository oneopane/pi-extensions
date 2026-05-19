import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pathToFileURL } from "node:url";
import { createFlow } from "../flow";
import { zodIssuesToSchemaIssues } from "../sdk/schema";
import { validateDefaultExport } from "../sdk/define";
import type { PamObjectProjection } from "../core/objects";
import { collectSchemaInput, jsonSkeletonFromSchema } from "./schemaForm";
import type { ServiceContext } from "../services/context";
import { inspectPamObject } from "../services/projections";
import { listTypedRegistryAgentsService, showTypedRegistryAgentService } from "../services/registry";
import { openPamObjectInspector, sendProjectionMessage } from "./inspectView";

export interface RunWizardArgs {
  agent?: string;
  input?: unknown;
  policy?: string;
  model?: string;
  timeoutMs?: number;
  mode?: "normal" | "dry-run" | "shadow";
  context?: string;
  artifacts?: string[];
}

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

export { jsonSkeletonFromSchema } from "./schemaForm";

async function chooseAgent(ctx: unknown, serviceCtx: ServiceContext, explicit?: string): Promise<string | undefined> {
  if (explicit) return explicit;
  const agents = await listTypedRegistryAgentsService(serviceCtx);
  if (!agents.length) throw new Error("No typed PAM agents found. Run /pam registry reload or pam_reload_registry first.");
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.select !== "function") return agents[0]?.id;
  const labels = agents.map(agent => `${agent.id} · ${agent.description ?? agent.kind}`);
  const selected = await contextObject(ctx).ui.select("Select PAM typed agent", labels);
  const index = labels.indexOf(selected);
  return index >= 0 ? agents[index]?.id : undefined;
}

async function maybeInput(ctx: unknown, title: string, placeholder: string, current?: string): Promise<string | undefined> {
  if (current) return current;
  if (!hasUi(ctx) || typeof contextObject(ctx).ui?.input !== "function") return undefined;
  const value = await contextObject(ctx).ui.input(title, placeholder);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function loadAgentInputFormSchema(agent: Awaited<ReturnType<typeof showTypedRegistryAgentService>>): Promise<unknown> {
  if (!agent.sourcePath) throw new Error(`Typed agent ${agent.id} has no sourcePath; cannot load Zod input schema for forms`);
  const mod = await import(`${pathToFileURL(agent.sourcePath).href}?pamFormSchema=${encodeURIComponent(agent.sourceHash)}`);
  const definition = validateDefaultExport(mod.default);
  if (definition.__pamDefinition !== "agent" && definition.__pamDefinition !== "compositeAgent") throw new Error(`Typed definition ${agent.id} is not an agent`);
  return definition.input;
}

export async function openRunWizard(pi: ExtensionAPI, ctx: unknown, serviceCtx: ServiceContext, args: RunWizardArgs): Promise<PamObjectProjection | undefined> {
  const agentId = await chooseAgent(ctx, serviceCtx, args.agent);
  if (!agentId) { notify(ctx, "PAM run cancelled: no agent selected", "warning"); return undefined; }
  const agent = await showTypedRegistryAgentService(serviceCtx, agentId);
  const inputSchema = await loadAgentInputFormSchema(agent);
  const input = await collectSchemaInput(ctx, { title: `Input for ${agentId}`, schema: inputSchema, initial: args.input });
  if (input === undefined) { notify(ctx, "PAM run cancelled: no input submitted", "warning"); return undefined; }
  const validation = (inputSchema as any).safeParse(input);
  if (!validation.success) {
    const issues = zodIssuesToSchemaIssues(validation.error.issues);
    throw new Error(`PAM run input schema invalid: ${issues.map(issue => `${issue.path}: ${issue.message}`).join("; ")}`);
  }

  const policy = await maybeInput(ctx, "Policy override", "blank = agent default", args.policy);
  const model = await maybeInput(ctx, "Model override", "blank = agent/default model", args.model);
  const timeoutText = args.timeoutMs ? String(args.timeoutMs) : await maybeInput(ctx, "Timeout (ms)", "blank = default");
  const timeoutMs = timeoutText ? Number(timeoutText) : undefined;
  if (timeoutText && (!Number.isFinite(timeoutMs) || timeoutMs! <= 0)) throw new Error(`Invalid timeoutMs: ${timeoutText}`);

  if (hasUi(ctx) && typeof contextObject(ctx).ui?.confirm === "function") {
    const confirmed = await contextObject(ctx).ui.confirm("Run PAM typed agent", `Run ${agentId} with structured input?`);
    if (!confirmed) { notify(ctx, "PAM run cancelled", "warning"); return undefined; }
  }

  notify(ctx, `Running PAM typed agent ${agentId}...`, "info");
  let builder = createFlow({ store: serviceCtx.store, executionLog: serviceCtx.executionLog }).call(agentId, input, { context: args.context, artifacts: args.artifacts, timeoutMs, model, mode: args.mode, policy });
  if (timeoutMs) builder = builder.timeout(timeoutMs);
  if (policy) builder = builder.withPolicy(policy);
  const result = await builder.run();
  notify(ctx, `PAM run ${result.status}: run=${result.runId} invocation=${result.invocationId}`, result.status === "succeeded" ? "success" : result.status === "failed" || result.status === "blocked" ? "error" : "info");
  const projection = result.runId ? await openPamObjectInspector(pi, ctx, serviceCtx, { type: "run", id: result.runId }, { interactive: false }) : await inspectPamObject(serviceCtx, { type: "agent", id: agentId });
  sendProjectionMessage(pi, projection, `PAM run ${result.status}: ${agentId} → ${result.runId || "no run"}`);
  return projection;
}
