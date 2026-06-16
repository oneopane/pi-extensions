import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { hashLoopAction, LoopStore } from "../src/loop-store.js";
import type { AgentLoopAction, LoopStorePaths } from "../src/loop-types.js";
import { safeKey, sha256Json } from "../src/stable-json.js";

interface TestState {
  status: "pending" | "done";
  count: number;
}

const stateSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["pending", "done"] },
    count: { type: "integer", minimum: 0 },
  },
  required: ["status", "count"],
  additionalProperties: false,
};

const initialState: TestState = { status: "pending", count: 0 };

async function tempRoot(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "pdw-loop-store-"));
}

function fixedClock(): () => string {
  let tick = 0;
  return () => `2026-06-11T00:00:${String(tick++).padStart(2, "0")}.000Z`;
}

function loadOptions(
  root: string,
  overrides: Partial<Parameters<typeof LoopStore.loadOrCreate<TestState>>[0]> = {},
): Parameters<typeof LoopStore.loadOrCreate<TestState>>[0] {
  return {
    loopKey: "../Implementation Plan Loop",
    workflowName: "plan_loop",
    stateVersion: "v1",
    stateSchema,
    scriptHash: "script-hash-1",
    cwd: root,
    initialState,
    storeRoot: path.join(root, "pdw-loops"),
    now: fixedClock(),
    ...overrides,
  };
}

function extractSafeLoopKey(paths: LoopStorePaths): string {
  return path.basename(paths.loopDir);
}

test("LoopStore creates the expected durable file layout", async () => {
  const root = await tempRoot();
  const store = await LoopStore.loadOrCreate(loadOptions(root));
  const safeLoopKey = extractSafeLoopKey(store.paths);

  assert.equal(safeLoopKey, safeKey("../Implementation Plan Loop"));
  assert.doesNotMatch(safeLoopKey, /[\\/]/);
  assert.equal(store.paths.root, path.join(root, "pdw-loops"));
  assert.equal(store.manifest.loopKey, "../Implementation Plan Loop");
  assert.equal(store.manifest.safeLoopKey, safeLoopKey);
  assert.equal(store.manifest.workflowName, "plan_loop");
  assert.equal(store.manifest.stateVersion, "v1");
  assert.equal(store.manifest.stateSchemaHash, sha256Json(stateSchema));
  assert.equal(store.manifest.scriptHash, "script-hash-1");
  assert.equal(store.manifest.status, "running");
  assert.equal(store.manifest.revision, 0);
  assert.deepEqual(store.state, initialState);

  assert.deepEqual(await readJson(store.paths.manifest), store.manifest);
  assert.deepEqual(await readJson(store.paths.state), store.stateSnapshot);
  assert.equal(await readFile(store.paths.events, "utf8"), "");
});

test("LoopStore appends events, commits state, and reloads the latest snapshot", async () => {
  const root = await tempRoot();
  const options = loadOptions(root, { now: fixedClock() });
  const store = await LoopStore.loadOrCreate(options);

  const appended = await store.appendEvent({ type: "note", detail: "created" });
  assert.equal(appended.sequence, 1);
  assert.equal(appended.revision, 0);

  const snapshot = await store.commitState({ status: "done", count: 1 }, { type: "state-updated", count: 1 });
  assert.equal(snapshot.revision, 1);
  assert.deepEqual(snapshot.state, { status: "done", count: 1 });

  const events = await store.readEvents();
  assert.equal(events.length, 2);
  assert.deepEqual(
    events.map((event) => event.sequence),
    [1, 2],
  );
  assert.deepEqual(
    events.map((event) => event.revision),
    [0, 1],
  );

  const reopened = await LoopStore.loadOrCreate(loadOptions(root, { initialState: { status: "pending", count: 99 } }));
  assert.equal(reopened.manifest.revision, 1);
  assert.deepEqual(reopened.state, { status: "done", count: 1 });
  assert.deepEqual(await reopened.readEvents(), events);
});

test("LoopStore blocks resume when state version, schema hash, or persisted state is incompatible", async () => {
  const root = await tempRoot();
  const store = await LoopStore.loadOrCreate(loadOptions(root));

  await assert.rejects(
    () => LoopStore.loadOrCreate(loadOptions(root, { stateVersion: "v2" })),
    /loop state version mismatch/,
  );

  const changedSchema = {
    ...stateSchema,
    properties: {
      ...stateSchema.properties,
      extra: { type: "string" },
    },
  };
  await assert.rejects(
    () => LoopStore.loadOrCreate(loadOptions(root, { stateSchema: changedSchema })),
    /loop state schema hash mismatch/,
  );

  await writeJson(store.paths.state, {
    ...store.stateSnapshot,
    state: { status: "done", count: 1, extra: true },
  });
  await assert.rejects(
    () => LoopStore.loadOrCreate(loadOptions(root)),
    /persisted loop state does not match loop state schema: .*additional properties/,
  );
});

test("LoopStore detects action hash conflicts and persists action results", async () => {
  const root = await tempRoot();
  const store = await LoopStore.loadOrCreate(loadOptions(root));
  const action: AgentLoopAction = {
    type: "agent",
    key: "extract/plan",
    kind: "arbitrary-user-kind",
    mode: "read",
    label: "extract plan",
    prompt: "Extract the plan.",
    version: "v1",
  };

  const started = await store.writeActionStarted(action);
  assert.equal(started.status, "started");
  assert.equal(started.actionHash, hashLoopAction(action));
  assert.equal(started.safeActionKey, safeKey(action.key));
  assert.deepEqual(await store.getCompatibleActionRecord(action), started);

  const changedAction: AgentLoopAction = { ...action, prompt: "Extract a different plan." };
  await assert.rejects(() => store.getCompatibleActionRecord(changedAction), /action hash conflict/);
  await assert.rejects(() => store.writeActionStarted(changedAction), /action hash conflict/);

  const { actionRecord, resultRecord } = await store.writeActionResult(action, { ok: true, items: ["one"] });
  assert.equal(actionRecord.status, "completed");
  assert.equal(actionRecord.resultRef, `results/${safeKey(action.key)}.json`);
  assert.deepEqual(resultRecord.result, { ok: true, items: ["one"] });
  assert.deepEqual(await store.readActionResult(action.key), resultRecord);
});

test("LoopStore detects incomplete write actions across reloads", async () => {
  const root = await tempRoot();
  const store = await LoopStore.loadOrCreate(loadOptions(root));
  const writeAction: AgentLoopAction = {
    type: "agent",
    key: "apply-change",
    kind: "any-write-kind",
    mode: "write",
    prompt: "Apply a change.",
  };
  const readAction: AgentLoopAction = {
    type: "agent",
    key: "inspect-change",
    kind: "any-read-kind",
    mode: "read",
    prompt: "Inspect a change.",
  };

  await store.writeActionStarted(writeAction);
  await store.writeActionStarted(readAction);

  const reopened = await LoopStore.loadOrCreate(loadOptions(root));
  const incompleteBefore = await reopened.listIncompleteWriteActions();
  assert.deepEqual(
    incompleteBefore.map((record) => record.key),
    ["apply-change"],
  );

  await reopened.writeActionResult(writeAction, { changed: true });
  assert.deepEqual(await reopened.listIncompleteWriteActions(), []);
});

async function readJson<T = unknown>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value)}\n`, "utf8");
}
