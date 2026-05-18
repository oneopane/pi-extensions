import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { jsonSkeletonFromSchema, openRunWizard } from "../src/ui/runWizard";
import { MeshStore, now } from "../src/store";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-run-wizard-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedTypedAgent(store: MeshStore) {
  const at = now();
  await store.update("seed.runWizard", state => {
    state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} };
    state.typedRegistry.agents["agent-wizard"] = {
      id: "agent-wizard",
      kind: "agent",
      description: "wizard test agent",
      currentRevisionId: "rev-wizard",
      status: "active",
      trustOrigin: "human-authored",
      sourceHash: "agent-hash",
      inputSchema: {
        type: "object",
        required: ["task", "count"],
        properties: {
          task: { type: "string" },
          count: { type: "integer", default: 1 },
          optional: { type: "boolean" }
        }
      },
      outputSchema: { type: "object" },
      defaults: { policy: "policy-safe", model: "test/model" }
    };
    state.typedAgentRevisions ??= {};
    state.typedAgentRevisions["rev-wizard"] = { agentId: "agent-wizard", revisionId: "rev-wizard", status: "active", persistence: "saved", trustOrigin: "human-authored", sourceHash: "agent-hash", labels: [], createdAt: at, definitionKind: "agent", description: "wizard test agent", inputSchema: state.typedRegistry!.agents["agent-wizard"].inputSchema, outputSchema: { type: "object" }, defaults: { policy: "policy-safe", model: "test/model" } };
    state.agents["agent-wizard"] = { agentId: "agent-wizard", role: "wizard test agent", status: "enabled", session: { sessionId: "agent-wizard", bindingStatus: "missing", interactable: false }, cwd: store.cwd, model: "test/model", maxDepth: 3, remainingDepth: 3, createdAt: at, updatedAt: at };
  });
}

describe("PAM run wizard", () => {
  test("generates JSON skeletons from object schemas", () => {
    expect(jsonSkeletonFromSchema({ type: "object", required: ["name", "enabled"], properties: { name: { type: "string" }, enabled: { type: "boolean" }, count: { type: "integer", default: 3 } } })).toEqual({ name: "", enabled: false });
    expect(jsonSkeletonFromSchema({ anyOf: [{ type: "array", items: { type: "string" } }] })).toEqual([]);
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

    await expect(openRunWizard({} as any, ctx, serviceContext(store), { agent: "agent-wizard", input: { task: "missing count" } })).rejects.toThrow("input schema invalid");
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
