import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tempDurableStore } from "./helpers";
import { buildDurableExecutionIndex, MeshStoreExecutionLog } from "../src/kernel";
import { serviceContext } from "../src/services/context";
import { runProgramService } from "../src/services/programs";
import { inspectPamObject } from "../src/services/projections";

async function tempStore() {
  const { root, store } = await tempDurableStore("pam-program-run-test-");
  await mkdir(join(root, ".pi", "pam", "programs"), { recursive: true });
  return { root, store };
}

describe("PAM program run routing", () => {
  test("runs Flow IR programs by id and path into durable ProgramRun projections", async () => {
    const { root, store } = await tempStore();
    const path = join(root, ".pi", "pam", "programs", "simple.flow.json");
    await writeFile(path, JSON.stringify({ programId: "project.route.flow", version: 1, inputSchema: { type: "object" }, outputSchema: { type: "object" }, root: { nodeId: "final", kind: "final", value: { ok: true } } }, null, 2));
    const ctx = serviceContext(store);

    const byId = await runProgramService(ctx, { program: "project.route.flow", input: {} });
    expect(byId.status).toBe("succeeded");
    expect(byId.programId).toBe("project.route.flow");
    expect((await inspectPamObject(ctx, { type: "programRun", id: byId.programRunId })).status).toBe("succeeded");

    const byPath = await runProgramService(ctx, { path, input: {} });
    expect(byPath.status).toBe("succeeded");
    expect(byPath.programRunId).not.toBe(byId.programRunId);
  });

  test("blocks trusted TypeScript unless explicitly confirmed, then runs", async () => {
    const { root, store } = await tempStore();
    const path = join(root, ".pi", "pam", "programs", "trusted.ts");
    await writeFile(path, `import { defineProgram, z } from ${JSON.stringify(join(process.cwd(), "src", "sdk", "index.ts"))};\nexport default defineProgram({ id: "project.confirmed", input: z.object({ name: z.string() }), output: z.object({ hello: z.string() }), run(ctx) { return { hello: ctx.input.name }; } });\n`);
    const ctx = serviceContext(store);

    const blocked = await runProgramService(ctx, { program: "project.confirmed", input: { name: "Pi" } });
    expect(blocked.status).toBe("blocked");
    expect(blocked.error).toContain("requires explicit");

    const result = await runProgramService(ctx, { program: "project.confirmed", input: { name: "Pi" }, trustedTypescriptConfirmed: true });
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ hello: "Pi" });
    expect((await inspectPamObject(ctx, { type: "programRun", id: result.programRunId })).sections?.some(section => section.title === "Overview")).toBe(true);
  });

  test("trusted TypeScript programs receive ctx.flow for durable pamLoop nodes under the same ProgramRun", async () => {
    const { root, store } = await tempStore();
    const path = join(root, ".pi", "pam", "programs", "ctx-flow-loop.ts");
    await writeFile(path, `import { defineProgram, pamLoop, z } from ${JSON.stringify(join(process.cwd(), "src", "sdk", "index.ts"))};
export default defineProgram({
  id: "project.ctx-flow-loop",
  input: z.object({ items: z.array(z.number()) }),
  output: z.object({ processed: z.array(z.number()), loopRunId: z.string(), iterations: z.number() }),
  async run(ctx) {
    const loop = await pamLoop({
      flow: ctx.flow,
      input: ctx.input,
      maxIterations: 5,
      snapshot: "full",
      initialState: ({ input }) => ({ queue: [...input.items], processed: [] as number[] }),
      next: ({ state }) => state.queue.length ? { kind: "item", item: state.queue[0] } : { kind: "done" },
      map: ({ item }) => ({ value: item }),
      run: ({ programInput }) => ({ status: "succeeded", output: { value: programInput.value * 2 } }),
      reduce: ({ state, result }) => ({ state: { queue: state.queue.slice(1), processed: [...state.processed, result.output!.value] }, done: state.queue.length === 1 })
    });
    return { processed: loop.state.processed, loopRunId: loop.programRunId, iterations: loop.iterations };
  }
});
`);
    const ctx = serviceContext(store);

    const result = await runProgramService(ctx, { program: "project.ctx-flow-loop", input: { items: [1, 2] }, trustedTypescriptConfirmed: true });
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ processed: [2, 4], loopRunId: result.programRunId, iterations: 2 });

    const events = await new MeshStoreExecutionLog(store).read({ programRunId: result.programRunId });
    expect(events.filter(event => event.eventType === "pam.program_run.started")).toHaveLength(1);
    expect(events.filter(event => ["pam.program_run.completed", "pam.program_run.failed", "pam.program_run.cancelled"].includes(event.eventType))).toHaveLength(1);
    const index = buildDurableExecutionIndex(events);
    const run = index.programRunsById.get(result.programRunId)!;
    const nodes = index.nodeRunsByProgramRun.get(result.programRunId) ?? [];
    expect(run.status).toBe("succeeded");
    expect(run.programId).toBe("project.ctx-flow-loop");
    expect(nodes.filter(node => node.nodeType === "loop.iteration")).toHaveLength(2);
    expect(nodes.every(node => node.programRunId === result.programRunId)).toBe(true);
  });
});
