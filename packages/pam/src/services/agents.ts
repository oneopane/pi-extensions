import type { ExecutionPolicy } from "../types";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { ServiceContext } from "./context";
export async function initService(ctx: ServiceContext) { await ctx.store.init(); return { ok: true, store: ctx.store.dir }; }
export async function createAgentService(ctx: ServiceContext, request: { agentId?: string; role?: string; cwd?: string; sessionDir?: string; sessionPath?: string; model?: string; profile?: string; systemPrompt?: string; maxDepth?: number; executionPolicy?: ExecutionPolicy }) { return new RuntimeRepo(ctx.store).ensureAgentRecord({ ...request, role: request.role ?? "worker" }); }
export async function setAgentStatusService(ctx: ServiceContext, agentId: string, status: "enabled" | "disabled") { return new RuntimeRepo(ctx.store).setAgentStatus(agentId, status); }
export async function listAgentsService(ctx: ServiceContext) { return new RuntimeRepo(ctx.store).listAgents(); }
export async function showAgentService(ctx: ServiceContext, agentId: string) { const agent = await new RuntimeRepo(ctx.store).getAgent(agentId); if (!agent) throw new Error(`Unknown agent: ${agentId}`); return agent; }
