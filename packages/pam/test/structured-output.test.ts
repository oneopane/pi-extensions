import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore } from "../src/store";
import { RuntimeRepo } from "../src/core/storage/runtimeRepo";
import { callAgentService, serviceContext } from "../src/services";
import { runCompositeExecutor } from "../src/core/runtime/compositeExecutor";
import { runModelExecutor, toInvocationExecutionResult } from "../src/core/runtime/modelExecutor";
import { z } from "../src/sdk";
import type { TypedDefinitionSummary } from "../src/types";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-structured-test-")); return new MeshStore(join(root, "store"), root); }
async function setupTypedAgent(store: MeshStore, id = "typed-agent") {
  await new RuntimeRepo(store).ensureAgentRecord({ agentId: id, role: "typed", systemPrompt: "Return typed output.", model: "anthropic/test" });
  const state = await store.load();
  const summary: TypedDefinitionSummary = {
    id,
    kind: "agent",
    description: "Typed test agent",
    currentRevisionId: "rev-typed-agent",
    status: "active",
    trustOrigin: "human-authored",
    sourceHash: "typed-source-hash",
    inputSchema: { type: "object", properties: { task: { type: "string" } }, required: ["task"], additionalProperties: false },
    outputSchema: { type: "object", properties: { summary: { type: "string" }, files: { type: "array", items: { type: "string" } } }, required: ["summary", "files"], additionalProperties: false },
    defaults: { policy: "read-only" }
  };
  state.typedRegistry!.agents[id] = summary;
  await store.save(state);
}
async function withFakeStructured<T>(payload: unknown | undefined, fn: () => Promise<T>, extras: Record<string, string | undefined> = {}): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const key of ["PAM_FAKE_SDK_DISPATCH", "PAM_FAKE_STRUCTURED_OUTPUT_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_REPAIR_JSON", "PAM_FAKE_STRUCTURED_OUTPUT_MODE", "PAM_FAKE_STRUCTURED_OUTPUT_ASSISTANT_TEXT"]) previous[key] = process.env[key];
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  if (payload === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify(payload);
  for (const [key, value] of Object.entries(extras)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  try { return await fn(); }
  finally { for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}

describe("structured output runtime", () => {
  test("model and composite executors share the normalized structured output result contract", async () => {
    const outputSchema = { type: "object", properties: { summary: { type: "string" }, files: { type: "array", items: { type: "string" } } }, required: ["summary", "files"], additionalProperties: false };
    const payload = { summary: "bad", files: "not-array" };
    const store = await tempStore();
    const repo = new RuntimeRepo(store);
    const agent = await repo.ensureAgentRecord({ agentId: "model-shape-parity", role: "typed", systemPrompt: "Return typed output.", model: "anthropic/test" });
    const task = await repo.createTaskAndRun({ agentId: agent.agentId, prompt: "Return invalid structured output" });
    const modelDispatch = await withFakeStructured(payload, () => runModelExecutor(store, task, agent, { structuredOutput: { outputSchema, required: true, maxRepairAttempts: 0 } }));
    const modelExecution = toInvocationExecutionResult(modelDispatch);
    const compositeExecution = await runCompositeExecutor({
      definition: { __pamDefinition: "compositeAgent", id: "shape-parity", description: "Shape parity", input: z.object({}), output: z.jsonSchema(outputSchema), async run() { return payload; } },
      input: {},
      flow: {},
      invocationId: "invocation-shape-parity",
      agentId: "shape-parity"
    });
    expect(modelExecution.status).toBe("failed");
    expect(compositeExecution.status).toBe("failed");
    expect(compositeExecution.structuredOutput).toEqual(modelExecution.structuredOutput);
    expect(Object.keys(modelExecution.structuredOutput ?? {}).sort()).toEqual(["failureKind", "rawFinalToolPayload", "repairAttempts", "status", "validationErrors"]);
  });

  test("captures successful pam_final_output payloads as typed output", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured({ summary: "done", files: ["a.ts"] }, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Return output", target: "new" }));
    expect(result.status).toBe("succeeded");
    expect(result.structuredOutput).toMatchObject({ status: "succeeded", output: { summary: "done", files: ["a.ts"] }, repairAttempts: 0 });
    const state = await store.load();
    expect(state.tasks[result.taskId].structuredOutput?.output).toEqual({ summary: "done", files: ["a.ts"] });
    expect(state.invocations?.[result.invocationId].structuredOutput?.output).toEqual({ summary: "done", files: ["a.ts"] });
    expect(JSON.stringify(result.activities)).toContain("pam_final_output");
    const diagnostic = result.activities?.find((activity: any) => activity?.type === "pam.structured_output.diagnostic") as any;
    expect(diagnostic).toMatchObject({ enabled: true, finalOutputToolRegistered: true, finalOutputPayloadCount: 1 });
    expect(diagnostic.sdkTools).not.toContain("pam_final_output");
    expect(diagnostic.customToolNames).toContain("pam_final_output");
    const manifest = JSON.parse(await Bun.file(result.manifestRef!.path).text());
    expect(manifest.availableTools).toContain("pam_final_output");
    expect(manifest.policyEnforcementSnapshot.enforcedTools.availableTools).toEqual(["find", "grep", "ls", "read"]);
    expect(manifest.policyEnforcementSnapshot.enforcedTools.availableTools).not.toContain("pam_final_output");
  });

  test("missing final tool yields explicit output_invalid failure", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured(undefined, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Forget output", target: "new" }), { PAM_FAKE_STRUCTURED_OUTPUT_MODE: "missing" });
    expect(result.status).toBe("failed");
    expect(result.structuredOutput?.status).toBe("output_invalid");
    expect(result.structuredOutput?.failureKind).toBe("model_never_called_final_tool");
  });

  test("missing final tool can be repaired with a final-output follow-up", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured(undefined, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Forget then repair output", target: "new" }), { PAM_FAKE_STRUCTURED_OUTPUT_MODE: "missing", PAM_FAKE_STRUCTURED_OUTPUT_REPAIR_JSON: JSON.stringify({ summary: "repaired", files: ["fixed.ts"] }) });
    expect(result.status).toBe("succeeded");
    expect(result.structuredOutput).toMatchObject({ status: "succeeded", output: { summary: "repaired", files: ["fixed.ts"] }, repairAttempts: 1 });
  });

  test("missing final tool accepts schema-valid assistant JSON fallback", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const assistantText = JSON.stringify({ summary: "fallback", files: ["summary.md"] });
    const result = await withFakeStructured(undefined, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Return JSON but no final tool", target: "new" }), { PAM_FAKE_STRUCTURED_OUTPUT_MODE: "missing", PAM_FAKE_STRUCTURED_OUTPUT_ASSISTANT_TEXT: assistantText });
    expect(result.status).toBe("succeeded");
    expect(result.finalResponse).toBe(assistantText);
    expect(result.structuredOutput).toMatchObject({ status: "succeeded", output: { summary: "fallback", files: ["summary.md"] }, captureMethod: "assistant_text_fallback" });
    expect(result.structuredOutput?.warnings?.join("\n")).toContain("did not call pam_final_output");
  });

  test("missing final tool with invalid assistant text fails", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured(undefined, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Return invalid JSON but no final tool", target: "new" }), { PAM_FAKE_STRUCTURED_OUTPUT_MODE: "missing", PAM_FAKE_STRUCTURED_OUTPUT_ASSISTANT_TEXT: "not valid json" });
    expect(result.status).toBe("failed");
    expect(result.structuredOutput?.failureKind).toBe("model_never_called_final_tool");
  });

  test("schema-invalid payload can be repaired once", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured({ summary: "bad", files: "not-array" }, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Repair output", target: "new" }), { PAM_FAKE_STRUCTURED_OUTPUT_REPAIR_JSON: JSON.stringify({ summary: "fixed", files: [] }) });
    expect(result.status).toBe("succeeded");
    expect(result.structuredOutput).toMatchObject({ status: "succeeded", output: { summary: "fixed", files: [] }, repairAttempts: 1 });
  });

  test("schema-invalid payload records validation failure taxonomy", async () => {
    const store = await tempStore();
    await setupTypedAgent(store);
    const result = await withFakeStructured({ summary: "bad", files: "not-array" }, () => callAgentService(serviceContext(store), { agent: "typed-agent", task: "Invalid output", target: "new" }));
    expect(result.status).toBe("failed");
    expect(result.structuredOutput?.failureKind).toBe("tool_payload_schema_invalid");
    expect(result.structuredOutput?.validationErrors?.join("\n")).toContain("$.files");
  });
});
