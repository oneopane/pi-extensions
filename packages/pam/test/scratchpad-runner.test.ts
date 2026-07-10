import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MeshStoreExecutionLog } from "../src/kernel";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { reloadRegistry } from "../src/registry";
import { serviceContext } from "../src/services";
import { runPamScratchpad } from "../src/scratchpad";

const sdkUrl = pathToFileURL(join(import.meta.dir, "..", "src", "sdk.ts")).href;
const oldFake = process.env.PAM_FAKE_SDK_DISPATCH;
const oldOutput = process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON;

beforeEach(() => {
  process.env.PAM_FAKE_SDK_DISPATCH = "1";
  process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = JSON.stringify({ summary: "ok" });
});

afterEach(() => {
  oldFake === undefined ? delete process.env.PAM_FAKE_SDK_DISPATCH : process.env.PAM_FAKE_SDK_DISPATCH = oldFake;
  oldOutput === undefined ? delete process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON : process.env.PAM_FAKE_STRUCTURED_OUTPUT_JSON = oldOutput;
});

async function ctx(agentIds = ["agent-a", "agent-b"]) {
  const root = await mkdtemp(join(tmpdir(), "pam-scratchpad-runner-test-"));
  const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root));
  await store.init();
  const dir = join(root, ".pi", "pam", "agents");
  await mkdir(dir, { recursive: true });
  for (const id of agentIds) await writeFile(join(dir, `${id}.ts`), `import { defineAgent, prompt, z } from ${JSON.stringify(sdkUrl)};\nexport default defineAgent({ id: ${JSON.stringify(id)}, description: "Runner", input: z.object({ task: z.string() }), output: z.object({ summary: z.string() }), defaults: { policy: "read-only" }, system: prompt.text("x"), task: ctx => ctx.input.task });`);
  await reloadRegistry(store, { cwd: root });
  return serviceContext(store);
}

async function terminalEvents(store: MeshStore, programRunId: string) {
  const events = await new MeshStoreExecutionLog(store).read({ programRunId });
  return events.filter(event => ["pam.program_run.completed", "pam.program_run.failed", "pam.program_run.cancelled"].includes(event.eventType));
}

function git(cwd: string, args: string[]) {
  return spawnSync("git", args, { cwd, encoding: "utf8", shell: false, timeout: 2_000, maxBuffer: 64 * 1024 });
}

async function initGitBaseline(root: string): Promise<void> {
  const init = git(root, ["init"]);
  if (init.status !== 0) throw new Error(`git init failed: ${init.stderr || init.stdout}`);
  git(root, ["config", "user.email", "pam@example.invalid"]);
  git(root, ["config", "user.name", "PAM Test"]);
  git(root, ["add", "."]);
  const commit = git(root, ["commit", "-m", "baseline"]);
  if (commit.status !== 0) throw new Error(`git commit failed: ${commit.stderr || commit.stdout}`);
}

describe("scratchpad runner", () => {
  test("runs agents, records phase/log/evidence observations, and emits one terminal ProgramRun", async () => {
    const c = await ctx();
    const source = `export default async function run(ctx) {
      await ctx.phase("start", { safe: true });
      const first = await ctx.agent("agent-a", { task: ctx.input.task }, { label: "first" });
      const second = await ctx.agent("agent-b", { task: "second" });
      await ctx.log("after agents");
      const evidenceRef = await ctx.evidence({ summary: "linked evidence", refs: ["artifact:summary"], rawOutputRefs: ["artifact:raw"] });
      return { status: second.status, first: first.output, second: second.output, evidenceRef, refs: ctx.evidenceRefs() };
    }`;
    const result = await runPamScratchpad(c, source, { input: { task: "x" }, name: "runner", policy: "read-only" });
    expect(result.status).toBe("succeeded");
    expect(result.programRunId).toBeString();
    expect(result.childInvocationRefs).toHaveLength(2);
    expect(result.childInvocationRefs[0]).toMatchObject({ agentId: "agent-a", label: "first", phase: "start", policy: "read-only" });
    expect(result.childInvocationRefs[1]).toMatchObject({ agentId: "agent-b", phase: "start", policy: "read-only" });
    expect(result.phases.map(p => p.title)).toEqual(["start"]);
    expect(result.logs.map(l => l.message)).toEqual(["after agents"]);
    expect(result.observationRefs.length).toBeGreaterThanOrEqual(5);
    expect(result.evidenceRefs).toContain("artifact:summary");
    expect(result.evidenceRefs).toContain("artifact:raw");
    const terminals = await terminalEvents(c.store, result.programRunId!);
    expect(terminals).toHaveLength(1);
    expect(terminals[0].eventType).toBe("pam.program_run.completed");
  });

  test("records and stores child worktree scope snapshots", async () => {
    const c = await ctx(["agent-a"]);
    await initGitBaseline(c.store.cwd);
    const source = `export default async function run(ctx) {
      const result = await ctx.agent("agent-a", { task: "x" }, { label: "tracked" });
      return { status: result.status, result: result.output };
    }`;

    const result = await runPamScratchpad(c, source, { policy: "read-only" });
    expect(result.status).toBe("succeeded");
    const scope = result.childInvocationRefs[0]?.worktreeScope;
    expect(scope).toBeDefined();
    expect(scope?.before.vcs).toBe("git");
    expect(scope?.after.vcs).toBe("git");
    expect(typeof scope?.dirtyBefore).toBe("boolean");
    expect(typeof scope?.dirtyAfter).toBe("boolean");

    const stored = JSON.parse(await readFile(result.resultRef!, "utf8"));
    expect(stored.childInvocationRefs[0].worktreeScope).toMatchObject({ dirtyBefore: scope?.dirtyBefore, dirtyAfter: scope?.dirtyAfter });
  });

  test("resolves top-level, per-agent, and inline modes to child policies", async () => {
    const c = await ctx(["agent-a", "agent-b"]);
    const source = `export default async function run(ctx) {
      await ctx.defineAgent("scout", { instructions: "Scout in write mode.", mode: "write" });
      const inherited = await ctx.agent("agent-a", { task: "default" }, { label: "inherited" });
      const verified = await ctx.agent("agent-b", { task: "verify" }, { mode: "verify", label: "verified" });
      const explicit = await ctx.agent("agent-a", { task: "explicit" }, { policy: "read-only", mode: "write", label: "explicit" });
      const inline = await ctx.agent("scout", { task: "inline" }, { label: "inline" });
      return { status: inline.status, inherited: inherited.output, verified: verified.output, explicit: explicit.output, inline: inline.output };
    }`;
    const result = await runPamScratchpad(c, source, { mode: "write" });
    expect(result.status).toBe("succeeded");
    expect(result.preview.policies).toEqual(["repo-edit", "verify", "read-only"]);
    expect(result.inlineAgentRefs).toMatchObject([{ localId: "scout", policy: "repo-edit" }]);
    expect(result.childInvocationRefs.map(ref => ({ agentId: ref.agentId, label: ref.label, policy: ref.policy }))).toEqual([
      { agentId: "agent-a", label: "inherited", policy: "repo-edit" },
      { agentId: "agent-b", label: "verified", policy: "verify" },
      { agentId: "agent-a", label: "explicit", policy: "read-only" },
      { agentId: "scout", label: "inline", policy: "repo-edit" }
    ]);
  });

  test("records successful multi-phase lifecycle status", async () => {
    const c = await ctx();
    const progress: any[] = [];
    const source = `export default async function run(ctx) {
      await ctx.phase("one", { order: 1 });
      await ctx.log("during one");
      await ctx.phase("two", { order: 2 });
      return { status: "succeeded", ok: true };
    }`;
    const result = await runPamScratchpad(c, source, { onProgress: event => { progress.push(event); } });
    expect(result.status).toBe("succeeded");
    expect(result.phases.map(phase => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "one", status: "succeeded" },
      { title: "two", status: "succeeded" }
    ]);
    const stored = JSON.parse(await readFile(result.resultRef!, "utf8"));
    expect(stored.phases.map((phase: any) => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "one", status: "succeeded" },
      { title: "two", status: "succeeded" }
    ]);
    const finalProgress = progress.find(event => event.final);
    expect(finalProgress?.phases.map((phase: any) => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "one", status: "succeeded" },
      { title: "two", status: "succeeded" }
    ]);
  });

  test("marks failed final phase with terminal status", async () => {
    const c = await ctx();
    const progress: any[] = [];
    const source = `export default async function run(ctx) {
      await ctx.phase("setup");
      await ctx.phase("final");
      return { status: "failed", error: { message: "boom" } };
    }`;
    const result = await runPamScratchpad(c, source, { onProgress: event => { progress.push(event); } });
    expect(result.status).toBe("failed");
    expect(result.phases.map(phase => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "setup", status: "succeeded" },
      { title: "final", status: "failed" }
    ]);
    const stored = JSON.parse(await readFile(result.resultRef!, "utf8"));
    expect(stored.phases.map((phase: any) => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "setup", status: "succeeded" },
      { title: "final", status: "failed" }
    ]);
    const finalProgress = progress.find(event => event.final);
    expect(finalProgress?.phases.map((phase: any) => ({ title: phase.title, status: phase.status }))).toEqual([
      { title: "setup", status: "succeeded" },
      { title: "final", status: "failed" }
    ]);
  });

  test("warns on full child result handoff and supports ctx.outputOnly", async () => {
    const c = await ctx();
    const source = `export default async function run(ctx) {
      const first = await ctx.agent("agent-a", { task: "x" }, { label: "first" });
      const unsafe = await ctx.agent("agent-b", { task: "review", first }, { label: "unsafe" });
      const safeInput = ctx.outputOnly(first);
      const safe = await ctx.agent("agent-b", { task: "safe", first: safeInput }, { label: "safe" });
      return { status: safe.status, safeInput, unsafe: unsafe.output, safe: safe.output };
    }`;
    const result = await runPamScratchpad(c, source, { policy: "read-only" });
    expect(result.status).toBe("succeeded");
    expect((result.output as any).safeInput).toEqual({ summary: "ok" });
    const events = await new MeshStoreExecutionLog(c.store).read({ programRunId: result.programRunId! });
    const warningEvents = events.filter(event => event.eventType === "pam.observation.created" && String((event.payload as any).summary ?? "").includes("full child result"));
    expect(warningEvents).toHaveLength(1);
  });

  test("defines inline scratchpad agents and calls them through PAM runtime", async () => {
    const c = await ctx([]);
    const source = `export default async function run(ctx) {
      await ctx.defineAgent("scout", { instructions: "You are a careful read-only scout.", policy: "read-only" });
      const first = await ctx.agent("scout", { task: "inspect" }, { label: "defined" });
      const second = await ctx.agent({ id: "reviewer", instructions: "Review the scout result.", policy: "read-only", outputSchema: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } }, { task: "review" }, { label: "inline" });
      return { status: second.status, first: first.output, second: second.output };
    }`;
    const result = await runPamScratchpad(c, source);
    expect(result.status).toBe("succeeded");
    expect(result.inlineAgentRefs.map(ref => ref.localId)).toEqual(["scout", "reviewer"]);
    expect(result.inlineAgentRefs.every(ref => ref.agentId.startsWith("pam-scratchpad-inline-"))).toBe(true);
    expect(result.childInvocationRefs.map(ref => ref.agentId)).toEqual(["scout", "reviewer"]);
    expect((result.output as any).second.summary).toEqual("ok");
    expect(result.evidenceRefs.some(ref => ref.startsWith("agent:pam-scratchpad-inline-"))).toBe(true);
    expect(await terminalEvents(c.store, result.programRunId!)).toHaveLength(1);
  });

  test("runs builder records through ctx.parallel", async () => {
    const c = await ctx();
    const source = `export default async function run(ctx) {
      return await ctx.parallel({
        a: ctx.agent("agent-a", { task: "a" }),
        b: ctx.agent("agent-b", { task: "b" })
      }, { maxConcurrency: 2 });
    }`;
    const result = await runPamScratchpad(c, source);
    expect(result.status).toBe("succeeded");
    expect((result.output as any).status).toBe("succeeded");
    expect(result.childInvocationRefs).toHaveLength(2);
    expect(await terminalEvents(c.store, result.programRunId!)).toHaveLength(1);
  });

  test("pipeline item failures record observations and return null without aborting", async () => {
    const c = await ctx(["agent-a"]);
    const source = `export default async function run(ctx) {
      return await ctx.pipeline([{ task: "ok" }, { task: "bad" }], item => {
        if (item.task === "bad") throw "bad item";
        return ctx.agent("agent-a", { task: item.task });
      });
    }`;
    const result = await runPamScratchpad(c, source);
    expect(result.status).toBe("succeeded");
    expect(Array.isArray(result.output)).toBe(true);
    expect((result.output as any[])[1]).toBeNull();
    expect(result.childInvocationRefs).toHaveLength(1);
    expect(result.observationRefs.length).toBeGreaterThanOrEqual(2);
  });

  test("validation failure and missing agents do not create ProgramRuns", async () => {
    const c = await ctx(["agent-a"]);
    const invalid = await runPamScratchpad(c, `import fs from "fs"; export default async function run(ctx){ await ctx.log("no"); return 1; }`);
    expect(invalid.status).toBe("failed");
    expect(invalid.programRunId).toBeUndefined();

    const missing = await runPamScratchpad(c, `export default async function run(ctx){ return await ctx.agent("missing-agent", { task: "x" }); }`);
    expect(missing.status).toBe("failed");
    expect(missing.programRunId).toBeUndefined();

    const events = await new MeshStoreExecutionLog(c.store).read({ eventTypes: ["pam.program_run.started"] });
    expect(events).toHaveLength(0);
  });

  test("agent timeouts lower to one failed terminal ProgramRun", async () => {
    const c = await ctx(["agent-a"]);
    const source = `export default async function run(ctx){ return await ctx.agent("agent-a", { task: "slow" }, { timeoutMs: 1 }); }`;
    const result = await runPamScratchpad(c, source);
    expect(result.status).toBe("timeout");
    const terminals = await terminalEvents(c.store, result.programRunId!);
    expect(terminals).toHaveLength(1);
    expect(terminals[0].eventType).toBe("pam.program_run.failed");
    expect((terminals[0].payload as any).status).toBe("timeout");
  });

  test("preview hash mismatch blocks before execution", async () => {
    const c = await ctx(["agent-a"]);
    const result = await runPamScratchpad(c, `export default async function run(ctx){ return await ctx.agent("agent-a", { task: "x" }); }`, { previewHash: "wrong" });
    expect(result.status).toBe("blocked");
    expect(result.programRunId).toBeUndefined();
  });
});
