import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshStore, sha256Text } from "../src/store";
import { callAgentService, serviceContext } from "../src/services";
import { PAM_FINAL_OUTPUT_TOOL } from "../src/structuredOutput";
import type { InvocationManifest } from "../src/types";
import { ensureTypedAgentFixture } from "./helpers";

async function readJson<T>(path: string): Promise<T> { return JSON.parse(await readFile(path, "utf8")); }
async function tempStore() { const root = await mkdtemp(join(tmpdir(), "pam-manifest-test-")); return new MeshStore(join(root, "store"), root); }

describe("invocation manifests", () => {
  test("pam_call_agent persists a complete manifest and links invocation/report records", async () => {
    const store = await tempStore();
    await ensureTypedAgentFixture(store, { agentId: "manifest-agent", role: "custom", systemPrompt: "System instructions", model: "anthropic/default", executionPolicy: { readOnly: true } });

    const result = await callAgentService(serviceContext(store), { agent: "manifest-agent", task: "Summarize manifests", context: "Extra context", mode: "dry-run", model: "anthropic/claude-test" });
    expect(result.manifestRef?.path).toBeTruthy();

    const state = await store.load();
    const invocation = state.invocations?.[result.invocationId];
    expect(invocation?.manifestRef?.path).toBe(result.manifestRef?.path);
    expect(invocation?.result).toMatchObject({ manifestRef: result.manifestRef });

    const manifestText = await readFile(result.manifestRef!.path, "utf8");
    expect(sha256Text(manifestText)).toBe(result.manifestRef!.sha256);
    const manifest = JSON.parse(manifestText) as InvocationManifest;
    expect(manifest.invocationId).toBe(result.invocationId);
    expect(manifest.runId).toBe(result.runId);
    expect(manifest.taskId).toBe(result.taskId);
    expect(manifest.agentId).toBe("manifest-agent");
    expect(manifest.revisionId).toContain("rev-");
    expect(manifest.agentDefinitionHash).toHaveLength(64);
    expect(manifest.availableTools).toEqual(["find", "grep", "ls", PAM_FINAL_OUTPUT_TOOL, "read"]);
    expect(manifest.policyId).toBe("read-only");
    expect(manifest.policyHash).toHaveLength(64);
    expect((manifest.policyEnforcementSnapshot as any).policyId).toBe("read-only");
    expect((manifest.policyEnforcementSnapshot as any).enforcedTools.availableTools).toEqual(["find", "grep", "ls", "read"]);
    expect((manifest.policyEnforcementSnapshot as any).runtimeGuards.map((rule: any) => rule.ruleId)).toEqual(expect.arrayContaining(["PAM-TOOL-BASH-RM-RF", "PAM-TOOL-SECRET-FILE"]));
    expect(manifest.policyRenderedConfig).toEqual(manifest.policyEnforcementSnapshot);
    expect(manifest.toolSchemasHash).toHaveLength(64);
    expect(manifest.toolPromptSnippetsHash).toHaveLength(64);
    expect(manifest.modelConfig).toMatchObject({ requestedModel: "anthropic/claude-test", effectiveModel: "anthropic/claude-test" });
    expect(manifest.modelProvider).toBe("anthropic");
    expect(manifest.modelId).toBe("claude-test");
    expect(manifest.inputHash).toHaveLength(64);

    const systemPrompt = await readFile(manifest.renderedSystemPrompt.path, "utf8");
    const taskPrompt = await readFile(manifest.renderedTaskPrompt.path, "utf8");
    expect(systemPrompt).toBe("System instructions");
    expect(taskPrompt).toContain("Context:\nExtra context");
    expect(taskPrompt).toContain("Summarize manifests");
    expect(sha256Text(systemPrompt)).toBe(manifest.renderedSystemPrompt.sha256);
    expect(sha256Text(taskPrompt)).toBe(manifest.renderedTaskPrompt.sha256);

    const report = await readJson<any>(result.reportPath!);
    expect(report.protocol.manifestRef).toEqual(result.manifestRef);
    expect(report.result.manifestRef).toEqual(result.manifestRef);
  });
});
