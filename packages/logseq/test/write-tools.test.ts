import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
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
    expect(tools.map((tool) => tool.name)).toContain("logseq_rename_page");
    expect(tools.map((tool) => tool.name)).toContain("logseq_update_block");
    expect(tools.map((tool) => tool.name)).toContain("logseq_insert_child_block");
    expect(tools.map((tool) => tool.name)).toContain("logseq_insert_sibling_block");
  });

  test("creates pages under pages only", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Projects/Pi", content: "- seed" });
    expect(await readFile(join(root, "pages", "Projects___Pi.md"), "utf8")).toBe("- seed\n");
  });

  test("create page respects configured legacy filename format", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "logseq", "config.edn"), "{:file/name-format :legacy}");
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Projects/Pi", content: "- seed" });
    expect(await readFile(join(root, "pages", "Projects.Pi.md"), "utf8")).toBe("- seed\n");
  });

  test("append createIfMissing respects configured legacy filename format", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "logseq", "config.edn"), "{:file/name-format :legacy}");
    const tools = collectWriteTools();
    await tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "Projects/Pi", blocks: ["new"], createIfMissing: true });
    expect(await readFile(join(root, "pages", "Projects.Pi.md"), "utf8")).toBe("- new\n");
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

  test("renames a page file and updates leading title property", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Old.md"), "title:: Old\n\n- content\n");
    const tools = collectWriteTools();
    const result = await tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "Old", toPage: "New/Name" });
    expect(result.details.titlePropertyUpdated).toBe(true);
    await expect(stat(join(root, "pages", "Old.md"))).rejects.toThrow();
    expect(await readFile(join(root, "pages", "New___Name.md"), "utf8")).toBe("title:: New/Name\n\n- content\n");
  });

  test("rename page dry run does not move files and rejects target conflicts", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Old.md"), "- old\n");
    await writeFile(join(root, "pages", "New.md"), "- new\n");
    const tools = collectWriteTools();
    await expect(tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "Old", toPage: "New" })).rejects.toThrow(/already exists/);
    const dry = await tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "Old", toPage: "Preview", dryRun: true });
    expect(dry.details.dryRun).toBe(true);
    expect(await readFile(join(root, "pages", "Old.md"), "utf8")).toBe("- old\n");
    await expect(stat(join(root, "pages", "Preview.md"))).rejects.toThrow();
  });

  test("updates a markdown block by UUID and preserves children", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Blocks.md"), "- old\n  id:: 11111111-1111-1111-1111-111111111111\n\t- child\n");
    const tools = collectWriteTools();
    await tools.get("logseq_update_block").execute("id", { graphRoot: root, uuid: "11111111-1111-1111-1111-111111111111", text: "new" });
    expect(await readFile(join(root, "pages", "Blocks.md"), "utf8")).toBe("- new\n  id:: 11111111-1111-1111-1111-111111111111\n\t- child\n");
  });

  test("inserts child and sibling blocks with dry-run diff", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Blocks.md"), "- parent\n  id:: 22222222-2222-2222-2222-222222222222\n\t- existing child\n- tail\n");
    const tools = collectWriteTools();
    const dry = await tools.get("logseq_insert_sibling_block").execute("id", { graphRoot: root, siblingUuid: "22222222-2222-2222-2222-222222222222", text: "before parent", position: "before", dryRun: true });
    expect(dry.details.diff.after).toContain("- before parent\n- parent");
    expect(await readFile(join(root, "pages", "Blocks.md"), "utf8")).not.toContain("before parent");

    await tools.get("logseq_insert_child_block").execute("id", { graphRoot: root, parentUuid: "22222222-2222-2222-2222-222222222222", text: "new child" });
    expect(await readFile(join(root, "pages", "Blocks.md"), "utf8")).toBe("- parent\n  id:: 22222222-2222-2222-2222-222222222222\n\t- existing child\n\t- new child\n- tail\n");
  });

  test("rejects duplicate UUID and Org block mutations", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "A.md"), "- one\n  id:: 33333333-3333-3333-3333-333333333333\n");
    await writeFile(join(root, "pages", "B.md"), "- two\n  id:: 33333333-3333-3333-3333-333333333333\n");
    await writeFile(join(root, "pages", "Org.org"), "* TODO item\n:PROPERTIES:\n:ID: 44444444-4444-4444-4444-444444444444\n:END:\n");
    const tools = collectWriteTools();
    await expect(tools.get("logseq_update_block").execute("id", { graphRoot: root, uuid: "33333333-3333-3333-3333-333333333333", text: "x" })).rejects.toThrow(/duplicate/);
    await expect(tools.get("logseq_update_block").execute("id", { graphRoot: root, uuid: "44444444-4444-4444-4444-444444444444", text: "x" })).rejects.toThrow(/Org/);
  });
});
