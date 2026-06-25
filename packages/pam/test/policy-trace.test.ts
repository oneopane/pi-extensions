import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { policyTraceService } from "../src/services/policyTrace";
import { policyTraceLines } from "../src/ui/policyTraceView";
import { MeshStore, now } from "../src/store";
import type { InvocationManifest } from "../src/types";

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "pam-policy-trace-test-"));
  const store = new MeshStore(join(root, "store"), root);
  await store.init();
  return store;
}

async function seedPolicyTrace(store: MeshStore) {
  const at = now();
  const manifest: InvocationManifest = {
    invocationId: "inv-policy",
    runId: "run-policy",
    taskId: "task-policy",
    agentId: "agent-policy",
    requestedAgentId: "agent-policy",
    revisionId: "rev-policy",
    agentDefinitionHash: "agent-hash",
    renderedSystemPrompt: { path: "/missing/system.txt", sha256: "system" },
    renderedTaskPrompt: { path: "/missing/task.txt", sha256: "task" },
    promptFragmentRefs: [],
    promptFragmentHashes: {},
    availableTools: ["read", "grep"],
    toolSchemasHash: "tools",
    toolPromptSnippetsHash: "snippets",
    policyId: "policy-safe",
    policyHash: "policy-hash-1234567890",
    policyRenderedConfig: {},
    policyEnforcementSnapshot: {
      policyId: "policy-safe",
      policyHash: "policy-hash-1234567890",
      declared: { requestPolicyId: "policy-safe", typedDefaultPolicyId: "policy-safe" },
      enforcedTools: { mode: "allowlist", allowlist: ["read", "grep"], availableTools: ["read", "grep"], readOnly: true },
      filesystem: { readRoots: ["/repo"], writeRoots: [], denyGlobs: [".env", "**/.env", "**/secrets/**"] },
      runtimeGuards: [{ ruleId: "PAM-TOOL-SECRET-FILE", severity: "error", reason: "blocks .env writes" }],
      limits: { timeoutMs: 1000 }
    },
    modelConfig: { effectiveModel: "test/model" },
    modelProvider: "test",
    modelId: "model",
    inputHash: "input",
    createdAt: at
  };

  await mkdir(store.invocationManifestsDir, { recursive: true });
  await writeFile(join(store.invocationManifestsDir, "inv-policy.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await store.update("seed.policyTrace", state => {
    state.runs["run-policy"] = { runId: "run-policy", status: "blocked", rootTaskIds: ["task-policy"], createdAt: at, updatedAt: at, executionPolicy: { dispatchBackend: "sdk", policyId: "policy-safe" } };
    state.tasks["task-policy"] = { taskId: "task-policy", runId: "run-policy", agentId: "agent-policy", prompt: "do safe work", status: "blocked", depth: 0, remainingDepth: 2, createdAt: at, updatedAt: at };
    state.invocations ??= {};
    state.invocations["inv-policy"] = { invocationId: "inv-policy", runId: "run-policy", taskId: "task-policy", targetAgentId: "agent-policy", status: "blocked", createdAt: at, updatedAt: at, session: { sessionId: "s", bindingStatus: "missing", interactable: false } };
    state.typedRegistry ??= { agents: {}, prompts: {}, policies: {} };
    state.typedRegistry.agents["agent-policy"] = { id: "agent-policy", kind: "agent", description: "policy agent", currentRevisionId: "rev-policy", status: "active", trustOrigin: "human-authored", sourceHash: "agent-hash", inputSchema: {}, outputSchema: {}, defaults: { policy: "policy-safe" } };
    state.typedRegistry.policies["policy-safe"] = { id: "policy-safe", description: "safe policy", sourcePath: "policies/safe.ts", sourceHash: "source-hash", trustOrigin: "human-authored", policyHash: "policy-hash-1234567890", updatedAt: at, definition: { __pamDefinition: "policy", id: "policy-safe", description: "safe policy", tools: { allow: ["read", "grep"] }, limits: { timeoutMs: 1000 } } };
    state.gateDecisions ??= {};
    state.gateDecisions["gate-1"] = { decisionId: "gate-1", gateId: "PAM-TOOL-SECRET-FILE", status: "block", severity: "error", reason: "blocked .env write", runId: "run-policy", taskId: "task-policy", invocationId: "inv-policy", agentId: "agent-policy", evidenceRefs: ["toolCall:1"], createdAt: at, metadata: { policyId: "policy-safe", toolName: "write", evidence: { policyId: "policy-safe", ruleId: "PAM-FS-DENY-GLOB", toolName: "write", normalizedPath: "/repo/.env", matchedGlob: ".env", inputSummary: { keys: ["path"] } } } };
  });
}

describe("PAM policy trace", () => {
  test("projects declared policy, enforcement, runtime guards, gates, and manifests", async () => {
    const store = await tempStore();
    await seedPolicyTrace(store);

    const trace = await policyTraceService(serviceContext(store), { type: "invocation", id: "inv-policy" });

    expect(trace.policyId).toBe("policy-safe");
    expect(trace.policyRecord?.sourcePath).toBe("policies/safe.ts");
    expect((trace.declaredPolicy.manifestDeclared as any).requestPolicyId).toBe("policy-safe");
    expect(trace.enforcedTools.mode).toBe("allowlist");
    expect(trace.enforcedTools.availableTools).toEqual(["read", "grep"]);
    expect((trace.manifestSnapshots[0].enforcementSnapshot as any).filesystem.readRoots).toEqual(["/repo"]);
    expect(trace.runtimeGuards[0].ruleId).toBe("PAM-TOOL-SECRET-FILE");
    expect(trace.matchedGateDecisions).toHaveLength(1);
    expect(trace.manifestSnapshots[0].manifestId).toBe("inv-policy");
  });

  test("policy trace view lines include key explanation sections", async () => {
    const store = await tempStore();
    await seedPolicyTrace(store);
    const lines = policyTraceLines(await policyTraceService(serviceContext(store), { type: "policy", id: "policy-safe" }));

    expect(lines[0]).toBe("PAM Policy Trace · policy:policy-safe");
    expect(lines).toContain("Declared policy:");
    expect(lines).toContain("Enforced tools:");
    expect(lines).toContain("Runtime guards:");
    expect(lines).toContain("Matched gate decisions:");
    expect(lines).toContain("Manifest policy snapshots:");
    expect(lines.some(line => line.includes("policy=policy-safe"))).toBe(true);
  });

  test("builtin policy objects can be explained without registry state", async () => {
    const store = await tempStore();
    const trace = await policyTraceService(serviceContext(store), { type: "policy", id: "read-only" });

    expect(trace.policyId).toBe("read-only");
    expect(trace.policyRecord?.sourcePath).toBe("builtin:read-only");
    expect((trace.declaredPolicy.authoredPolicyDefinition as any).tools.allow).toContain("read");
  });
});
