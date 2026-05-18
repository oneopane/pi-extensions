import { readFile } from "node:fs/promises";
import { buildLiveRunProjection } from "../reports";
import { RuntimeRepo } from "../core/storage/runtimeRepo";
import type { MeshEvent, MeshState } from "../types";
import type { ServiceContext } from "./context";

function countBy<T extends string>(values: T[]): Record<T, number> { return values.reduce((acc, value) => (acc[value] = (acc[value] ?? 0) + 1, acc), {} as Record<T, number>); }
async function loadRecentEvents(ctx: ServiceContext, n = 50): Promise<MeshEvent[]> { const text = await readFile(ctx.store.eventsPath, "utf8").catch(() => ""); return text.trim().split("\n").filter(Boolean).slice(-n).map(line => JSON.parse(line)); }
function latestUpdated<T extends { updatedAt: string }>(items: T[]): T | undefined { return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]; }
function backendFromState(state: MeshState, events: MeshEvent[]): "sdk" | "unknown" {
  for (const run of Object.values(state.runs)) if (run.executionPolicy?.dispatchBackend === "sdk") return "sdk";
  for (const event of events) for (const output of event.outputs ?? []) if ((output as any)?.backend === "sdk" || (output as any)?.dispatchBackend === "sdk") return "sdk";
  return "unknown";
}
export async function statusService(ctx: ServiceContext) { return { ok: true, store: ctx.store.dir, ...await new RuntimeRepo(ctx.store).statusOverview() }; }
export async function statusSnapshotService(ctx: ServiceContext) {
  const [state, indexedCounts] = await Promise.all([new RuntimeRepo(ctx.store).readRuntimeState(), ctx.store.getStatusSnapshot()]);
  const events = await loadRecentEvents(ctx, 80);
  const tasks = Object.values(state.tasks);
  const runs = Object.values(state.runs);
  const gateEvents = events.filter(e => e.eventType === "policy.decision");
  const latestGate = gateEvents.at(-1);
  const recentFailures = [
    ...tasks.filter(t => t.status === "failed" || t.status === "blocked").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5).map(t => ({ kind: "task", id: t.taskId, runId: t.runId, agentId: t.agentId, status: t.status, updatedAt: t.updatedAt, reason: t.error })),
    ...events.filter(e => e.eventType.includes("failed") || e.eventType.includes("timeout") || e.eventType.includes("blocked")).slice(-5).map(e => ({ kind: "event", id: e.eventId, eventType: e.eventType, runId: e.causality?.runId ?? e.runId, taskId: e.causality?.taskId, updatedAt: e.generatedAt }))
  ].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 5);
  const activeRun = latestUpdated(runs.filter(r => r.status === "running" || r.status === "open"));
  return {
    ok: true,
    store: ctx.store.dir,
    counts: { agents: Object.keys(state.agents).length, runs: Object.values(indexedCounts.runs).reduce((a, b) => a + b, 0), queued: state.inbox.length, running: state.outbox.length, tasksByStatus: indexedCounts.tasks, runsByStatus: indexedCounts.runs },
    activeRun: activeRun ? { runId: activeRun.runId, status: activeRun.status, rootTaskIds: activeRun.rootTaskIds, updatedAt: activeRun.updatedAt, backend: activeRun.executionPolicy?.dispatchBackend } : undefined,
    queue: { inbox: state.inbox.length, outbox: state.outbox.length, nextTaskId: state.inbox[0], runningTaskIds: state.outbox.slice(0, 5) },
    recentFailures,
    gateState: latestGate ? { status: ((latestGate.outputs?.[0] as any)?.allowed === false ? "blocked" : "allowed"), ruleId: (latestGate.outputs?.[0] as any)?.ruleId, reason: (latestGate.outputs?.[0] as any)?.reason, at: latestGate.generatedAt } : { status: "none" },
    backend: backendFromState(state, events),
    annotations: []
  };
}
export async function listRunsService(ctx: ServiceContext) { return new RuntimeRepo(ctx.store).listRuns(); }
export async function showRunService(ctx: ServiceContext, runId: string, live = false) { return live ? buildLiveRunProjection(ctx.store, runId) : new RuntimeRepo(ctx.store).getRun(runId); }
export async function tailEventsService(ctx: ServiceContext, n = 20) { return loadRecentEvents(ctx, n); }
