import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainRegistry } from "@oneopane/shared/improvement";
import { searchSessions, searchSessionsWithStore, sessionExcerpt } from "@oneopane/shared/improvement";
import { FeedbackService } from "@oneopane/shared/improvement";
import { ImprovementKitStore } from "@oneopane/shared/storage";

let root = "";
let oldRoots: string | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "improvement-kit-session-search-"));
  await mkdir(join(root, "sessions"), { recursive: true });
  await writeFile(join(root, "sessions", "sample.jsonl"), [
    JSON.stringify({ type: "message", timestamp: "2026-05-01T00:00:00Z", message: { role: "user", content: "alpha regression with api_key=supersecret" } }),
    JSON.stringify({ type: "message", timestamp: "2026-05-01T00:00:01Z", message: { role: "assistant", content: "alpha response" } }),
    JSON.stringify({ type: "message", timestamp: "2026-05-01T00:00:02Z", message: { role: "toolResult", toolName: "read", content: "beta read result" } }),
    JSON.stringify({ type: "custom", customType: "note", content: "alpha note" }),
    "{not valid json"
  ].join("\n") + "\n");
  oldRoots = process.env.IMPROVEMENT_KIT_SESSION_ROOTS;
  process.env.IMPROVEMENT_KIT_SESSION_ROOTS = join(root, "sessions");
});

afterEach(async () => {
  if (oldRoots === undefined) delete process.env.IMPROVEMENT_KIT_SESSION_ROOTS; else process.env.IMPROVEMENT_KIT_SESSION_ROOTS = oldRoots;
  await rm(root, { recursive: true, force: true });
});

describe("session search", () => {
  test("schema-aware search returns typed redacted event hits", async () => {
    const result = await searchSessions({ root: join(root, "sessions"), query: "alpha regression", limit: 5 });
    expect(result.results.length).toBeGreaterThanOrEqual(2);
    expect(result.results.some(r => r.eventType === "message" && r.role === "user")).toBe(true);
    expect(result.results.some(r => r.customType === "note")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("supersecret");
    expect(JSON.stringify(result)).toContain("[REDACTED]");
  });

  test("filters, rejects outside roots, and refuses symlink roots", async () => {
    const roleResult = await searchSessions({ root: join(root, "sessions"), query: "alpha", roles: ["assistant"] });
    expect(roleResult.results.every(r => r.role === "assistant")).toBe(true);
    await expect(searchSessions({ root: tmpdir(), query: "alpha" })).rejects.toThrow(/outside allowed session roots|Refusing/);
    await symlink(join(root, "sessions"), join(root, "link"));
    await expect(searchSessions({ root: join(root, "link"), query: "alpha" })).rejects.toThrow(/symlink/);
  });

  test("excerpt returns bounded redacted line windows and malformed warnings", async () => {
    const result = await sessionExcerpt({ path: join(root, "sessions", "sample.jsonl"), aroundLine: 5, contextLines: 1 });
    expect(result.snippets.map(s => s.line)).toEqual([4, 5]);
    expect(result.warnings.some(w => w.includes("Malformed JSONL"))).toBe(true);
  });

  test("recorded search persists event and links feedback evidence", async () => {
    const store = new ImprovementKitStore(join(root, "store"));
    const domains = new DomainRegistry(store);
    domains.ensureGeneralDomain();
    const feedback = new FeedbackService(store, domains);
    const record = await feedback.record({ body: "find alpha" });
    await searchSessionsWithStore(store, { root: join(root, "sessions"), query: "alpha", record: true, feedbackId: record.id });
    const state = await store.load();
    expect(state.feedbackRecords[record.id].evidence.length).toBeGreaterThan(0);
    expect((await store.readEvents()).some(event => event.type === "feedback.session_search.recorded")).toBe(true);
  });
});
