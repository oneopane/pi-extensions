import type { ExecutionPolicy } from "../types";
import { dispatchTask } from "../piAdapter";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { ServiceContext } from "./context";
export async function enqueueTaskService(ctx: ServiceContext, request: { agentId: string; prompt: string; runId?: string; parentTaskId?: string; attachmentIds?: string[] }) { return new RuntimeRepo(ctx.store).createTaskAndRun(request); }
export async function dispatchService(ctx: ServiceContext, request: { taskId?: string; dryRun?: boolean; timeoutMs?: number; retryCount?: number; executionPolicy?: ExecutionPolicy }) { const { task, agent } = await new RuntimeRepo(ctx.store).getTaskAndAgent(request.taskId); return dispatchTask(ctx.store, task, agent, request); }
export async function drainService(ctx: ServiceContext, request: { once?: boolean; dryRun?: boolean; timeoutMs?: number; retryCount?: number; executionPolicy?: ExecutionPolicy }) { const results = []; const repo = new RuntimeRepo(ctx.store); while (true) { const taskId = await repo.nextQueuedTaskId(); if (!taskId) break; results.push(await dispatchService(ctx, { ...request, taskId })); if (request.once) break; } return { ok: true, results }; }
export async function queueListService(ctx: ServiceContext) { return new RuntimeRepo(ctx.store).listQueuedTasks(); }
