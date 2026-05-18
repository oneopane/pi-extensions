import type { ExecutionPolicy } from "../types";
import { discoverAgentDefinitions } from "../agentDefinitions";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { ServiceContext } from "./context";
export async function initService(ctx: ServiceContext) { await ctx.store.init(); return { ok: true, store: ctx.store.dir }; }
export async function createAgentService(ctx: ServiceContext, request: { agentId?: string; role?: string; cwd?: string; sessionDir?: string; sessionPath?: string; model?: string; profile?: string; systemPrompt?: string; maxDepth?: number; executionPolicy?: ExecutionPolicy }) { return new RuntimeRepo(ctx.store).ensureAgentRecord({ ...request, role: request.role ?? "worker" }); }
export async function importAgentsService(ctx: ServiceContext, request: { cwd?: string; name?: string; agentId?: string; model?: string; profile?: string; maxDepth?: number; executionPolicy?: ExecutionPolicy }) {
  const definitions = await discoverAgentDefinitions(request.cwd ?? ctx.store.cwd);
  const selected = request.name ? definitions.filter(d => d.name === request.name) : definitions;
  const agents = [];
  const repo = new RuntimeRepo(ctx.store);
  for (const definition of selected) agents.push(await repo.ensureAgentRecord({ agentId: request.agentId ?? definition.name, role: definition.role, cwd: request.cwd ?? ctx.store.cwd, model: request.model, profile: request.profile, systemPrompt: definition.systemPrompt, maxDepth: request.maxDepth, executionPolicy: request.executionPolicy, importMetadata: { sourcePath: definition.sourcePath, checksum: definition.checksum, importedAt: definition.importedAt, syncPolicy: definition.syncPolicy, frontmatter: definition.frontmatter, sourceScope: definition.sourceScope } }));
  return { ok: true, imported: agents.length, agents };
}
export async function setAgentStatusService(ctx: ServiceContext, agentId: string, status: "enabled" | "disabled") { return new RuntimeRepo(ctx.store).setAgentStatus(agentId, status); }
export async function listAgentsService(ctx: ServiceContext) { return new RuntimeRepo(ctx.store).listAgents(); }
export async function showAgentService(ctx: ServiceContext, agentId: string) { const agent = await new RuntimeRepo(ctx.store).getAgent(agentId); if (!agent) throw new Error(`Unknown agent: ${agentId}`); return agent; }
