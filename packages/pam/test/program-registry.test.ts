import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { serviceContext } from "../src/services/context";
import { listProgramsService, showProgramService } from "../src/services/programs";
import { inspectPamObject, listPamObjects } from "../src/services/projections";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-program-registry-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  await mkdir(join(root, ".pi", "pam", "programs"), { recursive: true });
  return { root, store };
}

describe("PAM program registry", () => {
  test("discovers built-in, project Flow IR, and trusted TypeScript programs", async () => {
    const { root, store } = await tempStore();
    const programsDir = join(root, ".pi", "pam", "programs");
    await writeFile(join(programsDir, "simple.flow.json"), JSON.stringify({ programId: "project.simple.flow", version: 1, inputSchema: { type: "object" }, outputSchema: { type: "object" }, metadata: { description: "simple flow" }, root: { nodeId: "final", kind: "final", value: { ok: true } } }, null, 2));
    await writeFile(join(programsDir, "yaml.flow.yaml"), "programId: project.yaml.flow\nversion: 1\nroot:\n  nodeId: final\n  kind: final\n  value:\n    ok: true\n");
    await writeFile(join(programsDir, "trusted.ts"), `import { defineProgram, z } from ${JSON.stringify(join(process.cwd(), "src", "sdk", "index.ts"))};\nexport default defineProgram({ id: "project.trusted", description: "trusted test", input: z.object({ name: z.string() }), output: z.object({ hello: z.string() }), run(ctx) { return { hello: ctx.input.name }; } });\n`);

    const ctx = serviceContext(store);
    const programs = await listProgramsService(ctx);
    expect(programs.map(program => program.id)).toEqual(expect.arrayContaining(["std.ralph.loop", "std.rlm.workspace", "project.simple.flow", "project.yaml.flow", "project.trusted"]));
    expect(programs.find(program => program.id === "project.simple.flow")?.kind).toBe("flow-ir");
    expect(programs.find(program => program.id === "project.trusted")?.trustOrigin).toBe("project-local");

    const shown = await showProgramService(ctx, "project.simple.flow");
    expect(shown?.sourceHash).toBeString();
    expect(shown?.recentRuns).toEqual([]);

    const projection = await inspectPamObject(ctx, { type: "program", id: "project.simple.flow" });
    expect(projection.title).toContain("project.simple.flow");
    expect(projection.sections?.map(section => section.title)).toEqual(expect.arrayContaining(["Program", "Trust", "Recent runs"]));
    expect((await listPamObjects(ctx, "program")).map(item => item.ref.id)).toContain("project.trusted");
  });
});
