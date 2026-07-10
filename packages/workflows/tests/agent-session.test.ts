import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { getModel } from "@earendil-works/pi-ai";
import {
  AuthStorage,
  DefaultResourceLoader,
  defineTool,
  type ExtensionFactory,
  ModelRegistry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { WorkflowAgent } from "../src/agent.js";

async function fixtureRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-agent-session-"));
}

function names(session: { agent: { state: { tools: Array<{ name: string }> } } }): string[] {
  return session.agent.state.tools.map((tool) => tool.name).sort();
}

function extensionTool(name: string) {
  return defineTool({
    name,
    label: name,
    description: name,
    parameters: Type.Object({}),
    execute: async () => ({ content: [{ type: "text", text: name }], details: {} }),
  });
}

async function extensionLoader(root: string, extensionFactories: ExtensionFactory[]) {
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: root,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noContextFiles: true,
    extensionFactories,
  });
  await loader.reload();
  return { loader, settingsManager };
}

test("WorkflowAgent forwards resolved model and thinking level to the actual session", async () => {
  const root = await fixtureRoot();
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const modelRegistry = ModelRegistry.inMemory(authStorage);
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({
    cwd: root,
    session: { authStorage, modelRegistry, resourceLoader: loader, settingsManager },
  });

  const { session } = await agent.createSession({
    mode: "read",
    model: "openai/gpt-5.5",
    thinkingLevel: "high",
  });
  try {
    const expected = getModel("openai", "gpt-5.5");
    assert.ok(expected);
    assert.equal(session.model?.provider, expected.provider);
    assert.equal(session.model?.id, expected.id);
    assert.equal(session.thinkingLevel, "high");
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent explicit read allowlist excludes startup and dynamic extension tools", async () => {
  const root = await fixtureRoot();
  const startupTool = "startup_extension";
  const dynamicTool = "dynamic_extension";
  const { loader, settingsManager } = await extensionLoader(root, [
    ((pi) => {
      pi.registerTool(extensionTool(startupTool));
      pi.on("session_start", () => {
        pi.registerTool(extensionTool(dynamicTool));
      });
    }) as ExtensionFactory,
  ]);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });

  const { session } = await agent.createSession({ mode: "read" });
  try {
    assert.deepEqual(names(session), ["find", "grep", "ls", "read"]);
    assert.equal(names(session).includes(startupTool), false);
    assert.equal(names(session).includes(dynamicTool), false);
    assert.equal(names(session).includes("bash"), false);
    assert.equal(names(session).includes("edit"), false);
    assert.equal(names(session).includes("write"), false);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent adds structured_output to an explicit session allowlist only for schema agents", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });

  const { session } = await agent.createSession({
    mode: "read",
    schema: Type.Object({ ok: Type.Boolean() }),
  });
  try {
    assert.deepEqual(names(session), ["find", "grep", "ls", "read", "structured_output"]);
  } finally {
    session.dispose();
  }
});
