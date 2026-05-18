import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { serviceContext } from "../src/services/context";
import { runProgramService } from "../src/services/programs";
import { inspectPamObject } from "../src/services/projections";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-program-run-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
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
});
