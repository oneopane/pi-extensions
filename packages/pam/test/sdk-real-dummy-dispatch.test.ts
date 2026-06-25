import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createPiSessionIndexStore } from "@oneopane/shared/pi/session-index";
import { InvocationRunner } from "../src/core/runtime/invocationRunner";
import { SdkSessionWorkerBackend } from "../src/core/runtime/sdkSessionWorkerBackend";
import { dispatchTaskWithSdk } from "../src/sdkDispatch";
import { MeshStore } from "../src/store";
import type { AgentRecord, EffectivePolicy, MeshTask } from "../src/types";
import { ensureTypedAgentFixture } from "./helpers";

const repoRoot = resolve(import.meta.dir, "../../..");
const dummyExtension = join(repoRoot, "packages/dummy-model/index.ts");
const oldEnv: Record<string, string | undefined> = {};
const envKeys = ["PAM_FAKE_SDK_DISPATCH", "PI_DUMMY_RULES", "PI_SESSION_INDEX_DIR", "PAM_SDK_EXTENSION_PATHS"] as const;

beforeEach(() => { for (const key of envKeys) oldEnv[key] = process.env[key]; delete process.env.PAM_FAKE_SDK_DISPATCH; delete process.env.PAM_SDK_EXTENSION_PATHS; });
afterEach(() => { for (const key of envKeys) oldEnv[key] === undefined ? delete process.env[key] : process.env[key] = oldEnv[key]!; });

let taskCounter = 0;
function task(prompt: string): MeshTask { taskCounter += 1; return { taskId: `task-${taskCounter}`, runId: "run-real-sdk", agentId: "agent-real-sdk", prompt, status: "queued", depth: 0, remainingDepth: 1, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }; }
function agent(cwd: string, model = "dummy/rulebot"): AgentRecord { return { agentId: "agent-real-sdk", role: "worker", status: "enabled", session: { sessionId: "agent-real-sdk", bindingStatus: "missing", interactable: false }, cwd, model, maxDepth: 1, remainingDepth: 1, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }; }
function policy(_cwd: string, tools = ["read"]): EffectivePolicy { return { policyId: "real-sdk-test", policyHash: "real-sdk-test", executionPolicy: { tools: "allowlist", toolAllowlist: tools, environment: { PAM_SDK_EXTENSION_PATHS: dummyExtension } }, declared: {}, enforcedTools: { mode: "allowlist", allowlist: tools, availableTools: tools, readOnly: false }, runtimeGuards: [], limits: {}, manifestSnapshot: {}, availableTools: tools, dispatchBackend: "sdk", environment: { PAM_SDK_EXTENSION_PATHS: dummyExtension } }; }
async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-real-sdk-store-")); const store = new MeshStore(join(root, "store"), root); await store.init(); return { root, store }; }
async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> { const dir = await mkdtemp(join(tmpdir(), "pam-real-sdk-")); try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } }

function setRules(name: string) { process.env.PI_DUMMY_RULES = join(repoRoot, "packages/pam/test/e2e-rules", name); }

describe("real SDK dummy dispatch", () => {
  test("streams deterministic text through explicit dummy extension", async () => withTempDir(async (dir) => {
    setRules("sdk-basic.rules.json");
    const result = await dispatchTaskWithSdk({ task: task("hello from pam sdk"), agent: agent(dir), prompt: "hello from pam sdk", attempt: 1, effectivePolicy: policy(dir) });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Hello from PAM real SDK dummy dispatch.");
    expect(result.activities?.some((a: any) => a.type === "message_update" && a.messageType === "text_delta")).toBe(true);
    expect(result.activities?.find((a: any) => a.type === "pam.sdk_dispatch.model")).toMatchObject({ requested: "dummy/rulebot", resolved: true, availableIncludesRequested: true });
  }));

  test("executes read tool loop and captures pam_final_output payload", async () => withTempDir(async (dir) => {
    setRules("sdk-tool-final-output.rules.json");
    const result = await dispatchTaskWithSdk({ task: task("read then finish"), agent: agent(repoRoot), prompt: "read then finish", attempt: 1, effectivePolicy: policy(repoRoot, ["read"]), structuredOutput: { outputSchema: { type: "object", required: ["summary", "sawPackage"], properties: { summary: { type: "string" }, sawPackage: { type: "boolean" } }, additionalProperties: false }, required: true, maxRepairAttempts: 0 } });
    expect(result.exitCode).toBe(0);
    expect(result.activities?.some((a: any) => a.type === "tool_execution_start" && a.toolName === "read")).toBe(true);
    expect(result.activities?.some((a: any) => a.type === "tool_execution_end" && a.toolName === "read")).toBe(true);
    expect(result.structuredOutput?.payloads).toEqual([{ summary: "read package and finished", sawPackage: true }]);
    expect(result.activities?.find((a: any) => a.type === "pam.structured_output.diagnostic")).toMatchObject({ sdkTools: ["read"], customToolNames: ["pam_final_output"], finalOutputToolRegistered: true, finalOutputPayloadCount: 1 });
  }));

  test("blocks real SDK filesystem reads outside policy roots before file access", async () => withTempDir(async (dir) => {
    await mkdir(join(dir, "allowed"));
    await writeFile(join(dir, "secret.txt"), "SECRET_DO_NOT_LEAK");
    setRules("sdk-policy-denied-read.rules.json");
    const effectivePolicy: EffectivePolicy = { ...policy(dir, ["read"]), filesystem: { readRoots: [join(dir, "allowed")], writeRoots: [], denyGlobs: ["**/.env", "secrets/**"] }, manifestSnapshot: { cwd: dir }, runtimeGuards: [] };
    const result = await dispatchTaskWithSdk({ task: task("try denied read"), agent: agent(dir), prompt: "try denied read", attempt: 1, effectivePolicy });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("PAM policy blocked");
    expect(result.stdout).not.toContain("SECRET_DO_NOT_LEAK");
    expect(result.activities?.some((a: any) => a.type === "policy.decision" && a.allowed === false && a.toolName === "read" && a.ruleId === "PAM-FS-READ-ROOT")).toBe(true);
  }));

  test("registers created SDK session in isolated session index", async () => withTempDir(async (dir) => {
    const indexDir = join(dir, "index");
    process.env.PI_SESSION_INDEX_DIR = indexDir;
    setRules("sdk-model-propagation.rules.json");
    const result = await dispatchTaskWithSdk({ task: task("which model"), agent: agent(dir), prompt: "which model", attempt: 1, effectivePolicy: policy(dir) });
    expect(result.exitCode).toBe(0);
    expect(result.sessionIndex).toMatchObject({ namespace: "pam", ownerId: "agent-real-sdk" });
    expect(result.sessionPath).toContain("pam-sdk-agent-");
    const resolved = await createPiSessionIndexStore({ indexDir }).resolve(result.sessionId!);
    expect(resolved).toMatchObject({ namespace: "pam", ownerKind: "agent", ownerId: "agent-real-sdk" });
  }));

  test("SdkSessionWorkerBackend preserves typed-agent structured output with real SDK", async () => {
    const { root, store } = await tempStore();
    try {
      setRules("sdk-tool-final-output.rules.json");
      await ensureTypedAgentFixture(store, { agentId: "typed-real", role: "worker", model: "dummy/rulebot", executionPolicy: { dispatchBackend: "sdk", tools: "allowlist", toolAllowlist: ["read"], environment: { PAM_SDK_EXTENSION_PATHS: dummyExtension } } as any, outputSchema: { type: "object", required: ["summary", "sawPackage"], properties: { summary: { type: "string" }, sawPackage: { type: "boolean" } }, additionalProperties: false } });
      const runner = new InvocationRunner(store);
      const prepared = await runner.prepareInvocation({ agent: "typed-real", task: "read then finish", target: "reuse", queuePolicy: "immediate" });
      const result = await new SdkSessionWorkerBackend(store).execute({ task: prepared.task, agent: prepared.agent, agentLookupId: prepared.request.agent, resolvedPolicy: { ...prepared.resolvedPolicy, availableTools: ["read"], environment: { PAM_SDK_EXTENSION_PATHS: dummyExtension }, executionPolicy: { ...prepared.resolvedPolicy.executionPolicy, environment: { PAM_SDK_EXTENSION_PATHS: dummyExtension } } } });
      expect(result.execution.status).toBe("succeeded");
      expect(result.execution.structuredOutput).toMatchObject({ status: "succeeded", output: { summary: "read package and finished", sawPackage: true } });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
