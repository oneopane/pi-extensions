import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerLogseqExtension from "../index";
import { registerWriteTools } from "../src/tools/writeTools";

const roots: string[] = [];
async function makeGraph() {
  const root = await makeBareGraph();
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  return root;
}

async function makeBareGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-write-"));
  roots.push(root);
  await mkdir(join(root, "logseq"), { recursive: true });
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function collectWriteTools() {
  const tools = new Map<string, any>();
  registerWriteTools({ registerTool(tool: any) { tools.set(tool.name, tool); } } as any);
  return tools;
}

describe("Logseq write tools", () => {
  test("registers Phase 1 mutation tools", () => {
    const tools: Array<{ name: string }> = [];
    registerLogseqExtension({ registerTool(tool: { name: string }) { tools.push(tool); }, registerCommand() {} } as any);
    expect(tools.map((tool) => tool.name)).toContain("logseq_create_page");
    expect(tools.map((tool) => tool.name)).toContain("logseq_append_to_page");
    expect(tools.map((tool) => tool.name)).toContain("logseq_append_to_journal");
  });

  test("creates pages under pages only", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Projects/Pi", content: "- seed" });
    expect(await readFile(join(root, "pages", "Projects___Pi.md"), "utf8")).toBe("- seed\n");
  });

  test("appends to existing page and preserves content", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Inbox", content: "- old" });
    await tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "Inbox", blocks: ["new"] });
    expect(await readFile(join(root, "pages", "Inbox.md"), "utf8")).toBe("- old\n- new\n");
  });

  test("concurrent same-file appends do not lose content", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Queue" });
    await Promise.all([
      tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "Queue", blocks: ["one"] }),
      tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "Queue", blocks: ["two"] }),
    ]);
    const content = await readFile(join(root, "pages", "Queue.md"), "utf8");
    expect(content).toContain("- one\n");
    expect(content).toContain("- two\n");
  });

  test("appends to journal using classic file names", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_append_to_journal").execute("id", { graphRoot: root, date: "2026-06-15", blocks: [{ text: "parent", children: [{ text: "child" }] }] });
    expect(await readFile(join(root, "journals", "2026_06_15.md"), "utf8")).toBe("- parent\n\t- child\n");
  });

  test("create page dry run does not create pages directory or file", async () => {
    const root = await makeBareGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Dry", dryRun: true });
    await expect(stat(join(root, "pages"))).rejects.toThrow();
  });

  test("append to missing page dry run does not create pages directory or file", async () => {
    const root = await makeBareGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "Dry", blocks: ["preview"], createIfMissing: true, dryRun: true });
    await expect(stat(join(root, "pages"))).rejects.toThrow();
  });

  test("append to journal dry run does not create journals directory or file", async () => {
    const root = await makeBareGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_append_to_journal").execute("id", { graphRoot: root, date: "2026-06-15", blocks: ["preview"], dryRun: true });
    await expect(stat(join(root, "journals"))).rejects.toThrow();
  });
});
