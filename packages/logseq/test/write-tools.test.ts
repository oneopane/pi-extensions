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
  registerWriteTools({ registerTool(tool: any) { tools.set(tool.name, tool); } } as any, { exposeLegacyTools: true });
  return tools;
}

function collectExtensionTools() {
  const tools = new Map<string, any>();
  registerLogseqExtension({ registerTool(tool: any) { tools.set(tool.name, tool); }, registerCommand() {} } as any);
  return tools;
}

function sessionCtx() {
  return {
    sessionManager: {
      getSessionFile: () => "/tmp/pi-session.jsonl",
      getLeafId: () => "leaf-1",
    },
  };
}

describe("Logseq write tools", () => {
  test("registers Phase 1 mutation tools", () => {
    const tools: Array<{ name: string }> = [];
    registerLogseqExtension({ registerTool(tool: { name: string }) { tools.push(tool); }, registerCommand() {} } as any);
    const toolNames = tools.map((tool) => tool.name);
    expect(toolNames).not.toContain("logseq_create_page");
    expect(toolNames).not.toContain("logseq_append_to_page");
    expect(toolNames).not.toContain("logseq_append_to_journal");
    expect(toolNames).not.toContain("logseq_rename_page");
    expect(toolNames).not.toContain("logseq_edit_page");
    expect(toolNames).not.toContain("logseq_update_block");
    expect(toolNames).not.toContain("logseq_insert_child_block");
    expect(toolNames).not.toContain("logseq_insert_sibling_block");
    expect(toolNames).toContain("logseq_edit");
    expect(toolNames).toContain("logseq_apply_dry_run");
  });

  test("creates pages under pages only", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();
    const result = await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: " [[Projects/Pi]] ", content: "- seed" });
    expect(result.details.input).toMatchObject({ page: "Projects/Pi", unwrappedPageRef: true });
    expect(await readFile(join(root, "pages", "Projects___Pi.md"), "utf8")).toBe("- seed\n");
    await expect(stat(join(root, "pages", "[[Projects___Pi]].md"))).rejects.toThrow();
  });

  test("create page respects configured legacy filename format", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "logseq", "config.edn"), "{:file/name-format :legacy}");
    const tools = collectWriteTools();
    await tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "Projects/Pi", content: "- seed" });
    expect(await readFile(join(root, "pages", "Projects.Pi.md"), "utf8")).toBe("- seed\n");
  });

  test("consolidated edit previews before applying dry run", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();

    const preview = await tools.get("logseq_edit").execute("id", { graphRoot: root, operation: "create_page", page: "[[Projects/Pi]]", content: "- seed" });

    expect(preview.content[0].text).toContain("Would create Logseq page Projects/Pi");
    expect(preview.details.dryRunId).toMatch(/^logseq-/);
    await expect(stat(join(root, "pages", "Projects___Pi.md"))).rejects.toThrow();

    const applied = await tools.get("logseq_apply_dry_run").execute("id2", { graphRoot: root, dryRunId: preview.details.dryRunId });

    expect(applied.content[0].text).toContain("Applied dry run");
    expect(await readFile(join(root, "pages", "Projects___Pi.md"), "utf8")).toBe("- seed\n");
    await expect(tools.get("logseq_apply_dry_run").execute("id3", { graphRoot: root, dryRunId: preview.details.dryRunId })).rejects.toThrow(/not found or already applied/);
  });

  test("mutation tools reject malformed page ref wrappers", async () => {
    const root = await makeGraph();
    const tools = collectWriteTools();

    await expect(tools.get("logseq_create_page").execute("id", { graphRoot: root, page: "prefix [[Bad]]" })).rejects.toThrow(/plain page title or exactly one full Logseq page ref/);
    await expect(tools.get("logseq_append_to_page").execute("id", { graphRoot: root, page: "[[Bad]] suffix", blocks: ["x"], createIfMissing: true })).rejects.toThrow(/exactly one full Logseq page ref/);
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

  test("records successful non-dry-run mutations inside graph metadata", async () => {
    const root = await makeGraph();
    const tools = collectExtensionTools();
    const createPreview = await tools.get("logseq_edit").execute("preview-create", { graphRoot: root, operation: "create_page", page: "Inbox", content: "- old" }, undefined, undefined, sessionCtx());
    await tools.get("logseq_apply_dry_run").execute("create-call", { graphRoot: root, dryRunId: createPreview.details.dryRunId }, undefined, undefined, sessionCtx());
    const appendPreview = await tools.get("logseq_edit").execute("preview-append", { graphRoot: root, operation: "append_blocks", page: "Inbox", blocks: ["new"] }, undefined, undefined, sessionCtx());
    await tools.get("logseq_apply_dry_run").execute("append-call", { graphRoot: root, dryRunId: appendPreview.details.dryRunId }, undefined, undefined, sessionCtx());
    await tools.get("logseq_edit").execute("dry-call", { graphRoot: root, operation: "append_blocks", page: "Inbox", blocks: ["preview"] }, undefined, undefined, sessionCtx());

    const audit = (await readFile(join(root, "logseq", "pi-mutations.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({ version: 1, sessionFile: "/tmp/pi-session.jsonl", leafEntryId: "leaf-1", toolCallId: "create-call", toolName: "logseq_create_page", operation: "create_page", paths: ["pages/Inbox.md"], dryRun: false });
    expect(audit[1]).toMatchObject({ toolCallId: "append-call", toolName: "logseq_append_to_page", operation: "append_to_page", paths: ["pages/Inbox.md"] });

    const queried = await tools.get("logseq_query_mutations").execute("query", { graphRoot: root, sessionFile: "/tmp/pi-session.jsonl" });
    expect(queried.details.total).toBe(2);
    expect(queried.details.records.map((record: any) => record.toolCallId)).toEqual(["append-call", "create-call"]);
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

  test("edits an existing page with exact replacements and dry-run preview", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Notes.md"), "- old block\n- keep\n- second old\n");
    const tools = collectWriteTools();

    const dry = await tools.get("logseq_edit_page").execute("id", { graphRoot: root, page: "Notes", edits: [{ oldText: "- old block\n", newText: "- new block\n" }], dryRun: true });
    expect(dry.details.changed).toBe(true);
    expect(dry.details.diff.after).toBe("- new block\n- keep\n- second old\n");
    expect(await readFile(join(root, "pages", "Notes.md"), "utf8")).toBe("- old block\n- keep\n- second old\n");

    const result = await tools.get("logseq_edit_page").execute("id", {
      graphRoot: root,
      page: "Notes",
      edits: [
        { oldText: "- old block", newText: "- new block" },
        { oldText: "- second old", newText: "- second new" },
      ],
    });
    expect(result.details.replacements).toHaveLength(2);
    expect(result.details.patch).toContain("--- pages/Notes.md");
    expect(result.details.patch).toContain("+++ pages/Notes.md");
    expect(result.details.patch).toContain("-- old block");
    expect(result.details.patch).toContain("+- new block");
    const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };
    const collapsed = tools.get("logseq_edit_page").renderResult(result, { expanded: false, isPartial: false }, theme, {} as any).render(200).join("\n");
    const expanded = tools.get("logseq_edit_page").renderResult(result, { expanded: true, isPartial: false }, theme, {} as any).render(200).join("\n");
    expect(collapsed).not.toContain("@@ -1,3 +1,3 @@");
    expect(expanded).toContain("@@ -1,3 +1,3 @@");
    expect(await readFile(join(root, "pages", "Notes.md"), "utf8")).toBe("- new block\n- keep\n- second new\n");
  });

  test("edits an existing journal by date", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "journals", "2026_06_16.md"), "- today old\n");
    const tools = collectWriteTools();

    await tools.get("logseq_edit_page").execute("id", { graphRoot: root, date: "2026-06-16", edits: [{ oldText: "today old", newText: "today new" }] });

    expect(await readFile(join(root, "journals", "2026_06_16.md"), "utf8")).toBe("- today new\n");
  });

  test("edit page requires unique non-overlapping exact matches", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Notes.md"), "- same\n- same\n- alpha\n- beta\n");
    const tools = collectWriteTools();

    await expect(tools.get("logseq_edit_page").execute("id", { graphRoot: root, page: "Notes", edits: [{ oldText: "same", newText: "once" }] })).rejects.toThrow(/exactly once/);
    await expect(tools.get("logseq_edit_page").execute("id", { graphRoot: root, page: "Notes", edits: [{ oldText: "- alpha\n- beta", newText: "- merged" }, { oldText: "- beta", newText: "- other" }] })).rejects.toThrow(/overlap/);
    await expect(tools.get("logseq_edit_page").execute("id", { graphRoot: root, page: "Notes", date: "2026-06-16", edits: [{ oldText: "alpha", newText: "x" }] })).rejects.toThrow(/exactly one of page or date/);
  });

  test("imports markdown files into Logseq page blocks", async () => {
    const root = await makeGraph();
    const source = join(root, "source.md");
    await writeFile(source, "---\ntitle: Ignore\n---\n# Plan\n\nIntro paragraph.\n\n## Step 1\n\n- item\n- [ ] task\n\n```ts\nconst x = 1\n```\n");
    const tools = collectWriteTools();
    const dry = await tools.get("logseq_from_markdown").execute("id", { graphRoot: root, sourcePath: source, page: "Imported", dryRun: true });
    expect(dry.details.appended).toContain("- # Plan\n");
    await expect(stat(join(root, "pages", "Imported.md"))).rejects.toThrow();

    await tools.get("logseq_from_markdown").execute("id", { graphRoot: root, sourcePath: source, page: "Imported" });
    expect(await readFile(join(root, "pages", "Imported.md"), "utf8")).toBe("- # Plan\n\t- Intro paragraph.\n\t- ## Step 1\n\t\t- - item\n\t\t\t- - [ ] task\n\t\t\t\t- ```ts\n\t\t\t\t  const x = 1\n\t\t\t\t  ```\n");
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
    const result = await tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "[[Old]]", toPage: "[[New/Name]]" });
    expect(result.details.titlePropertyUpdated).toBe(true);
    await expect(stat(join(root, "pages", "Old.md"))).rejects.toThrow();
    expect(await readFile(join(root, "pages", "New___Name.md"), "utf8")).toBe("title:: New/Name\n\n- content\n");
  });

  test("rename page rewrites exact page references by default", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Old.md"), "- self [[Old]]\n");
    await writeFile(join(root, "pages", "Notes.md"), "- see [[Old]] and #[[Old]] but not [[Old/Child]]\n");
    await writeFile(join(root, "journals", "2026_06_16.md"), "- journal [[old]]\n");
    const tools = collectWriteTools();

    const result = await tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "Old", toPage: "New" });

    expect(result.details.rewriteReferences).toBe(true);
    expect(result.details.referencesUpdated).toBe(4);
    expect(await readFile(join(root, "pages", "New.md"), "utf8")).toBe("- self [[New]]\n");
    expect(await readFile(join(root, "pages", "Notes.md"), "utf8")).toBe("- see [[New]] and #[[New]] but not [[Old/Child]]\n");
    expect(await readFile(join(root, "journals", "2026_06_16.md"), "utf8")).toBe("- journal [[New]]\n");
  });

  test("rename page can leave references untouched", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Old.md"), "- self [[Old]]\n");
    await writeFile(join(root, "pages", "Notes.md"), "- see [[Old]]\n");
    const tools = collectWriteTools();

    const result = await tools.get("logseq_rename_page").execute("id", { graphRoot: root, fromPage: "Old", toPage: "New", rewriteReferences: false });

    expect(result.details.rewriteReferences).toBe(false);
    expect(result.details.referencesUpdated).toBe(0);
    expect(await readFile(join(root, "pages", "New.md"), "utf8")).toBe("- self [[Old]]\n");
    expect(await readFile(join(root, "pages", "Notes.md"), "utf8")).toBe("- see [[Old]]\n");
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
