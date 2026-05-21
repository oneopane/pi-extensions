import { z } from "zod";
import { runRalphLikePamLoop, runRlmWorkspace } from "../std";
import { toJsonSchema } from "../sdk/schema";
import type { LoadedProgramDefinition } from "./types";

const ralphInputSchema = z.object({
  task: z.string().describe("Task title or prompt for the loop"),
  maxIterations: z.number().int().min(0).optional().default(1),
  reflectEvery: z.number().int().min(0).optional().default(0),
  initialState: z.unknown().describe("Initial JSON state").optional(),
  checklist: z.array(z.object({}).passthrough()).optional()
}).passthrough();

const rlmInputSchema = z.object({
  task: z.string().describe("Root workspace task"),
  maxDepth: z.number().int().min(0).optional().default(1),
  maxCalls: z.number().int().min(0).optional().default(1),
  maxFanout: z.number().int().min(0).optional().default(0),
  rootPayload: z.unknown().optional(),
  agentId: z.string().optional()
}).passthrough();

function record(value: unknown): Record<string, any> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}; }

export function standardProgramDefinitions(): LoadedProgramDefinition[] {
  return [
    {
      id: "std.ralph.loop",
      description: "Built-in durable Ralph-like iteration loop.",
      kind: "standard-behavior",
      trustOrigin: "builtin",
      status: "available",
      inputSchema: toJsonSchema(ralphInputSchema),
      outputSchema: toJsonSchema(z.object({}).passthrough()),
      inputFormSchema: ralphInputSchema,
      labels: ["std", "loop", "ralph"],
      async standardRunner(ctx) {
        const input = record(ctx.input);
        return runRalphLikePamLoop({
          flow: ctx.flow,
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
      inputSchema: toJsonSchema(rlmInputSchema),
      outputSchema: toJsonSchema(z.object({}).passthrough()),
      inputFormSchema: rlmInputSchema,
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
