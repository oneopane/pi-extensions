import { describe, expect, test } from "bun:test";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { formatProcessLogsResult, readManagedLogTail, readProcessRegistry, runProcessCheck, runProcessJob, runProcessQuery, waitForProcessTarget, writeProcessRegistry, type ManagedProcessJob } from "../src/process-axi/index";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "process-axi-root-"));
  const stateDir = mkdtempSync(join(tmpdir(), "process-axi-state-"));
  return { root, stateDir, cleanup: () => { rmSync(root, { recursive: true, force: true }); rmSync(stateDir, { recursive: true, force: true }); } };
}

function job(stateDir: string, id = "demo"): ManagedProcessJob {
  return { version: 1, id, cwd: "/tmp", cwdRel: ".", command: { kind: "argv", argv: ["bun", "--version"] }, logPath: join(stateDir, "logs", `${id}.log`), createdAt: 1 };
}

describe("process-axi registry and managed job guards", () => {
  test("dry-run start does not write registry and confirm is required", async () => {
    const f = fixture();
    try {
      await expect(runProcessJob({ action: "start", name: "demo", argv: ["bun", "--version"] }, { root: f.root, stateDir: f.stateDir })).rejects.toThrow(/confirm:true/);
      const result = await runProcessJob({ action: "start", name: "demo", argv: ["bun", "--version"], dryRun: true }, { root: f.root, stateDir: f.stateDir, now: () => 123 });
      expect(result.dryRun).toBe(true);
      expect(result.changed).toBe(false);
      expect(result.jobId).toBe("demo");
      expect(readProcessRegistry(f.stateDir).jobs).toHaveLength(0);
    } finally {
      f.cleanup();
    }
  });

  test("reads and summarizes managed registry", async () => {
    const f = fixture();
    try {
      writeProcessRegistry({ version: 1, jobs: [job(f.stateDir)] }, f.stateDir);
      const registry = readProcessRegistry(f.stateDir);
      expect(registry.jobs[0]?.id).toBe("demo");
      const query = await runProcessQuery({ kind: "managed" }, { stateDir: f.stateDir });
      if (query.kind !== "managed") throw new Error("expected managed query");
      expect(query.total).toBe(1);
      expect(query.items[0]?.state).toBe("stale");
    } finally {
      f.cleanup();
    }
  });
});

describe("process-axi managed logs", () => {
  test("returns bounded managed log tail", () => {
    const f = fixture();
    try {
      const j = job(f.stateDir);
      mkdirSync(join(f.stateDir, "logs"), { recursive: true });
      writeFileSync(j.logPath, "one\ntwo\nthree\nfour\nfive\n", "utf-8");
      writeProcessRegistry({ version: 1, jobs: [j] }, f.stateDir);
      const tail = readManagedLogTail({ jobId: "demo", lines: 2 }, { stateDir: f.stateDir });
      expect(tail.text).toContain("four");
      expect(tail.text).toContain("five");
      expect(tail.text).not.toContain("one");
      expect(formatProcessLogsResult(tail)).toContain("process_logs:");
    } finally {
      f.cleanup();
    }
  });
});

describe("process-axi readiness checks", () => {
  test("checks and waits for loopback TCP", async () => {
    const server = createTcpServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const check = await runProcessCheck({ kind: "tcp", port, timeoutMs: 500 });
      expect(check.ok).toBe(true);
      const waited = await waitForProcessTarget({ target: "tcp", port, timeoutMs: 500, intervalMs: 25 });
      expect(waited.ready).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("checks loopback HTTP and rejects external URLs", async () => {
    const server = createHttpServer((_req, res) => { res.statusCode = 204; res.end(); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const check = await runProcessCheck({ kind: "http", url: `http://127.0.0.1:${port}/ready`, method: "HEAD", timeoutMs: 500 });
      expect(check.ok).toBe(true);
      expect(check.status).toBe(204);
      await expect(runProcessCheck({ kind: "http", url: "http://example.com/" })).rejects.toThrow(/loopback/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("waits for a managed log pattern", async () => {
    const f = fixture();
    try {
      const j = job(f.stateDir);
      mkdirSync(join(f.stateDir, "logs"), { recursive: true });
      writeFileSync(j.logPath, "boot\nREADY\n", "utf-8");
      writeProcessRegistry({ version: 1, jobs: [j] }, f.stateDir);
      const waited = await waitForProcessTarget({ target: "log", jobId: "demo", pattern: "READY", timeoutMs: 500, intervalMs: 25 }, { stateDir: f.stateDir });
      expect(waited.ready).toBe(true);
      expect(waited.lastCheck.kind).toBe("log");
    } finally {
      f.cleanup();
    }
  });
});
