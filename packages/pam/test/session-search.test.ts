import { afterEach, beforeEach, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import persistentAgentMesh from "../index";
import { searchSessions, sessionExcerpt } from "../src/session-search";
import { registerOpsTools } from "../src/registerOpsTools";

let root = "";
let oldRoots: string | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pam-session-search-wrapper-"));
  await mkdir(join(root, "sessions"), { recursive: true });
  await cp(join(import.meta.dir, "fixtures", "sessions", "sample.jsonl"), join(root, "sessions", "sample.jsonl"));
  oldRoots = process.env.PAM_SESSION_ROOTS;
  process.env.PAM_SESSION_ROOTS = join(root, "sessions");
});

afterEach(async () => {
  if (oldRoots === undefined) delete process.env.PAM_SESSION_ROOTS; else process.env.PAM_SESSION_ROOTS = oldRoots;
  await rm(root, { recursive: true, force: true });
});

test("PAM session-search module delegates to Improvement Kit implementation", async () => {
  const result = await searchSessions({ root: join(root, "sessions"), query: "alpha regression", limit: 2 });
  expect(result.results.length).toBeGreaterThan(0);
  expect(JSON.stringify(result)).not.toContain("supersecret");
  expect(JSON.stringify(result)).toContain("[REDACTED]");

  const excerpt = await sessionExcerpt({ path: join(root, "sessions", "sample.jsonl"), aroundLine: 2, contextLines: 0 });
  expect(excerpt.snippets.map(s => s.line)).toEqual([2]);
});

test("registered PAM session tools remain compatibility wrappers", async () => {
  const tools: Record<string, any> = {};
  const pi = { on() {}, registerCommand() {}, registerTool(tool: any) { tools[tool.name] = tool; } };
  const previousSurface = process.env.PAM_TOOL_SURFACE;
  process.env.PAM_TOOL_SURFACE = "both";
  try { persistentAgentMesh(pi as any); } finally { previousSurface === undefined ? delete process.env.PAM_TOOL_SURFACE : process.env.PAM_TOOL_SURFACE = previousSurface; }
  expect(Object.keys(tools).sort()).toEqual(expect.arrayContaining(["pam_session_excerpt", "pam_session_search"]));
  expect(tools.pam_find_sessions).toBeUndefined();

  const opsOnlyTools: Record<string, any> = {};
  registerOpsTools({ registerTool(tool: any) { opsOnlyTools[tool.name] = tool; } } as any);
  expect(Object.keys(opsOnlyTools).sort()).toEqual(expect.arrayContaining(["pam_artifact", "pam_audit", "pam_schema_validate", "pam_session_excerpt", "pam_session_search", "pam_ref_read", "pam_ref_validate", "pam_artifact_query"]));

  const search = await tools.pam_session_search.execute("tc-search", { root: join(root, "sessions"), query: "alpha", limit: 1 });
  expect(search.details.results).toHaveLength(1);
  expect(search.content[0].text).toContain("score=");

  const excerpt = await tools.pam_session_excerpt.execute("tc-excerpt", { path: join(root, "sessions", "sample.jsonl"), aroundLine: 2, contextLines: 0 });
  expect(excerpt.details.snippets.map((s: any) => s.line)).toEqual([2]);
  expect(excerpt.content[0].text).toContain("L2:");
});
