import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { builtinPolicies, definePolicy } from "../src/sdk";
import { MeshStore, sha256Text } from "../src/store";
import { callAgentService, serviceContext } from "../src/services";
import { compileEffectivePolicy } from "../src/core/policy/compiler";
import { evaluateToolPolicy, runtimeGuardRules } from "../src/policy";
import { PAM_FINAL_OUTPUT_TOOL } from "../src/structuredOutput";
import type { InvocationManifest, TypedPolicyRecord } from "../src/types";
import { ensureTypedAgentFixture } from "./helpers";

async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-policy-test-")); return new MeshStore(join(root, "store"), root); }
async function createAgent(store: MeshStore, id = "policy-agent") { return (await ensureTypedAgentFixture(store, { agentId: id, role: "custom", systemPrompt: "Policy test", model: "anthropic/test" })).agent; }
async function manifestFor(result: { manifestRef?: { path: string } }): Promise<InvocationManifest> { return JSON.parse(await readFile(result.manifestRef!.path, "utf8")); }
function manifestTools(...tools: string[]): string[] { return [...tools, PAM_FINAL_OUTPUT_TOOL].sort(); }

async function withFakeSdk<T>(fn: () => Promise<T>): Promise<T> {
  const previous = process.env.PAM_FAKE_SDK_DISPATCH;
  const previousStructured = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
  try { return await fn(); }
  finally {
    if (previous === undefined) delete process.env.PAM_FAKE_SDK_DISPATCH; else process.env.PAM_FAKE_SDK_DISPATCH = previous;
    if (previousStructured === undefined) delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON; else process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = previousStructured;
  }
}

describe("typed invocation policy enforcement", () => {
  test("read-only policy exposes only read tools to SDK dispatch and manifests", async () => {
    const store = await tempStore();
    await createAgent(store);
    const result = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "policy-agent", task: "Inspect only", policy: "read-only", target: "new" }));
    const final = JSON.parse(result.finalResponse!);
    expect(final.toolNames).toEqual(["find", "grep", "ls", "read"]);
    expect(final.policyId).toBe("read-only");
    expect(result.activities?.[0]).toMatchObject({ toolNames: ["find", "grep", "ls", "read"], policyId: "read-only" });
    const manifest = await manifestFor(result);
    expect(manifest.availableTools).toEqual(manifestTools("find", "grep", "ls", "read"));
    expect(manifest.policyId).toBe("read-only");
    expect((manifest.policyEnforcementSnapshot as any).enforcedTools.availableTools).toEqual(["find", "grep", "ls", "read"]);
  });

  test("repo-edit policy exposes edit/write but not shell", async () => {
    const store = await tempStore();
    await createAgent(store);
    const result = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "policy-agent", task: "Edit safely", policy: "repo-edit", target: "new" }));
    const final = JSON.parse(result.finalResponse!);
    expect(final.toolNames).toEqual(["edit", "find", "grep", "ls", "read", "write"]);
    expect(final.toolNames).not.toContain("bash");
    const manifest = await manifestFor(result);
    expect(manifest.availableTools).toEqual(manifestTools("edit", "find", "grep", "ls", "read", "write"));
    expect(manifest.policyId).toBe("repo-edit");
  });

  test("verify policy exposes shell plus read tools without write roots", async () => {
    const store = await tempStore();
    const agent = await createAgent(store);
    expect(builtinPolicies.verify.description).toContain("validation/check commands with shell plus read-only repository tools");
    const result = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "policy-agent", task: "Validate safely", policy: "verify", target: "new" }));
    const final = JSON.parse(result.finalResponse!);
    expect(final.toolNames).toEqual(["bash", "find", "grep", "ls", "read"]);
    expect(final.toolNames).not.toContain("edit");
    expect(final.toolNames).not.toContain("write");
    const manifest = await manifestFor(result);
    expect(manifest.availableTools).toEqual(manifestTools("bash", "find", "grep", "ls", "read"));
    expect(manifest.policyId).toBe("verify");
    expect((manifest.policyEnforcementSnapshot as any).filesystem).toMatchObject({ readRoots: [agent.cwd], writeRoots: [] });
  });

  test("no-tools policy passes an empty tool list to Pi SDK config", async () => {
    const store = await tempStore();
    await createAgent(store);
    const result = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "policy-agent", task: "No tools", policy: "no-tools", target: "new" }));
    expect(JSON.parse(result.finalResponse!).toolNames).toEqual([]);
    expect((await manifestFor(result)).availableTools).toEqual([PAM_FINAL_OUTPUT_TOOL]);
  });

  test("compiled EffectivePolicy exposes enforcement snapshot and runtime guard metadata", async () => {
    const store = await tempStore();
    const agent = await createAgent(store);
    const effective = await compileEffectivePolicy(store, { agent: "policy-agent", task: "Inspect", policy: "read-only" }, agent);
    expect(effective.policyId).toBe("read-only");
    expect(effective.availableTools).toEqual(["find", "grep", "ls", "read"]);
    expect(effective.enforcedTools).toMatchObject({ mode: "allowlist", availableTools: ["find", "grep", "ls", "read"], readOnly: true });
    expect(effective.filesystem).toMatchObject({ readRoots: [agent.cwd], writeRoots: [], denyGlobs: ["**/.env", "**/secrets/**", ".env"] });
    expect((effective.manifestSnapshot as any).filesystem).toEqual(effective.filesystem);
    expect((effective.manifestSnapshot as any).enforcedTools.availableTools).toEqual(effective.availableTools);
    expect(runtimeGuardRules.map(rule => rule.ruleId)).toEqual(expect.arrayContaining(["PAM-JOBS-UNSAFE-CHILD-ACTION", "PAM-TOOL-RECURSIVE-ORCHESTRATION", "PAM-TOOL-BASH-RM-RF", "PAM-TOOL-SECRET-FILE"]));
    expect((effective.manifestSnapshot as any).runtimeGuards.map((guard: any) => guard.ruleId)).toEqual(expect.arrayContaining(["PAM-JOBS-UNSAFE-CHILD-ACTION", "PAM-TOOL-RECURSIVE-ORCHESTRATION"]));
    expect(evaluateToolPolicy({ toolName: "pam_run", input: {} }, effective).ruleId).toBe("PAM-TOOL-RECURSIVE-ORCHESTRATION");
    expect(evaluateToolPolicy({ toolName: "pam_jobs", input: { action: "list" } }, effective).allowed).toBe(true);
    expect(evaluateToolPolicy({ toolName: "pam_jobs", input: { action: "cancel", id: "bg-1" } }, effective).ruleId).toBe("PAM-JOBS-UNSAFE-CHILD-ACTION");
    expect(evaluateToolPolicy({ toolName: "bash", input: { command: "rm -rf /" } }, effective).allowed).toBe(false);
    expect(evaluateToolPolicy({ toolName: "write", input: { path: ".env" } }, effective).ruleId).toBe("PAM-FS-DENY-GLOB");
    expect(evaluateToolPolicy({ toolName: "read", input: { path: resolve(agent.cwd, "../outside.txt") } }, effective).ruleId).toBe("PAM-FS-READ-ROOT");
    expect(evaluateToolPolicy({ toolName: "bash", input: { command: "rm -rf /" } }, { ...effective, runtimeGuards: [] })).toMatchObject({ allowed: false, ruleId: "PAM-FS-WRITE-ROOT" });
  });


  test("filesystem gates block deny globs and writes outside roots", async () => {
    const store = await tempStore();
    const agent = await createAgent(store);
    const effective = await compileEffectivePolicy(store, { agent: "policy-agent", task: "Edit", policy: "repo-edit" }, agent);
    expect(effective.filesystem?.readRoots).toEqual([agent.cwd]);
    expect(effective.filesystem?.writeRoots).toEqual([agent.cwd]);
    expect(evaluateToolPolicy({ toolName: "edit", input: { path: join(agent.cwd, "secrets/token.txt") } }, effective)).toMatchObject({ allowed: false, ruleId: "PAM-FS-DENY-GLOB" });
    expect(evaluateToolPolicy({ toolName: "write", input: { path: resolve(agent.cwd, "../outside.txt") } }, effective)).toMatchObject({ allowed: false, ruleId: "PAM-FS-WRITE-ROOT" });
    expect(evaluateToolPolicy({ toolName: "write", input: { path: join(agent.cwd, "src/ok.txt") } }, effective).allowed).toBe(true);
  });

  test("verify policy blocks obvious bash writes when paths are extractable", async () => {
    const store = await tempStore();
    const agent = await createAgent(store);
    const effective = await compileEffectivePolicy(store, { agent: "policy-agent", task: "Validate", policy: "verify" }, agent);
    expect(effective.filesystem?.writeRoots).toEqual([]);
    for (const command of ["touch out.txt", "mkdir -p dist", "rm generated.txt", "cp package.json package.copy.json", "mv old.txt new.txt", "echo ok > out.txt", "echo ok >> logs/out.txt"]) {
      expect(evaluateToolPolicy({ toolName: "bash", input: { command } }, effective)).toMatchObject({ allowed: false, ruleId: "PAM-FS-WRITE-ROOT" });
    }
    expect(evaluateToolPolicy({ toolName: "bash", input: { command: "bun run test" } }, effective)).toMatchObject({ allowed: true });
  });

  test("recursive orchestration tools are denied by default and fail closed when explicitly allowed", async () => {
    const store = await tempStore();
    const agent = await createAgent(store);
    const normal = await compileEffectivePolicy(store, { agent: "policy-agent", task: "Normal", policy: "full-local" }, agent);
    expect(normal.availableTools).not.toContain("pam_run");
    expect(normal.availableTools).not.toContain("workflow");
    expect(evaluateToolPolicy({ toolName: "pam_jobs", input: { action: "list" } }).allowed).toBe(true);
    expect(evaluateToolPolicy({ toolName: "pam_jobs", input: { action: "show", id: "bg-1" } }).allowed).toBe(true);
    expect(evaluateToolPolicy({ toolName: "pam_jobs", input: { action: "cancel", id: "bg-1" } })).toMatchObject({ allowed: false, ruleId: "PAM-JOBS-UNSAFE-CHILD-ACTION" });
    const recursive = definePolicy({ id: "recursive-child", tools: { allow: ["read", "workflow"] } });
    const state = await store.load();
    state.typedRegistry!.policies[recursive.id] = { id: recursive.id, sourcePath: "test", sourceHash: "test", trustOrigin: "human-authored", policyHash: sha256Text(JSON.stringify(recursive)), updatedAt: new Date().toISOString(), definition: recursive } satisfies TypedPolicyRecord;
    await store.save(state);
    await expect(compileEffectivePolicy(store, { agent: "policy-agent", task: "No recurse", policy: "recursive-child" }, agent)).rejects.toThrow("recursive orchestration");
  });

  test("policy prompt limits produce durable blocked records", async () => {
    const store = await tempStore();
    await createAgent(store);
    const policy = definePolicy({ id: "tiny-prompt", tools: { allow: ["read"] }, limits: { maxPromptBytes: 8 } });
    const state = await store.load();
    state.typedRegistry!.policies[policy.id] = { id: policy.id, description: policy.description, sourcePath: "test", sourceHash: "test", trustOrigin: "human-authored", policyHash: sha256Text(JSON.stringify(policy)), updatedAt: new Date().toISOString(), definition: policy } satisfies TypedPolicyRecord;
    await store.save(state);

    const result = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "policy-agent", task: "This prompt is definitely too long", policy: "tiny-prompt", target: "new" }));
    expect(result.status).toBe("blocked");
    expect(result.redactedLogs.stderrExcerpt).toContain("maxPromptBytes");
    const finalState = await store.load();
    expect(finalState.tasks[result.taskId].status).toBe("blocked");
    expect(finalState.runs[result.runId].status).toBe("blocked");
    expect((await manifestFor(result)).policyId).toBe("tiny-prompt");
  });

  test("orchestration policy allowlist blocks undeclared target agents", async () => {
    const store = await tempStore();
    await createAgent(store, "repo-scout");
    await createAgent(store, "worker");
    const policy = definePolicy({ id: "scout-only", tools: { allow: ["read"] }, orchestration: { allowedAgents: ["repo-scout"] } });
    const state = await store.load();
    state.typedRegistry!.policies[policy.id] = { id: policy.id, description: policy.description, sourcePath: "test", sourceHash: "test", trustOrigin: "human-authored", policyHash: sha256Text(JSON.stringify(policy)), updatedAt: new Date().toISOString(), definition: policy } satisfies TypedPolicyRecord;
    await store.save(state);

    const scout = await withFakeSdk(() => callAgentService(serviceContext(store), { agent: "repo-scout", task: "allowed", policy: "scout-only" }));
    expect(scout.status).toBe("succeeded");
    expect(scout.target).toBe("new");
    await expect(callAgentService(serviceContext(store), { agent: "worker", task: "blocked", policy: "scout-only" })).rejects.toThrow("does not allow invoking agent worker");
  });
});
