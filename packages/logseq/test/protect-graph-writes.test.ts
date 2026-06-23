import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerLogseqWriteProtection } from "../src/protectGraphWrites";

const roots: string[] = [];

async function makeGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-protect-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await mkdir(join(root, "logseq"), { recursive: true });
  return root;
}

afterEach(async () => {
  delete process.env.LOGSEQ_GRAPH_ROOT;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function collectHandler() {
  let handler: ((event: any, ctx: any) => unknown) | undefined;
  registerLogseqWriteProtection({ on(name: string, cb: any) { if (name === "tool_call") handler = cb; } } as any);
  if (!handler) throw new Error("handler not registered");
  const registeredHandler = handler;
  const notifications: string[] = [];
  return {
    call: (event: any) => registeredHandler(event, { ui: { notify(message: string) { notifications.push(message); } } }),
    notifications,
  };
}

describe("Logseq direct write protection", () => {
  test("blocks write/edit tool calls inside Logseq graph roots", async () => {
    const root = await makeGraph();
    const { call } = collectHandler();
    const write = await call({ toolName: "write", input: { path: join(root, "pages", "Unsafe.md") } });
    const edit = await call({ toolName: "edit", input: { path: join(root, "journals", "2026_06_16.md") } });
    expect(write).toMatchObject({ block: true });
    expect(String((write as any).reason)).toContain("logseq_create_page");
    expect(edit).toMatchObject({ block: true });
  });

  test("allows direct edits inside this package fixtures/tests", async () => {
    const { call } = collectHandler();
    const result = await call({ toolName: "write", input: { path: join(process.cwd(), "packages", "logseq", "test", "fixtures", "graph", "pages", "Ok.md") } });
    expect(result).toBeUndefined();
  });

  test("blocks graph writes when only logseq directory exists", async () => {
    const root = await mkdtemp(join(tmpdir(), "pi-logseq-logseq-only-"));
    roots.push(root);
    await mkdir(join(root, "logseq"), { recursive: true });
    const { call } = collectHandler();
    const result = await call({ toolName: "write", input: { path: join(root, "pages", "Unsafe.md") } });
    expect(result).toMatchObject({ block: true });
  });

  test("does not treat an ancestor with a logseq-named child as a graph root", async () => {
    const parent = await mkdtemp(join(tmpdir(), "pi-logseq-parent-"));
    roots.push(parent);
    await mkdir(join(parent, "logseq"), { recursive: true });
    await mkdir(join(parent, "rmh"), { recursive: true });
    const { call } = collectHandler();
    const result = await call({ toolName: "write", input: { path: join(parent, "rmh", "AGENTS.md") } });
    expect(result).toBeUndefined();
  });

  test("blocks obvious mutating bash commands against configured graph root", async () => {
    const root = await makeGraph();
    process.env.LOGSEQ_GRAPH_ROOT = root;
    const { call } = collectHandler();
    const result = await call({ toolName: "bash", input: { command: `mv ${join(root, "pages", "A.md")} ${join(root, "pages", "B.md")}` } });
    expect(result).toMatchObject({ block: true });
  });

  test("does not block read-only bash commands", async () => {
    const root = await makeGraph();
    process.env.LOGSEQ_GRAPH_ROOT = root;
    const { call } = collectHandler();
    const result = await call({ toolName: "bash", input: { command: `rg topic ${root}` } });
    expect(result).toBeUndefined();
  });
});
