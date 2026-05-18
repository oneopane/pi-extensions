import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createFlow } from "../src/sdk";
import { reloadRegistry } from "../src/registry";
import { MeshStore } from "../src/store";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-composite-test-")); return { root, store: new MeshStore(join(root, "store"), root) }; }
async function writeModule(path: string, source: string) { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source); }

const childAgentSource = `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: "child-agent",
  description: "Composite child agent",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("Child system"),
  task: ctx => \`Child task: \${ctx.input.task}\`
});
`;

const compositeSource = `import { defineCompositeAgent, z } from ${JSON.stringify(sdkUrl)};
export default defineCompositeAgent({
  id: "composite-agent",
  description: "Runs a child through flow algebra",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string(), childInvocationIds: z.array(z.string()), graphRef: z.string() }),
  defaults: { policy: "no-tools" },
  async run(ctx) {
    const chain = await ctx.flow.chain()
      .step("child", () => ctx.flow.call("child-agent", { task: ctx.input.task }))
      .run();
    return { summary: chain.steps.child.output.summary, childInvocationIds: [chain.steps.child.invocationId], graphRef: chain.flowGraphRef };
  }
});
`;

const cancelCompositeSource = `import { defineCompositeAgent, z } from ${JSON.stringify(sdkUrl)};
export default defineCompositeAgent({
  id: "cancel-composite",
  description: "Waits before calling a child",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "no-tools" },
  async run(ctx) {
    await new Promise(resolve => setTimeout(resolve, 50));
    const child = await ctx.flow.call("child-agent", { task: ctx.input.task });
    return { summary: child.output.summary };
  }
});
`;

const invalidCompositeSource = `import { defineCompositeAgent, z } from ${JSON.stringify(sdkUrl)};
export default defineCompositeAgent({
  id: "invalid-composite",
  description: "Returns invalid output",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  defaults: { policy: "no-tools" },
  async run() { return { notSummary: true }; }
});
`;

const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_MODE"] as const;
const oldEnv: Record<string, string | undefined> = {};
beforeEach(() => { for (const key of envKeys) oldEnv[key] = process.env[key]; process.env.PAM_FAKE_SDK_DISPATCH = "1"; process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "child summary" }); delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_MODE; });
afterEach(() => { for (const key of envKeys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; } });

async function setup(extra: { invalid?: boolean; cancellable?: boolean } = {}) {
  const { root, store } = await tempStore();
  await writeModule(join(root, ".pi", "pam", "agents", "child-agent.ts"), childAgentSource);
  await writeModule(join(root, ".pi", "pam", "agents", "composite-agent.ts"), compositeSource);
  if (extra.invalid) await writeModule(join(root, ".pi", "pam", "agents", "invalid-composite.ts"), invalidCompositeSource);
  if (extra.cancellable) await writeModule(join(root, ".pi", "pam", "agents", "cancel-composite.ts"), cancelCompositeSource);
  const snapshot = await reloadRegistry(store, { cwd: root });
  expect(snapshot.errors).toEqual([]);
  return { root, store, flow: createFlow({ store }) };
}

describe("composite agents", () => {
  test("execute as first-class invocations with manifests, children, and flow graphs", async () => {
    const { store, flow } = await setup();
    const result = await flow.call<{ summary: string; childInvocationIds: string[]; graphRef: string }>("composite-agent", { task: "compose" });
    expect(result.status).toBe("succeeded");
    expect(result.output?.summary).toBe("child summary");
    expect(result.output?.childInvocationIds.length).toBe(1);
    expect(result.manifestRef?.path).toBeTruthy();

    const state = await store.load();
    const compositeInvocation = state.invocations?.[result.invocationId]!;
    expect(compositeInvocation.status).toBe("succeeded");
    expect(compositeInvocation.structuredOutput?.status).toBe("succeeded");
    expect((compositeInvocation.result as any).childInvocationIds).toEqual(result.output?.childInvocationIds);
    expect((compositeInvocation.result as any).flowGraphRefs.length).toBeGreaterThan(0);
    const childInvocation = state.invocations?.[result.output!.childInvocationIds[0]]!;
    expect(childInvocation.parentInvocationId).toBe(result.invocationId);
    expect(new Date(compositeInvocation.createdAt).getTime()).toBeLessThanOrEqual(new Date(childInvocation.createdAt).getTime());
    expect(state.tasks[result.taskId!]?.status).toBe("succeeded");

    const manifest = JSON.parse(await readFile(result.manifestRef!.path, "utf8"));
    expect(manifest.revisionId).toBe(state.typedRegistry?.agents?.["composite-agent"]?.currentRevisionId);
    expect(manifest.availableTools).toEqual([]);
    expect(await readFile(manifest.renderedTaskPrompt.path, "utf8")).toContain("compose");
  });

  test("invalid composite output is schema validated and persisted", async () => {
    const { store, flow } = await setup({ invalid: true });
    const result = await flow.call("invalid-composite", { task: "bad" });
    expect(result.status).toBe("output_invalid");
    expect(result.error?.kind).toBe("tool_payload_schema_invalid");
    const invocation = (await store.load()).invocations?.[result.invocationId]!;
    expect(invocation.status).toBe("failed");
    expect(invocation.structuredOutput?.status).toBe("output_invalid");
    expect(invocation.structuredOutput?.validationErrors?.join("\n")).toContain("summary");
  });

  test("cancellation prevents future composite child invocations", async () => {
    const { store, flow } = await setup({ cancellable: true });
    const exec = flow.call("cancel-composite", { task: "stop before child" }).start();
    await exec.cancel();
    const result = await exec.result;
    expect(result.status).toBe("cancelled");
    const state = await store.load();
    const invocation = state.invocations?.[result.invocationId]!;
    expect(invocation.status).toBe("cancelled");
    expect((invocation.result as any).childInvocationIds).toEqual([]);
    expect(Object.values(state.invocations ?? {}).filter(child => child.parentInvocationId === result.invocationId)).toEqual([]);
  });
});
