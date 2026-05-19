import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { serviceContext } from "../src/services/context";
import { jsonSkeletonFromSchema, openRunWizard } from "../src/ui/runWizard";
import { MeshStore, now } from "../src/store";
import { toJsonSchema } from "../src/sdk/schema";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-run-wizard-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedTypedAgent(store: MeshStore) {
  const at = now();
  const sourcePath = join(store.cwd, ".pi", "pam", "agents", "agent-wizard.ts");
  await mkdir(join(sourcePath, ".."), { recursive: true });
  await writeFile(sourcePath, `import { defineAgent, z } from ${JSON.stringify(sdkUrl)};
export default defineAgent({
  id: "agent-wizard",
  description: "wizard test agent",
  input: z.object({ task: z.string(), count: z.number().int().default(1), optional: z.boolean().optional() }),
  output: z.object({}),
  defaults: { policy: "policy-safe", model: "test/model" },
  task: ctx => ctx.input.task
});
`);
  const inputSchema = toJsonSchema(z.object({ task: z.string(), count: z.number().int().default(1), optional: z.boolean().optional() }));
  await store.update("seed.runWizard", state => {
    state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} };
    state.typedRegistry.agents["agent-wizard"] = {
      id: "agent-wizard",
      kind: "agent",
      description: "wizard test agent",
      currentRevisionId: "rev-wizard",
      status: "active",
      trustOrigin: "human-authored",
      sourcePath,
      sourceHash: "agent-hash",
      inputSchema,
      outputSchema: toJsonSchema(z.object({})),
      defaults: { policy: "policy-safe", model: "test/model" }
    };
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions["rev-wizard"] = { agentId: "agent-wizard", revisionId: "rev-wizard", status: "active", persistence: "saved", trustOrigin: "human-authored", sourcePath, sourceHash: "agent-hash", labels: [], createdAt: at, definitionKind: "agent", description: "wizard test agent", inputSchema, outputSchema: toJsonSchema(z.object({})), defaults: { policy: "policy-safe", model: "test/model" } };
    state.agents["agent-wizard"] = { agentId: "agent-wizard", role: "wizard test agent", status: "enabled", session: { sessionId: "agent-wizard", bindingStatus: "missing", interactable: false }, cwd: store.cwd, model: "test/model", maxDepth: 3, remainingDepth: 3, createdAt: at, updatedAt: at };
  });
}

describe("PAM run wizard", () => {
  test("generates skeletons from Zod schemas", () => {
    expect(jsonSkeletonFromSchema(z.object({ name: z.string(), enabled: z.boolean(), count: z.number().int().default(3).optional() }))).toEqual({ name: "", enabled: false });
    expect(jsonSkeletonFromSchema(z.array(z.string()))).toEqual([]);
  });

  test("opens editor with schema-derived skeleton and cancels without dispatch", async () => {
    const store = await tempStore();
    await seedTypedAgent(store);
    let editorInitial = "";
    const ctx = {
      hasUI: true,
      ui: {
        select: async (_title: string, labels: string[]) => labels[0],
        editor: async (_title: string, initial: string) => { editorInitial = initial; return undefined; },
        notify() {}
      }
    };
    const result = await openRunWizard({} as any, ctx, serviceContext(store), {});

    expect(result).toBeUndefined();
    expect(JSON.parse(editorInitial)).toEqual({ task: "", count: 1 });
    const state = await store.load();
    expect(Object.keys(state.runs)).toHaveLength(0);
  });

  test("rejects invalid input before dispatch", async () => {
    const store = await tempStore();
    await seedTypedAgent(store);
    const ctx = { hasUI: false, ui: { notify() {} } };

    await expect(openRunWizard({} as any, ctx, serviceContext(store), { agent: "agent-wizard", input: { task: 123, count: 1 } })).rejects.toThrow("Invalid schema input");
    expect(Object.keys((await store.load()).runs)).toHaveLength(0);
  });

  test("executes a valid guided run and opens the resulting projection", async () => {
    const previousFake = process.env.PAM_FAKE_SDK_DISPATCH;
    const previousStructured = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
    process.env.PAM_FAKE_SDK_DISPATCH = "1";
    process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = "{}";
    try {
      const store = await tempStore();
      await seedTypedAgent(store);
      const sent: any[] = [];
      const pi = { sendMessage: (message: any) => sent.push(message) };
      const notifications: string[] = [];
      const ctx = { hasUI: true, ui: { confirm: async () => true, notify: (message: string) => notifications.push(message) } };

      const projection = await openRunWizard(pi as any, ctx, serviceContext(store), { agent: "agent-wizard", input: { task: "write", count: 2 } });
      const state = await store.load();

      expect(projection?.ref.type).toBe("run");
      expect(projection?.status).toBe("succeeded");
      expect(Object.keys(state.runs)).toHaveLength(1);
      expect(Object.values(state.invocations ?? {})).toHaveLength(1);
      expect(sent.some(message => message.customType === "pam-object-projection")).toBe(true);
      expect(notifications.some(message => message.includes("Running PAM typed agent"))).toBe(true);
    } finally {
      if (previousFake === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH;
      else process.env.PAM_FAKE_SDK_DISPATCH = previousFake;
      if (previousStructured === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
      else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = previousStructured;
    }
  });
});
