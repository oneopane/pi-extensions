import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { annotatePiSession, createPiSessionIndexStore, extractPiJsonSessionHeader, findPiSessionBySessionId, indexPiSessionFile, parsePiSessionFile, queryPiSessions, rebuildPiSessionIndex, registerJsonModeSession, registerRpcSessionState, registerSessionManager, resolvePiSessionRef, scanPiSessionRoots } from "../src/pi/session-index";

async function tempDir(name = "pi-session-index-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), name));
}

async function writeSession(file: string, input: { id: string; cwd: string; parentSession?: string; name?: string; user?: string; extraLines?: string[] }) {
  await mkdir(join(file, ".."), { recursive: true });
  const lines = [
    JSON.stringify({ type: "session", version: 3, id: input.id, timestamp: "2026-01-01T00:00:00.000Z", cwd: input.cwd, parentSession: input.parentSession }),
  ];
  if (input.user) lines.push(JSON.stringify({ type: "message", id: "u0000001", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: input.user, timestamp: 0 } }));
  if (input.name) lines.push(JSON.stringify({ type: "session_info", id: "n0000001", parentId: "u0000001", timestamp: "2026-01-01T00:00:02.000Z", name: input.name }));
  lines.push(...(input.extraLines ?? []));
  await writeFile(file, `${lines.join("\n")}\n`);
}

describe("Pi session JSONL parser", () => {
  test("reads bounded session metadata and warns on malformed lines", async () => {
    const dir = await tempDir();
    try {
      const file = join(dir, "session.jsonl");
      await writeSession(file, { id: "sess-parse", cwd: dir, parentSession: "/tmp/parent.jsonl", name: "Parser Test", user: "hello parser", extraLines: ["{not json}"] });
      const parsed = await parsePiSessionFile(file);
      expect(parsed.status).toBe("present");
      expect(parsed.header).toMatchObject({ id: "sess-parse", cwd: dir, parentSession: "/tmp/parent.jsonl" });
      expect(parsed.sessionName).toBe("Parser Test");
      expect(parsed.firstUserMessage).toBe("hello parser");
      expect(parsed.warnings.some(w => w.includes("Malformed JSONL"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("tolerates an active partial trailing line", async () => {
    const dir = await tempDir();
    try {
      const file = join(dir, "active.jsonl");
      await writeFile(file, `${JSON.stringify({ type: "session", version: 3, id: "sess-active", timestamp: "2026-01-01T00:00:00.000Z", cwd: dir })}\n{"type":"message"`);
      const parsed = await parsePiSessionFile(file);
      expect(parsed.status).toBe("present");
      expect(parsed.warnings.some(w => w.includes("partial trailing"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Pi session root scanner", () => {
  test("finds jsonl files, skips non-jsonl and symlink children, and respects maxFiles", async () => {
    const dir = await tempDir();
    try {
      const root = join(dir, "sessions");
      await mkdir(root, { recursive: true });
      const a = join(root, "a.jsonl");
      const b = join(root, "b.jsonl");
      await writeSession(a, { id: "sess-a", cwd: dir, user: "a" });
      await writeSession(b, { id: "sess-b", cwd: dir, user: "b" });
      await writeFile(join(root, "ignore.txt"), "not a session");
      await symlink(a, join(root, "a-link.jsonl"));

      const full = await scanPiSessionRoots({ roots: [{ root, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false });
      expect(full.records.map(r => r.sessionId).sort()).toEqual(["sess-a", "sess-b"]);
      expect(full.warnings.some(w => w.includes("Skipped symlink"))).toBe(true);

      const bounded = await scanPiSessionRoots({ roots: [{ root, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false, maxFiles: 1 });
      expect(bounded.records).toHaveLength(1);
      expect(bounded.warnings.some(w => w.includes("maxFiles=1"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("rejects symlink roots by default", async () => {
    const dir = await tempDir();
    try {
      const realRoot = join(dir, "real");
      await mkdir(realRoot, { recursive: true });
      await writeSession(join(realRoot, "a.jsonl"), { id: "sess-real", cwd: dir });
      const linkRoot = join(dir, "link-root");
      await symlink(realRoot, linkRoot);
      const scan = await scanPiSessionRoots({ roots: [{ root: linkRoot, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false });
      expect(scan.records).toHaveLength(0);
      expect(scan.warnings.some(w => w.includes("Refusing symlink"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("enforces allowedRoots when provided", async () => {
    const dir = await tempDir();
    try {
      const allowed = join(dir, "allowed");
      const outside = join(dir, "outside");
      await mkdir(allowed, { recursive: true });
      await mkdir(outside, { recursive: true });
      await writeSession(join(outside, "outside.jsonl"), { id: "sess-outside", cwd: dir });
      const rejected = await scanPiSessionRoots({ roots: [{ root: outside, allowMissing: false }], allowedRoots: [allowed], includeDefaultPiRoot: false, includeProjectRoots: false });
      expect(rejected.records).toHaveLength(0);
      expect(rejected.warnings.some(w => w.includes("outside allowed roots"))).toBe(true);

      const accepted = await scanPiSessionRoots({ roots: [{ root: outside, allowMissing: false }], allowedRoots: [outside], includeDefaultPiRoot: false, includeProjectRoots: false });
      expect(accepted.records.map(r => r.sessionId)).toEqual(["sess-outside"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Pi session index store, query, and rebuild", () => {
  test("registers, annotates, links, reloads, queries, resolves, and preserves sidecars on rebuild", async () => {
    const dir = await tempDir();
    try {
      const indexDir = join(dir, "index");
      const sessions = join(dir, "sessions");
      const file = join(sessions, "worker.jsonl");
      await writeSession(file, { id: "sess-worker", cwd: dir, parentSession: "/tmp/source.jsonl", user: "work", name: "Worker Session" });

      const store = createPiSessionIndexStore({ indexDir });
      const registered = await store.register({ sessionFile: file, namespace: "pam", ownerKind: "agent", ownerId: "agent-1", purpose: "worker", labels: { runId: "run-1" } });
      expect(registered).toMatchObject({ sessionId: "sess-worker", namespace: "pam", ownerId: "agent-1", purpose: "worker" });
      await store.annotate({ ref: "sess-worker", labels: { taskId: "task-1" } });
      await store.link({ ref: "sess-worker", link: { relation: "created-for", target: "pam:task:task-1" } });

      const reloaded = createPiSessionIndexStore({ indexDir });
      expect(await reloaded.resolve("sess-worker")).toMatchObject({ labels: { runId: "run-1", taskId: "task-1" } });
      expect(await reloaded.query({ cwd: dir })).toHaveLength(1);
      expect(await reloaded.query({ namespace: "pam", ownerKind: "agent", ownerId: "agent-1", labels: { taskId: "task-1" }, parentSession: "/tmp/source.jsonl" })).toHaveLength(1);

      const rebuilt = await reloaded.rebuild({ roots: [{ root: sessions, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false });
      const afterRebuild = Object.values(rebuilt.recordsByRealPath)[0];
      expect(afterRebuild).toMatchObject({ sessionId: "sess-worker", labels: { runId: "run-1", taskId: "task-1" }, namespace: "pam" });
      expect(afterRebuild.links?.[0]).toMatchObject({ relation: "created-for", target: "pam:task:task-1" });

      await unlink(file);
      const missing = await reloaded.rebuild({ roots: [{ root: sessions, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false });
      const missingRecord = Object.values(missing.recordsByRealPath)[0];
      expect(missingRecord.status).toBe("missing");
      expect(missingRecord.namespace).toBe("pam");
      expect(missingRecord.labels?.taskId).toBe("task-1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("top-level helpers and package export resolve", async () => {
    const dir = await tempDir();
    try {
      const indexDir = join(dir, "index");
      const file = join(dir, "helper.jsonl");
      await writeSession(file, { id: "sess-helper", cwd: dir });
      await indexPiSessionFile({ sessionFile: file, namespace: "helper" }, { indexDir });
      await annotatePiSession({ ref: "sess-helper", ownerId: "owner-helper" }, { indexDir });
      expect(await queryPiSessions({ namespace: "helper" }, { indexDir })).toHaveLength(1);
      expect(await resolvePiSessionRef("sess-helper", { indexDir })).toMatchObject({ ownerId: "owner-helper" });
      await rebuildPiSessionIndex({ indexDir, roots: [{ root: dir, allowMissing: false }], includeDefaultPiRoot: false, includeProjectRoots: false });
      const loaded = await import("@oneopane/shared/pi/session-index");
      expect(typeof loaded.createPiSessionIndexStore).toBe("function");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Pi session index adapters", () => {
  test("registers SessionManager-like, RPC, and JSON-mode sessions", async () => {
    const dir = await tempDir();
    try {
      const indexDir = join(dir, "index");
      const sessions = join(dir, "sessions");
      const file = join(sessions, "adapter.jsonl");
      await writeSession(file, { id: "sess-adapter", cwd: dir });

      const fromManager = await registerSessionManager({ getSessionFile: () => file, getSessionId: () => "sess-adapter", getSessionDir: () => sessions, getCwd: () => dir }, { namespace: "adapter", labels: { source: "manager" } }, { indexDir });
      expect(fromManager?.labels).toMatchObject({ source: "manager", sdkSessionId: "sess-adapter", sessionDir: sessions, cwd: dir });

      const rpc = await registerRpcSessionState({ type: "response", command: "get_state", success: true, data: { sessionFile: file } }, { ownerId: "rpc-owner" }, { indexDir });
      expect(rpc?.ownerId).toBe("rpc-owner");

      const stdout = `${JSON.stringify({ type: "session", version: 3, id: "sess-adapter", timestamp: "2026-01-01T00:00:00.000Z", cwd: dir })}\n{"type":"agent_start"}\n`;
      expect(extractPiJsonSessionHeader(stdout)?.sessionId).toBe("sess-adapter");
      expect(await findPiSessionBySessionId({ sessionId: "sess-adapter", sessionDir: sessions })).toMatchObject({ sessionFile: file });
      const json = await registerJsonModeSession({ stdout, sessionDir: sessions, metadata: { purpose: "json-mode" }, index: { indexDir } });
      expect(json?.purpose).toBe("json-mode");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("indexes a real Pi SessionManager without requiring a model call", async () => {
    const dir = await tempDir();
    try {
      const indexDir = join(dir, "index");
      const sessionDir = join(dir, "sdk-sessions");
      const manager = SessionManager.create(dir, sessionDir);
      const record = await registerSessionManager(manager, { namespace: "sdk", ownerKind: "agent", ownerId: "agent-sdk" }, { indexDir });
      expect(record?.sessionFile).toBe(manager.getSessionFile());
      expect(record?.sessionId).toBe(manager.getSessionId());
      expect(record?.namespace).toBe("sdk");
      expect(record?.ownerId).toBe("agent-sdk");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
