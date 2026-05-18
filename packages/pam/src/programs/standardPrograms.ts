import { runRalphLikeLoop, runRlmWorkspace } from "../std";
import type { LoadedProgramDefinition } from "./types";

const ralphInputSchema = {
  type: "object",
  properties: {
    task: { type: "string", description: "Task title or prompt for the loop" },
    maxIterations: { type: "integer", default: 1, minimum: 0 },
    reflectEvery: { type: "integer", default: 0, minimum: 0 },
    initialState: { description: "Initial JSON state" },
    checklist: { type: "array", items: { type: "object" } }
  },
  required: ["task"],
  additionalProperties: true
};

const rlmInputSchema = {
  type: "object",
  properties: {
    task: { type: "string", description: "Root workspace task" },
    maxDepth: { type: "integer", default: 1, minimum: 0 },
    maxCalls: { type: "integer", default: 1, minimum: 0 },
    maxFanout: { type: "integer", default: 0, minimum: 0 },
    rootPayload: {},
    agentId: { type: "string" }
  },
  required: ["task"],
  additionalProperties: true
};

function record(value: unknown): Record<string, any> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}; }

export function standardProgramDefinitions(): LoadedProgramDefinition[] {
  return [
    {
      id: "std.ralph.loop",
      description: "Built-in durable Ralph-like iteration loop.",
      kind: "standard-behavior",
      trustOrigin: "builtin",
      status: "available",
      inputSchema: ralphInputSchema,
      outputSchema: { type: "object" },
      labels: ["std", "loop", "ralph"],
      async standardRunner(ctx) {
        const input = record(ctx.input);
        return runRalphLikeLoop({
          log: ctx.serviceContext.executionLog ?? new (await import("../kernel")).MeshStoreExecutionLog(ctx.serviceContext.store),
          programRunId: ctx.programRunId,
          programId: "std.ralph.loop",
          task: { title: String(input.task ?? "PAM Ralph loop"), checklist: Array.isArray(input.checklist) ? input.checklist as any : undefined },
          initialState: input.initialState ?? {},
          maxIterations: Number(input.maxIterations ?? 1),
          reflectEvery: Number(input.reflectEvery ?? 0),
          step({ state, iteration }) { return { state: { ...(record(state)), lastIteration: iteration }, summary: `Standard Ralph loop iteration ${iteration}`, completed: iteration + 1 >= Number(input.maxIterations ?? 1) }; },
          reflect({ iteration }) { return { summary: `Standard Ralph loop reflection at iteration ${iteration}` }; }
        });
      }
    },
    {
      id: "std.rlm.workspace",
      description: "Built-in durable recursive language-model workspace skeleton.",
      kind: "standard-behavior",
      trustOrigin: "builtin",
      status: "available",
      inputSchema: rlmInputSchema,
      outputSchema: { type: "object" },
      labels: ["std", "rlm", "workspace"],
      async standardRunner(ctx) {
        const input = record(ctx.input);
        return runRlmWorkspace({
          log: ctx.serviceContext.executionLog ?? new (await import("../kernel")).MeshStoreExecutionLog(ctx.serviceContext.store),
          programRunId: ctx.programRunId,
          task: String(input.task ?? "PAM RLM workspace"),
          rootPayload: input.rootPayload,
          agentId: typeof input.agentId === "string" ? input.agentId : undefined,
          maxDepth: Number(input.maxDepth ?? 1),
          maxCalls: Number(input.maxCalls ?? 1),
          maxFanout: Number(input.maxFanout ?? 0),
          step({ item }) { return { summary: `Processed ${item.itemId}: ${item.prompt}`, childItems: [] }; }
        });
      }
    }
  ];
}
