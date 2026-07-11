import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WorkflowArtifactStore } from "../src/artifacts.js";

async function tempRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-artifacts-"));
}

test("WorkflowArtifactStore creates manifests, JSONL, string and JSON results", async () => {
  const root = await tempRoot();
  const store = await WorkflowArtifactStore.create({
    artifactRoot: root,
    runId: "run_artifacts_1",
    workflowName: "artifact_demo",
    workflowDescription: "Artifact demo",
    cwd: root,
    now: fixedClock(),
  });

  const first = store.reserveAgent({
    sequence: 1,
    key: "../Repo Inventory",
    label: "repo inventory",
    phase: "Scan",
    source: "direct",
    prompt: "Inspect the repo.",
    mode: "read",
    reuse: "auto",
    cacheHash: "abc123",
  });
  await store.startAgent(first, "Inspect the repo.", { cache: { policy: "auto", status: "miss", hash: "abc123" } });
  await store.appendAgentSessionEvent(first, { at: 1, type: "text_delta", text: "hello" });
  await store.appendAgentSessionEvent(first, { at: 2, type: "thinking_delta", text: "secret reasoning" });
  await store.appendAgentSessionEvent(first, { at: 3, type: "tool_start", toolCallId: "tool-1", toolName: "read" });
  const completed = await store.completeAgent(first, "scan result", {
    cache: { policy: "auto", status: "stored", hash: "abc123", ref: "cache/demo/key/abc123.json" },
  });

  const second = store.reserveAgent({
    sequence: 2,
    key: "structured",
    label: "structured output",
    source: "direct",
    prompt: "Return JSON.",
  });
  await store.startAgent(second, "Return JSON.");
  const structured = await store.completeAgent(second, { ok: true, items: ["one"] });
  const workflowRef = await store.writeWorkflowResult({ ok: true });

  assert.equal(path.dirname(store.manifestPath), store.runDir);
  assert.match(completed.resultRef ?? "", /result\.md$/);
  assert.match(structured.resultRef ?? "", /result\.json$/);
  assert.equal(workflowRef, "workflow-result.json");

  const refs = await store.list();
  assert.ok(refs.includes("manifest.json"));
  assert.ok(refs.includes("events.jsonl"));
  assert.ok(refs.includes(first.promptRef));
  assert.ok(refs.includes(completed.resultRef ?? ""));
  assert.ok(refs.includes(structured.resultRef ?? ""));
  assert.equal(await store.read(completed.resultRef ?? ""), "scan result");
  assert.deepEqual(JSON.parse(await store.read(structured.resultRef ?? "")), { ok: true, items: ["one"] });

  const events = await store.read(first.eventsRef);
  assert.match(events, /text_delta/);
  assert.match(events, /textOmitted/);
  assert.doesNotMatch(events, /secret reasoning/);
  assert.match(await store.read(first.toolEventsRef), /tool_start/);

  const summary = await store.summary();
  assert.equal(summary.workflowName, "artifact_demo");
  assert.equal(summary.agentCount, 2);
  assert.equal(summary.completedAgentCount, 2);
  assert.equal(summary.cachedAgentCount, 0);
  assert.equal(summary.workflowResultRef, "workflow-result.json");
  assert.equal(summary.agents[0]?.resultRef, completed.resultRef);

  const manifest = JSON.parse(await readFile(store.manifestPath, "utf8"));
  assert.equal(manifest.workflowName, "artifact_demo");
  assert.equal(manifest.agents.length, 2);
});

test("WorkflowArtifactStore rejects unsafe and unknown read refs", async () => {
  const root = await tempRoot();
  const store = await WorkflowArtifactStore.create({
    artifactRoot: root,
    runId: "run_artifacts_safe",
    workflowName: "safe_demo",
    cwd: root,
  });

  await assert.rejects(() => store.read("/tmp/manifest.json"), /absolute/);
  await assert.rejects(() => store.read("../manifest.json"), /normalized relative paths/);
  await assert.rejects(() => store.read("agents\\001\\result.md"), /backslashes/);
  await assert.rejects(() => store.read("C:manifest.json"), /colon/);
  await assert.rejects(() => store.read("agents/missing/result.md"), /unknown workflow artifact ref/);
});

test("WorkflowArtifactStore writes and validates cache records", async () => {
  const root = await tempRoot();
  const store = await WorkflowArtifactStore.create({
    artifactRoot: root,
    runId: "run_artifacts_cache",
    workflowName: "cache_demo",
    cwd: root,
  });

  const cacheHash = "a".repeat(64);

  assert.equal(await store.readCache({ workflowName: "cache_demo", agentKey: "inventory", cacheHash }), undefined);
  const written = await store.writeCache({
    workflowName: "cache_demo",
    agentKey: "inventory",
    cacheHash,
    result: { ok: true },
  });
  const read = await store.readCache({ workflowName: "cache_demo", agentKey: "inventory", cacheHash });

  assert.deepEqual(read, written);
  assert.equal(written.resultKind, "json");
  const cacheRef = store.cacheRef({ workflowName: "cache_demo", agentKey: "inventory", cacheHash });
  assert.match(cacheRef, /^cache\//);

  // Version-1 records use additive compatibility: readers validate required
  // identity fields and tolerate fields written by a newer version-1 producer.
  await writeFile(path.join(root, cacheRef), `${JSON.stringify({ ...written, futureProvenance: { version: 2 } })}\n`);
  const additive = await store.readCache({ workflowName: "cache_demo", agentKey: "inventory", cacheHash });
  assert.deepEqual((additive as any).futureProvenance, { version: 2 });
  await assert.rejects(
    () => store.readCache({ workflowName: "cache_demo", agentKey: "inventory", cacheHash: "../escape" }),
    /SHA-256 hex/,
  );
  await assert.rejects(
    () => store.writeCache({ workflowName: "cache_demo", agentKey: "inventory", cacheHash: "../escape", result: "x" }),
    /SHA-256 hex/,
  );
  assert.throws(
    () => store.cacheRef({ workflowName: "cache_demo", agentKey: "inventory", cacheHash: "../escape" }),
    /SHA-256 hex/,
  );
});

function fixedClock(): () => string {
  let tick = 0;
  return () => `2026-06-24T00:00:${String(tick++).padStart(2, "0")}.000Z`;
}
