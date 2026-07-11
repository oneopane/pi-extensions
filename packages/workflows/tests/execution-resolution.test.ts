import assert from "node:assert/strict";
import test from "node:test";
import { AuthStorage, ModelRegistry, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { WORKFLOW_EXECUTION_PROFILES, WORKFLOW_EXECUTION_PROFILES_VERSION } from "../src/execution-profiles.js";
import { resolveExecution, resolveToolSurface, type WorkflowToolCatalog } from "../src/execution-resolution.js";

const catalog: WorkflowToolCatalog = {
  version: "test-v1",
  entries: {
    safe_search: { modes: ["read", "verify", "write"] },
    verifier: { modes: ["verify", "write"] },
    writer: { modes: ["write"] },
    undecided: {},
  },
};

test("packaged lifecycle profiles are versioned operational mappings", () => {
  assert.match(WORKFLOW_EXECUTION_PROFILES_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(WORKFLOW_EXECUTION_PROFILES, {
    "fast-scout": { model: "gpt-5.6-sol", thinkingLevel: "low", mode: "read" },
    "manifest-extraction": { model: "gpt-5.6-sol", thinkingLevel: "medium", mode: "read" },
    "balanced-implementation": { model: "gpt-5.6-terra", thinkingLevel: "medium", mode: "write" },
    "deep-implementation": { model: "gpt-5.6-luna", thinkingLevel: "high", mode: "write" },
    "test-validation": { model: "gpt-5.6-terra", thinkingLevel: "low", mode: "verify" },
    "semantic-review": { model: "gpt-5.6-luna", thinkingLevel: "high", mode: "read" },
    "adaptive-repair": { model: "gpt-5.6-terra", thinkingLevel: "high", mode: "write" },
    "result-synthesis": { model: "gpt-5.6-terra", thinkingLevel: "medium", mode: "read" },
  });
});

test("resolveExecution applies all five precedence layers independently", () => {
  const profiles = { mapped: { thinkingLevel: "low" } };
  const parent = { thinkingLevel: "xhigh" };
  const workflowDefaults = { thinkingLevel: "high" };
  const phaseDefaults = { thinkingLevel: "medium" };

  assert.equal(
    resolveExecution(
      { executionProfile: "mapped", thinkingLevel: "off" },
      { profiles, phaseDefaults, workflowDefaults, parent },
    ).provenance.selected.thinkingLevel,
    "off",
  );
  assert.equal(
    resolveExecution({ executionProfile: "mapped" }, { profiles, phaseDefaults, workflowDefaults, parent }).provenance
      .selected.thinkingLevel,
    "low",
  );
  assert.equal(
    resolveExecution({}, { phaseDefaults, workflowDefaults, parent }).provenance.selected.thinkingLevel,
    "medium",
  );
  assert.equal(resolveExecution({}, { workflowDefaults, parent }).provenance.selected.thinkingLevel, "high");
  assert.equal(resolveExecution({}, { parent }).provenance.selected.thinkingLevel, "xhigh");
});

test("resolveExecution rejects every explicit unknown profile with unresolved failure provenance", () => {
  assert.throws(
    () => resolveExecution({ executionProfile: "missing" }),
    (error: any) => {
      assert.equal(error.resolution.code, "unknown_profile");
      assert.deepEqual(error.resolution.provenance.requested, { executionProfile: "missing" });
      assert.equal(error.resolution.provenance.selected, null);
      assert.equal(error.resolution.provenance.effective, null);
      assert.deepEqual(error.resolution.provenance.failure, {
        stage: "resolution",
        code: "unknown_profile",
        message: error.resolution.message,
      });
      return true;
    },
  );
});

test("resolveExecution adapts Pi model parsing and maps ambiguity/auth/capability failures", () => {
  const authStorage = AuthStorage.inMemory();
  authStorage.setRuntimeApiKey("openai", "test-key");
  const registry = ModelRegistry.inMemory(authStorage);

  const fuzzy = resolveExecution({ model: "openai/5.5", thinkingLevel: "high" }, { modelRegistry: registry });
  assert.equal(fuzzy.model?.provider, "openai");
  assert.equal(fuzzy.model?.id, "gpt-5.5-pro");
  assert.equal(fuzzy.thinkingLevel, "high");

  const parentModel = registry.getAll().find((model) => model.provider === "openai" && model.id === "gpt-5.5");
  assert.ok(parentModel);
  const mapped = resolveExecution(
    { executionProfile: "production" },
    {
      profiles: { production: { model: "gpt-5.6-sol" } },
      modelRegistry: registry,
      parentModel,
    },
  );
  assert.equal(mapped.model?.provider, "openai");
  assert.equal(mapped.model?.id, "gpt-5.6-sol");

  const suffixed = resolveExecution({ model: "openai/gpt-5.5:high" }, { modelRegistry: registry });
  assert.equal(suffixed.model?.id, "gpt-5.5");
  assert.equal(suffixed.thinkingLevel, "high");
  assert.throws(
    () => resolveExecution({ model: "openai/gpt-5.5:not-a-level" }, { modelRegistry: registry }),
    errorWithCode("invalid_model_reference"),
  );
  assert.throws(
    () => resolveExecution({ model: "  " }, { modelRegistry: registry }),
    errorWithCode("invalid_model_reference"),
  );

  const unauthenticated = ModelRegistry.inMemory(AuthStorage.inMemory());
  assert.throws(
    () => resolveExecution({ model: "openai/gpt-5.5" }, { modelRegistry: unauthenticated }),
    errorWithCode("model_unauthenticated"),
  );
  assert.throws(
    () => resolveExecution({ model: "openai/gpt-5.5" }, { modelRegistry: { getAll: () => [] } as ModelRegistry }),
    errorWithCode("model_unavailable"),
  );

  const custom = ModelRegistry.inMemory(AuthStorage.inMemory());
  for (const provider of ["duplicate-one", "duplicate-two"]) {
    custom.registerProvider(provider, {
      apiKey: "test-key",
      api: "openai-completions",
      baseUrl: "https://example.invalid",
      models: [testModel("shared-model", true)],
    });
  }
  custom.registerProvider("no-reasoning", {
    apiKey: "test-key",
    api: "openai-completions",
    baseUrl: "https://example.invalid",
    models: [testModel("plain-model", false)],
  });
  custom.registerProvider("colon-provider", {
    apiKey: "test-key",
    api: "openai-completions",
    baseUrl: "https://example.invalid",
    models: [testModel("colon:model", true)],
  });

  assert.throws(
    () => resolveExecution({ model: "shared-model" }, { modelRegistry: custom }),
    errorWithCode("ambiguous_model"),
  );
  assert.throws(
    () => resolveExecution({ model: "no-reasoning/plain-model", thinkingLevel: "high" }, { modelRegistry: custom }),
    errorWithCode("unsupported_thinking_level"),
  );
  assert.equal(
    resolveExecution({ model: "colon-provider/colon:model" }, { modelRegistry: custom }).model?.id,
    "colon:model",
  );
});

test("resolveExecution creates stable explicit surfaces from classified available tools", () => {
  const first = resolveExecution(
    { mode: "read", requiredTools: ["safe_search"] },
    { catalog, availableToolNames: ["writer", "safe_search"], schemaPresent: true },
  );
  const second = resolveExecution(
    { requiredTools: ["safe_search", "safe_search"], mode: "read" },
    { catalog, availableToolNames: ["safe_search", "writer"], schemaPresent: true },
  );

  assert.deepEqual(first.allowlist, ["find", "grep", "ls", "read", "safe_search", "structured_output"]);
  assert.deepEqual(first.provenance.effectiveToolNames, first.allowlist);
  assert.equal(first.provenance.toolEnvironmentFingerprint, second.provenance.toolEnvironmentFingerprint);
  const differentSource = resolveExecution(
    { mode: "read", requiredTools: ["safe_search"] },
    {
      catalog,
      availableTools: [{ name: "safe_search", source: "sdk" }],
      schemaPresent: true,
    },
  );
  assert.notEqual(first.provenance.toolEnvironmentFingerprint, differentSource.provenance.toolEnvironmentFingerprint);
  assert.equal(first.excludeTools.includes("workflow"), true);
});

test("resolveExecution fails closed for catalog requirement errors", () => {
  assert.throws(
    () => resolveExecution({ mode: "read", requiredTools: ["missing"] }, { catalog }),
    errorWithCode("unknown_tool"),
  );
  assert.throws(
    () => resolveExecution({ mode: "read", requiredTools: ["undecided"] }, { catalog }),
    errorWithCode("tool_unclassified"),
  );
  assert.throws(
    () => resolveExecution({ mode: "read", requiredTools: ["writer"] }, { catalog, availableToolNames: ["writer"] }),
    errorWithCode("tool_denied_by_mode"),
  );
  assert.throws(
    () => resolveExecution({ mode: "read", requiredTools: ["safe_search"] }, { catalog }),
    errorWithCode("tool_unavailable"),
  );
});

test("resolveExecution never admits reserved workflow tools through the extension catalog", () => {
  const reservedCatalog: WorkflowToolCatalog = {
    entries: {
      workflow: { modes: ["read"] },
      structured_output: { modes: ["read"] },
    },
  };
  const resolution = resolveExecution(
    { mode: "read" },
    {
      catalog: reservedCatalog,
      availableToolNames: ["workflow", "structured_output"],
    },
  );
  assert.deepEqual(resolution.allowlist, ["find", "grep", "ls", "read"]);
  assert.throws(
    () =>
      resolveExecution(
        { mode: "read", requiredTools: ["workflow"] },
        { catalog: reservedCatalog, availableToolNames: ["workflow"] },
      ),
    errorWithCode("tool_denied_by_mode"),
  );
  assert.throws(
    () =>
      resolveExecution(
        { mode: "read", requiredTools: ["structured_output"] },
        { catalog: reservedCatalog, availableToolNames: ["structured_output"] },
      ),
    errorWithCode("tool_denied_by_mode"),
  );
});

test("resolveExecution preserves legacy discovery but rejects catalog requirements without an explicit mode", () => {
  const legacy = resolveExecution({}, { catalog, availableToolNames: ["safe_search"] });
  assert.equal(legacy.allowlist, undefined);
  assert.deepEqual(legacy.excludeTools, ["workflow"]);
  assert.equal(legacy.provenance.toolPolicy, "legacy-discovery-v1");

  assert.throws(
    () => resolveExecution({ requiredTools: ["safe_search"] }, { catalog, availableToolNames: ["safe_search"] }),
    errorWithCode("tool_denied_by_mode"),
  );
});

test("resolveToolSurface prevents arbitrary custom tools from widening explicit modes", () => {
  const tools = [tool("safe_search"), tool("unsafe_mutator"), tool("structured_output")];
  const explicit = resolveToolSurface("/tmp", "read", tools, {
    catalog,
    requiredTools: ["safe_search"],
    availableToolNames: tools.map((entry) => entry.name),
  });
  assert.deepEqual(explicit.allowlist, ["find", "grep", "ls", "read", "safe_search", "structured_output"]);
  assert.deepEqual(explicit.customTools.map((entry) => entry.name).sort(), ["safe_search", "structured_output"]);

  const legacy = resolveToolSurface("/tmp", undefined, [tool("legacy_extension"), tool("workflow")]);
  assert.equal(legacy.allowlist, undefined);
  assert.deepEqual(
    legacy.customTools.map((entry) => entry.name),
    ["legacy_extension"],
  );
});

function testModel(id: string, reasoning: boolean) {
  return {
    id,
    name: id,
    reasoning,
    input: ["text"] as const,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 16_000,
    maxTokens: 4_000,
  };
}

function errorWithCode(code: string): (error: unknown) => boolean {
  return (error) =>
    error instanceof Error && (error as Error & { resolution?: { code?: string } }).resolution?.code === code;
}

function tool(name: string): ToolDefinition {
  return { name } as ToolDefinition;
}
