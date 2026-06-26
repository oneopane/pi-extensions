import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceContext } from "../src/services/context";
import { getPamStore } from "../src/registerSupport";
import { registerOpsTools } from "../src/registerOpsTools";
import { MeshStore, now } from "../src/store";
import { MeshStoreExecutionLog } from "../src/kernel";
import { getPamArgumentCompletions, getPamCompletionCache, refreshPamCompletionCache } from "../src/ui/completions";
import { tempDurableStore } from "./helpers";

async function tempStore() {
  const { store } = await tempDurableStore("pam-completions-test-");
  return store;
}

describe("PAM UI completions", () => {
  test("completes subcommands, object refs, browse types, and run agents from cache", async () => {
    const store = await tempStore();
    const at = now();
    await store.update("seed.completions", state => {
      state.runs["run-1"] = { runId: "run-1", status: "failed", rootTaskIds: ["task-1"], createdAt: at, updatedAt: at };
      state.tasks["task-1"] = { taskId: "task-1", runId: "run-1", agentId: "docs-writer", prompt: "write", status: "queued", depth: 0, remainingDepth: 1, createdAt: at, updatedAt: at };
      state.invocations ??= {};
      state.invocations["inv-1"] = { invocationId: "inv-1", runId: "run-1", targetAgentId: "docs-writer", status: "failed", createdAt: at, updatedAt: at, session: { sessionId: "inv-1", bindingStatus: "missing", interactable: false }, manifestRef: { path: "/tmp/inv-1.json", sha256: "sha" } };
      state.agents["durable-agent"] = { agentId: "durable-agent", role: "durable", status: "enabled", session: { sessionId: "durable-agent", bindingStatus: "missing", interactable: false }, cwd: store.cwd, maxDepth: 1, remainingDepth: 1, createdAt: at, updatedAt: at };
      state.artifacts["artifact-1"] = { artifactId: "artifact-1", path: "artifact.json", artifactType: "testArtifact" };
      state.typedRegistry = { agents: { "docs-writer": { id: "docs-writer", kind: "agent", description: "Write docs", currentRevisionId: "rev-docs", status: "active", trustOrigin: "human-authored", sourceHash: "hash", inputSchema: {}, outputSchema: {} } }, prompts: {}, policies: {} };
    });

    await mkdir(store.invocationManifestsDir, { recursive: true });
    await writeFile(join(store.invocationManifestsDir, "orphan-inv.json"), `{}\n`);
    const log = new MeshStoreExecutionLog(store);
    await log.append("pam.program_run.started", { programRunId: "program-1", programId: "std.ralph.loop" }, { eventId: "evt-program", causality: { programRunId: "program-1" } });
    await log.append("pam.flow.node_started", { programRunId: "program-1", nodeRunId: "node-1", nodeId: "iteration:0", nodeType: "std.ralph.iteration" }, { eventId: "evt-node", causality: { programRunId: "program-1", nodeRunId: "node-1" } });
    await log.append("pam.checkpoint.created", { programRunId: "program-1", nodeRunId: "node-1", checkpointId: "checkpoint-1" }, { eventId: "evt-checkpoint", causality: { programRunId: "program-1", nodeRunId: "node-1" } });
    await log.append("pam.program_run.started", { programRunId: "loop-run-1", programId: "std.loop" }, { eventId: "evt-loop-program", timestamp: "2026-01-01T00:00:00.000Z", causality: { programRunId: "loop-run-1" } });
    await log.append("pam.flow.node_started", { programRunId: "loop-run-1", nodeRunId: "loop-node-1", nodeId: "loop:0", nodeType: "loop.iteration" }, { eventId: "evt-loop-node", timestamp: "2026-01-01T00:00:01.000Z", causality: { programRunId: "loop-run-1", nodeRunId: "loop-node-1" } });
    await log.append("pam.loop.iteration_started", { programRunId: "loop-run-1", nodeRunId: "loop-node-1", nodeId: "loop:0", iteration: 0, maxIterations: 4 }, { eventId: "evt-loop-start", timestamp: "2026-01-01T00:00:02.000Z", causality: { programRunId: "loop-run-1", nodeRunId: "loop-node-1" } });
    await log.append("pam.loop.iteration_completed", { programRunId: "loop-run-1", nodeRunId: "loop-node-1", nodeId: "loop:0", iteration: 0, status: "succeeded", loopKind: "pamLoop", summary: "loop work" }, { eventId: "evt-loop-complete", timestamp: "2026-01-01T00:00:03.000Z", causality: { programRunId: "loop-run-1", nodeRunId: "loop-node-1" } });
    await refreshPamCompletionCache(serviceContext(store));

    expect(getPamArgumentCompletions("att")?.some(item => item.value === "attention")).toBe(true);
    expect(getPamArgumentCompletions("mon")?.some(item => item.value === "monitor")).toBe(true);
    expect(getPamArgumentCompletions("di")?.some(item => item.value === "diff")).toBe(true);
    expect(getPamArgumentCompletions("br")?.some(item => item.value === "browse")).toBe(true);
    expect(getPamArgumentCompletions("inspect r")?.some(item => item.value === "inspect run:run-1")).toBe(true);
    expect(getPamArgumentCompletions("manifest i")?.some(item => item.value === "manifest inv-1")).toBe(true);
    expect(getPamArgumentCompletions("manifest o")?.some(item => item.value === "manifest orphan-inv")).toBe(true);
    expect(getPamArgumentCompletions("diff o")?.some(item => item.value === "diff manifest:orphan-inv")).toBe(true);
    expect(getPamArgumentCompletions("browse a")?.some(item => item.value === "browse agent")).toBe(true);
    expect(getPamArgumentCompletions("browse p")?.some(item => item.value === "browse program")).toBe(true);
    expect(getPamArgumentCompletions("browse p")?.some(item => item.value === "browse programRun")).toBe(true);
    expect(getPamArgumentCompletions("inspect policy:r")?.some(item => item.value === "inspect policy:read-only")).toBe(true);
    expect(getPamArgumentCompletions("inspect program")?.some(item => item.value === "inspect programRun:program-1")).toBe(true);
    expect(getPamArgumentCompletions("timeline node")?.some(item => item.value === "timeline nodeRun:node-1")).toBe(true);
    expect(getPamArgumentCompletions("lineage checkpoint")?.some(item => item.value === "lineage checkpoint:checkpoint-1")).toBe(true);
    expect(getPamArgumentCompletions("run p")?.some(item => item.value === "run program")).toBe(true);
    expect(getPamArgumentCompletions("run program std")?.some(item => item.value === "run program std.ralph.loop")).toBe(true);
    expect(getPamArgumentCompletions("run d")?.some(item => item.value === "run docs-writer")).toBe(true);
    expect(getPamArgumentCompletions("run show ")?.some(item => item.value === "run show run-1")).toBe(true);
    expect(getPamArgumentCompletions("registry programs ")?.some(item => item.value === "registry programs std.ralph.loop")).toBe(true);
    expect(getPamArgumentCompletions("registry show ")?.some(item => item.value === "registry show agent")).toBe(true);
    expect(getPamArgumentCompletions("registry show program ")?.some(item => item.value === "registry show program std.ralph.loop")).toBe(true);
    expect(getPamArgumentCompletions("registry show agent ")?.some(item => item.value === "registry show agent docs-writer")).toBe(true);
    expect(getPamArgumentCompletions("policy explain r")?.some(item => item.value === "policy explain run:run-1")).toBe(true);
    expect(getPamArgumentCompletions("artifact excerpt --")?.some(item => item.value === "artifact excerpt --max-bytes")).toBe(true);
    expect(getPamArgumentCompletions("artifact excerpt --id ")?.some(item => item.value === "artifact excerpt --id artifact-1")).toBe(true);
    expect(getPamArgumentCompletions("fb annotate --")?.some(item => item.value === "fb annotate --severity")).toBe(true);
    expect(getPamArgumentCompletions("fb annotate --severity ")?.some(item => item.value === "fb annotate --severity warn")).toBe(true);
    expect(getPamArgumentCompletions("fb annotate --task ")?.some(item => item.value === "fb annotate --task task-1")).toBe(true);
    expect(getPamArgumentCompletions("annotate --agent ")?.some(item => item.value === "annotate --agent docs-writer")).toBe(true);
    expect(getPamArgumentCompletions("improve ")?.some(item => item.value === "improve decision")).toBe(true);
    expect(getPamArgumentCompletions("protocol oracle --kind ")?.some(item => item.value === "protocol oracle --kind governance")).toBe(true);
    expect(getPamArgumentCompletions("session-find --")?.some(item => item.value === "session-find --query")).toBe(true);
    expect(getPamArgumentCompletions("help fb ")?.some(item => item.value === "help fb iteration")).toBe(true);
    expect(getPamArgumentCompletions("help registry show ")?.some(item => item.value === "help registry show policy")).toBe(true);
    expect(getPamArgumentCompletions("audit run ")?.some(item => item.value === "audit run --run")).toBe(true);
    expect(getPamArgumentCompletions("audit run --run ")?.some(item => item.value === "audit run --run run-1")).toBe(true);
    expect(getPamArgumentCompletions("interrupt --mode ")?.some(item => item.value === "interrupt --mode hard")).toBe(true);
    expect(getPamArgumentCompletions("resume run")?.some(item => item.value === "resume run:run-1")).toBe(true);
    expect(getPamArgumentCompletions("latest ")?.some(item => item.value === "latest manifest")).toBe(true);
    expect(getPamArgumentCompletions("inbox ")?.some(item => item.value === "inbox read")).toBe(true);
    expect(getPamArgumentCompletions("dispatch --task ")?.some(item => item.value === "dispatch --task task-1")).toBe(true);
    expect(getPamArgumentCompletions("schema --")?.some(item => item.value === "schema --definition")).toBe(true);
    expect(getPamArgumentCompletions("loop ")?.some(item => item.value === "loop watch")).toBe(true);
    const loopWatch = getPamArgumentCompletions("loop watch ");
    expect(loopWatch?.[0]?.value).toBe("loop watch programRun:loop-run-1");
    expect(loopWatch?.[0]?.description).toContain("running · 1/4");
    expect(getPamArgumentCompletions("help loop ")?.some(item => item.value === "help loop watch")).toBe(true);
    expect(getPamArgumentCompletions("scratchpad ")?.some(item => item.value === "scratchpad preview")).toBe(true);
    expect(getPamArgumentCompletions("scratchpad run --")?.some(item => item.value === "scratchpad run --source-file")).toBe(true);
    expect(getPamArgumentCompletions("scratchpad run --policy ")?.some(item => item.value === "scratchpad run --policy read-only")).toBe(true);
    expect(getPamArgumentCompletions("scratchpad show ")?.some(item => item.value === "scratchpad show program-1")).toBe(true);
    expect(getPamArgumentCompletions("help scratchpad ")?.some(item => item.value === "help scratchpad run")).toBe(true);
  });

  test("mutation tools refresh completion cache after artifact changes", async () => {
    const root = await mkdtemp(join(tmpdir(), "pam-completion-mutation-test-"));
    const previousStoreDir = process.env.PAM_STORE_DIR;
    process.env.PAM_STORE_DIR = join(root, "store");
    try {
      const store = getPamStore(process.env.PAM_STORE_DIR, root);
      await store.init();
      await refreshPamCompletionCache(serviceContext(store));
      expect(getPamCompletionCache().refs.some(entry => entry.value === "artifact:artifact-refresh")).toBe(false);

      const tools: Record<string, any> = {};
      registerOpsTools({ registerTool(tool: any) { tools[tool.name] = tool; } } as any);
      await tools.pam_artifact.execute("tool-1", { action: "link", path: "artifact.json", artifactId: "artifact-refresh" });

      expect(getPamCompletionCache().refs.some(entry => entry.value === "artifact:artifact-refresh")).toBe(true);
      expect(getPamArgumentCompletions("inspect artifact")?.some(item => item.value === "inspect artifact:artifact-refresh")).toBe(true);
    } finally {
      if (previousStoreDir === undefined) delete process.env.PAM_STORE_DIR;
      else process.env.PAM_STORE_DIR = previousStoreDir;
    }
  });
});
