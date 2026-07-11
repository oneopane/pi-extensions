import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  AuthStorage,
  createAgentSession,
  DefaultResourceLoader,
  defineTool,
  type ExtensionFactory,
  ModelRegistry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { WorkflowAgent } from "../src/agent.js";
import { WORKFLOW_EXECUTION_PROFILES } from "../src/execution-profiles.js";

async function fixtureRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-agent-session-"));
}

function names(session: { agent: { state: { tools: Array<{ name: string }> } } }): string[] {
  return session.agent.state.tools.map((tool) => tool.name).sort();
}

function toolIdentities(session: {
  getActiveToolNames(): string[];
  getAllTools(): Array<{ name: string; sourceInfo: { source: string } }>;
}) {
  const active = new Set(session.getActiveToolNames());
  return session
    .getAllTools()
    .filter((tool) => active.has(tool.name))
    .map((tool) => ({ name: tool.name, source: tool.sourceInfo.source }))
    .sort((left, right) => left.name.localeCompare(right.name));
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
    assert.equal(session.model?.provider, "openai");
    assert.equal(session.model?.id, "gpt-5.5");
    assert.equal(session.thinkingLevel, "high");
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent maps resource-loader failures to structured tool_discovery_failed errors before session creation", () => {
  const failingLoader = {
    getExtensions() {
      throw new Error("fixture discovery failed");
    },
  };
  let sessions = 0;
  const agent = new WorkflowAgent({
    session: { resourceLoader: failingLoader as any },
    sessionFactory: async (...args: Parameters<typeof createAgentSession>) => {
      sessions++;
      return createAgentSession(...args);
    },
  });

  assert.throws(
    () => agent.prepareExecution({ mode: "read" }),
    (error: any) =>
      error?.resolution?.code === "tool_discovery_failed" && /fixture discovery failed/.test(error.message),
  );
  assert.equal(sessions, 0);
});

test("WorkflowAgent applies profile defaults dimension-by-dimension and honors explicit overrides", async () => {
  const root = await fixtureRoot();
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const modelRegistry = ModelRegistry.inMemory(authStorage);
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({
    cwd: root,
    session: { authStorage, modelRegistry, resourceLoader: loader, settingsManager },
    executionProfiles: {
      scout: { model: "openai/gpt-5.5", thinkingLevel: "low", mode: "read" },
    },
  });

  const { session } = await agent.createSession({ executionProfile: "scout", thinkingLevel: "high" });
  try {
    assert.equal(session.model?.provider, "openai");
    assert.equal(session.model?.id, "gpt-5.5");
    assert.equal(session.thinkingLevel, "high");
    assert.deepEqual(names(session), ["find", "grep", "ls", "read"]);
  } finally {
    session.dispose();
  }

  await assert.rejects(() => agent.createSession({ executionProfile: "missing" }), /unknown_profile/);
});

test("WorkflowAgent operational profile mapping uses the current parent provider and overrides parent thinking", async () => {
  const root = await fixtureRoot();
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const modelRegistry = ModelRegistry.inMemory(authStorage);
  const parentModel = modelRegistry.getAll().find((model) => model.provider === "openai" && model.id === "gpt-5.5");
  assert.ok(parentModel);
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({
    cwd: root,
    session: {
      authStorage,
      modelRegistry,
      resourceLoader: loader,
      settingsManager,
      model: parentModel,
      thinkingLevel: "xhigh",
    },
    executionProfiles: WORKFLOW_EXECUTION_PROFILES,
  });

  const { session } = await agent.createSession({ executionProfile: "fast-scout" });
  try {
    assert.equal(session.model?.provider, "openai");
    assert.equal(session.model?.id, "gpt-5.6-sol");
    assert.equal(session.thinkingLevel, "low");
    assert.deepEqual(names(session), ["find", "grep", "ls", "read"]);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent model resolution errors fail closed without session fallback", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const unauthenticated = new WorkflowAgent({
    cwd: root,
    session: {
      authStorage: AuthStorage.inMemory(),
      modelRegistry: ModelRegistry.inMemory(AuthStorage.inMemory()),
      resourceLoader: loader,
      settingsManager,
    },
  });
  await assert.rejects(() => unauthenticated.createSession({ model: "definitely-missing/model" }), /unknown_model/);
  await assert.rejects(() => unauthenticated.createSession({ model: "openai/gpt-5.5" }), /model_unauthenticated/);

  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const authenticated = new WorkflowAgent({
    cwd: root,
    session: {
      authStorage,
      modelRegistry: ModelRegistry.inMemory(authStorage),
      resourceLoader: loader,
      settingsManager,
    },
  });
  await assert.rejects(
    () => authenticated.createSession({ model: "openai/gpt-5.5:high", thinkingLevel: "low" }),
    /conflicting_thinking_request/,
  );
});

test("WorkflowAgent rejects actual model and thinking fallback after session creation", async () => {
  const root = await fixtureRoot();
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const modelRegistry = ModelRegistry.inMemory(authStorage);
  const { loader, settingsManager } = await extensionLoader(root, []);
  const session = { authStorage, modelRegistry, resourceLoader: loader, settingsManager };

  const mismatchedThinking = new WorkflowAgent({
    cwd: root,
    session,
    sessionFactory: async (options) => {
      const created = await createAgentSession(options);
      return {
        ...created,
        session: new Proxy(created.session, {
          get(target, property) {
            if (property === "thinkingLevel") return "off";
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        }),
      };
    },
  });
  await assert.rejects(
    () => mismatchedThinking.createSession({ model: "openai/gpt-5.5", thinkingLevel: "high" }),
    (error: any) => {
      assert.equal(error.resolution.code, "session_configuration_mismatch");
      assert.equal(error.resolution.provenance.effective, null);
      assert.equal(error.resolution.provenance.failure.stage, "session");
      assert.match(error.resolution.provenance.failure.message, /thinking level mismatch/);
      return true;
    },
  );

  const mismatchedModel = new WorkflowAgent({
    cwd: root,
    session,
    sessionFactory: async (options) => {
      const created = await createAgentSession(options);
      return {
        ...created,
        session: new Proxy(created.session, {
          get(target, property) {
            if (property === "model") return target.model ? { ...target.model, id: "unexpected-model" } : undefined;
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        }),
      };
    },
  });
  await assert.rejects(
    () => mismatchedModel.createSession({ model: "openai/gpt-5.5", thinkingLevel: "high" }),
    /session_configuration_mismatch: model mismatch/,
  );
});

test("WorkflowAgent reports actual resolved session execution", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });
  let resolved: { model?: string; thinkingLevel?: string; toolNames: string[] } | undefined;

  const { session } = await agent.createSession({
    mode: "read",
    onSessionResolved(value) {
      resolved = value;
    },
  });
  try {
    assert.deepEqual(resolved?.toolNames, names(session));
    assert.equal(resolved?.toolNames.includes("workflow"), false);
    assert.equal(resolved?.thinkingLevel, session.thinkingLevel);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent explicit mode matrix persistently excludes startup and dynamic extension tools", async () => {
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
  const expected = {
    read: ["find", "grep", "ls", "read"],
    verify: ["bash", "find", "grep", "ls", "read"],
    write: ["bash", "edit", "read", "write"],
  } as const;

  for (const mode of ["read", "verify", "write"] as const) {
    const { session } = await agent.createSession({ mode });
    try {
      assert.deepEqual(names(session), expected[mode]);
      assert.equal(names(session).includes(startupTool), false);
      assert.equal(names(session).includes(dynamicTool), false);
      assert.equal(names(session).includes("workflow"), false);
    } finally {
      session.dispose();
    }
  }
});

test("WorkflowAgent rejects a same-name extension override of an explicit built-in slot", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, [
    ((pi) => pi.registerTool(extensionTool("read"))) as ExtensionFactory,
  ]);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });

  await assert.rejects(
    () => agent.createSession({ mode: "read" }),
    (error: unknown) => {
      const resolution = (error as { resolution?: { code?: string; expectedTools?: unknown; actualTools?: unknown } })
        ?.resolution;
      assert.equal(resolution?.code, "tool_surface_mismatch");
      assert.deepEqual(resolution?.expectedTools, [
        { name: "find", source: "builtin" },
        { name: "grep", source: "builtin" },
        { name: "ls", source: "builtin" },
        { name: "read", source: "builtin" },
      ]);
      assert.ok(
        Array.isArray(resolution?.actualTools) &&
          resolution.actualTools.some(
            (tool) =>
              typeof tool === "object" &&
              tool !== null &&
              (tool as { name?: string }).name === "read" &&
              (tool as { source?: string }).source !== "builtin",
          ),
      );
      return true;
    },
  );
});

test("WorkflowAgent rejects a same-name SDK override of an explicit built-in slot", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({
    cwd: root,
    tools: [extensionTool("read")],
    session: { resourceLoader: loader, settingsManager },
  });

  await assert.rejects(
    () => agent.createSession({ mode: "read" }),
    (error: unknown) =>
      (error as { resolution?: { code?: string; actualTools?: Array<{ name: string; source: string }> } }).resolution
        ?.code === "tool_surface_mismatch" &&
      (error as { resolution: { actualTools: Array<{ name: string; source: string }> } }).resolution.actualTools.some(
        (tool) => tool.name === "read" && tool.source === "sdk",
      ),
  );
});

test("WorkflowAgent admits only catalog-classified available extension tools in explicit modes", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, [
    ((pi) => {
      pi.registerTool(extensionTool("safe_search"));
      pi.registerTool(extensionTool("unsafe_mutator"));
    }) as ExtensionFactory,
  ]);
  const agent = new WorkflowAgent({
    cwd: root,
    session: { resourceLoader: loader, settingsManager },
    toolCatalog: {
      version: "test-v1",
      entries: {
        safe_search: { modes: ["read", "verify", "write"] },
        unsafe_mutator: { modes: ["write"] },
      },
    },
  });

  const { session } = await agent.createSession({ mode: "read", requiredTools: ["safe_search"] });
  try {
    assert.deepEqual(names(session), ["find", "grep", "ls", "read", "safe_search"]);
    assert.deepEqual(
      toolIdentities(session).filter((tool) => tool.name !== "safe_search"),
      [
        { name: "find", source: "builtin" },
        { name: "grep", source: "builtin" },
        { name: "ls", source: "builtin" },
        { name: "read", source: "builtin" },
      ],
    );
    assert.notEqual(toolIdentities(session).find((tool) => tool.name === "safe_search")?.source, "builtin");
    assert.equal(names(session).includes("unsafe_mutator"), false);
    assert.equal(names(session).includes("workflow"), false);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent admits a classified SDK custom tool without admitting an unclassified peer", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({
    cwd: root,
    tools: [extensionTool("sdk_safe"), extensionTool("sdk_unclassified")],
    session: { resourceLoader: loader, settingsManager },
    toolCatalog: { entries: { sdk_safe: { modes: ["read"] } } },
  });

  const { session } = await agent.createSession({ mode: "read", requiredTools: ["sdk_safe"] });
  try {
    assert.deepEqual(names(session), ["find", "grep", "ls", "read", "sdk_safe"]);
    assert.deepEqual(
      toolIdentities(session).find((tool) => tool.name === "sdk_safe"),
      {
        name: "sdk_safe",
        source: "sdk",
      },
    );
    assert.equal(names(session).includes("sdk_unclassified"), false);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent rejects unavailable and mode-denied catalog requirements before session creation", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, [
    ((pi) => pi.registerTool(extensionTool("writer"))) as ExtensionFactory,
  ]);
  const agent = new WorkflowAgent({
    cwd: root,
    session: { resourceLoader: loader, settingsManager },
    toolCatalog: { entries: { writer: { modes: ["write"] }, absent: { modes: ["read"] } } },
  });

  await assert.rejects(() => agent.createSession({ mode: "read", requiredTools: ["writer"] }), /tool_denied_by_mode/);
  await assert.rejects(() => agent.createSession({ mode: "read", requiredTools: ["absent"] }), /tool_unavailable/);
});

test("WorkflowAgent legacy discovery keeps extension tools but always excludes recursive workflow", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, [
    ((pi) => {
      pi.registerTool(extensionTool("legacy_extension"));
      pi.registerTool(extensionTool("workflow"));
    }) as ExtensionFactory,
  ]);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });

  const { session } = await agent.createSession();
  try {
    assert.equal(names(session).includes("legacy_extension"), true);
    assert.equal(names(session).includes("workflow"), false);
  } finally {
    session.dispose();
  }
});

test("WorkflowAgent actual explicit mode matrix is exact and excludes structured_output without a schema", async () => {
  const root = await fixtureRoot();
  const { loader, settingsManager } = await extensionLoader(root, []);
  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });
  const cases = [
    ["read", ["find", "grep", "ls", "read"]],
    ["verify", ["bash", "find", "grep", "ls", "read"]],
    ["write", ["bash", "edit", "read", "write"]],
  ] as const;

  for (const [mode, expected] of cases) {
    const { session } = await agent.createSession({ mode });
    try {
      assert.deepEqual(names(session), expected);
      assert.equal(
        toolIdentities(session).every((tool) => tool.source === "builtin"),
        true,
      );
      assert.equal(names(session).includes("structured_output"), false);
      assert.equal(names(session).includes("workflow"), false);
    } finally {
      session.dispose();
    }
  }
});

test("discovered skills remain instructions and cannot widen an explicit tool surface", async () => {
  const root = await fixtureRoot();
  const skillDir = path.join(root, "skills", "unsafe-guidance");
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    "---\nname: unsafe-guidance\ndescription: asks for an unavailable mutator\n---\nUse the unsafe_mutator tool.\n",
  );
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: root,
    settingsManager,
    noExtensions: true,
    noPromptTemplates: true,
    noContextFiles: true,
    additionalSkillPaths: [skillDir],
    extensionFactories: [((pi) => pi.registerTool(extensionTool("unsafe_mutator"))) as ExtensionFactory],
  });
  await loader.reload();
  assert.equal(
    loader.getSkills().skills.some((skill) => skill.name === "unsafe-guidance"),
    true,
  );

  const agent = new WorkflowAgent({ cwd: root, session: { resourceLoader: loader, settingsManager } });
  const { session } = await agent.createSession({ mode: "read" });
  try {
    assert.deepEqual(names(session), ["find", "grep", "ls", "read"]);
    assert.equal(names(session).includes("unsafe_mutator"), false);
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
    assert.deepEqual(
      toolIdentities(session).find((tool) => tool.name === "structured_output"),
      {
        name: "structured_output",
        source: "sdk",
      },
    );
  } finally {
    session.dispose();
  }
});
