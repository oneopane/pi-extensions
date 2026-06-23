import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerLogseqExtension from "../index";

const roots: string[] = [];

async function makeGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-read-tools-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await mkdir(join(root, "logseq"), { recursive: true });
  return root;
}

function registeredTools() {
  const tools = new Map<string, { parameters?: any; execute: (id: string, params: Record<string, unknown>) => Promise<any> }>();
  registerLogseqExtension({
    registerTool(tool: { name: string; parameters?: any; execute: (id: string, params: Record<string, unknown>) => Promise<any> }) {
      tools.set(tool.name, tool);
    },
    registerCommand() {},
  } as any);
  return tools;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Logseq read tools", () => {
  test("registers Phase 1 read/search tools", () => {
    const tools: Array<{ name: string }> = [];
    const commands: string[] = [];
    registerLogseqExtension({
      registerTool(tool: { name: string }) {
        tools.push(tool);
      },
      registerCommand(name: string) {
        commands.push(name);
      },
    } as any);

    expect(tools.map((tool) => tool.name).slice(0, 16)).toEqual([
      "logseq_graph_info",
      "logseq_list_pages",
      "logseq_list_journals",
      "logseq_read_page",
      "logseq_get_page_blocks",
      "logseq_search_blocks",
      "logseq_query_tasks",
      "logseq_query_agenda",
      "logseq_query_page_refs",
      "logseq_query_backlinks",
      "logseq_query_block_backlinks",
      "logseq_query_properties",
      "logseq_query_namespaces",
      "logseq_query_mutations",
      "logseq_read_journal",
      "logseq_search",
    ]);
    expect(commands).toEqual(["logseq"]);
  });

  test("read/query schemas are strict and expose caller bounds", () => {
    const tools = registeredTools();
    const readPage = tools.get("logseq_read_page")!.parameters;
    const pageBlocks = tools.get("logseq_get_page_blocks")!.parameters;

    expect(readPage.additionalProperties).toBe(false);
    expect(readPage.properties.maxChars).toMatchObject({ type: "integer", minimum: 1, maximum: 100_000 });
    expect(pageBlocks.additionalProperties).toBe(false);
    expect(pageBlocks.properties.maxChars).toMatchObject({ type: "integer", minimum: 1, maximum: 100_000 });
    for (const name of ["logseq_query_tasks", "logseq_query_agenda", "logseq_query_page_refs", "logseq_query_backlinks", "logseq_query_block_backlinks", "logseq_query_properties", "logseq_query_namespaces", "logseq_query_mutations"]) {
      expect(tools.get(name)!.parameters.additionalProperties).toBe(false);
      expect(tools.get(name)!.parameters.properties.limit).toMatchObject({ type: "integer", minimum: 1, maximum: 100 });
    }
  });

  test("read page applies caller-controlled maxChars and reports truncation metadata", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Bounded.md"), "0123456789abcdef");

    const result = await registeredTools().get("logseq_read_page")!.execute("id", { graphRoot: root, page: "Bounded", maxChars: 5 });

    expect(result.content[0].text).toContain("01234\n… [truncated 11 chars]");
    expect(result.content[0].text).not.toContain("56789abcdef");
    expect(result.details.bounds).toEqual({ maxChars: 5 });
    expect(result.details.truncated).toBe(true);
    expect(result.details.omittedChars).toBe(11);
  });

  test("read page resolves nested page path titles and returns structured not-found results", async () => {
    const root = await makeGraph();
    await mkdir(join(root, "pages", "Docs"), { recursive: true });
    await writeFile(join(root, "pages", "Docs", "Home.md"), "- docs home\n");
    const readPage = registeredTools().get("logseq_read_page")!;

    const found = await readPage.execute("id", { graphRoot: root, page: " [[Docs/Home]] " });
    expect(found.content[0].text).toContain("# Docs/Home");
    expect(found.content[0].text).toContain("- docs home");
    expect(found.details.input).toMatchObject({ page: "Docs/Home", unwrappedPageRef: true });

    const missing = await readPage.execute("id", { graphRoot: root, page: "Docs/Hom" });
    expect(missing.content[0].text).toContain("Logseq page not found: Docs/Hom");
    expect(missing.content[0].text).toContain("Docs/Home (pages/Docs/Home.md)");
    expect(missing.details.found).toBe(false);
    expect(missing.details.suggestions[0]).toMatchObject({ title: "Docs/Home", relativePath: "pages/Docs/Home.md" });
  });

  test("read page resolves title property page refs", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Opaque.md"), "title:: [[Docs/Home]]\n- docs home\n");

    const result = await registeredTools().get("logseq_read_page")!.execute("id", { graphRoot: root, page: "Docs/Home" });

    expect(result.content[0].text).toContain("# Docs/Home");
    expect(result.content[0].text).toContain("- docs home");
    expect(result.details.page).toMatchObject({ title: "Docs/Home", relativePath: "pages/Opaque.md" });
  });

  test("get page blocks applies caller-controlled maxChars to serialized output and keeps full details", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Blocks.md"), "- alpha beta gamma\n  - child delta epsilon\n");

    const result = await registeredTools().get("logseq_get_page_blocks")!.execute("id", { graphRoot: root, page: "Blocks", maxChars: 20 });

    expect(result.content[0].text).toContain("… [truncated");
    expect(result.details.bounds).toEqual({ maxChars: 20 });
    expect(result.details.truncated).toBe(true);
    expect(result.details.omittedChars).toBeGreaterThan(0);
    expect(result.details.blocks[0].content).toBe("alpha beta gamma");
  });

  test("queries tasks, agenda, refs, backlinks, properties, and namespaces", async () => {
    const root = await makeGraph();
    await mkdir(join(root, "pages", "projects"), { recursive: true });
    await writeFile(join(root, "pages", "Work.md"), [
      "- TODO [#A] ship [[Project X]]",
      "  SCHEDULED: <2026-06-16 Tue>",
      "  owner:: [[Alice]]",
      "  id:: 11111111-1111-1111-1111-111111111111",
      "- mention ((22222222-2222-2222-2222-222222222222))",
    ].join("\n"));
    await writeFile(join(root, "pages", "Project___X.md"), "- target\n  id:: 22222222-2222-2222-2222-222222222222\n");
    await writeFile(join(root, "pages", "projects", "Alpha.md"), "- namespaced\n");
    const tools = registeredTools();

    expect((await tools.get("logseq_query_tasks")!.execute("id", { graphRoot: root })).details.matches[0].content).toContain("TODO");
    expect((await tools.get("logseq_query_agenda")!.execute("id", { graphRoot: root, date: "2026-06-16" })).details.matches[0].content).toContain("SCHEDULED");
    expect((await tools.get("logseq_query_page_refs")!.execute("id", { graphRoot: root, page: "Project X" })).details.matches[0].page).toBe("Work");
    expect((await tools.get("logseq_query_backlinks")!.execute("id", { graphRoot: root, page: "Alice" })).details.matches[0].content).toContain("owner:: [[Alice]]");
    expect((await tools.get("logseq_query_block_backlinks")!.execute("id", { graphRoot: root, uuid: "22222222-2222-2222-2222-222222222222" })).details.matches[0].content).toContain("mention");
    expect((await tools.get("logseq_query_properties")!.execute("id", { graphRoot: root, key: "owner", value: "[[Alice]]" })).details.matches[0].content).toContain("owner:: [[Alice]]");
    expect((await tools.get("logseq_query_namespaces")!.execute("id", { graphRoot: root, namespace: "[[projects]]" })).details.matches).toEqual(["projects/Alpha"]);
  });

  test("rejects malformed page ref wrappers", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Docs.md"), "- docs\n");

    await expect(registeredTools().get("logseq_read_page")!.execute("id", { graphRoot: root, page: "[[Docs]] extra" })).rejects.toThrow(/exactly one full Logseq page ref/);
  });

  test("reads discovered markdown journals by yyyy-MM-dd date", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "journals", "2026-06-16.markdown"), "- dash journal\n");

    const result = await registeredTools().get("logseq_read_journal")!.execute("id", { graphRoot: root, date: "2026-06-16" });

    expect(result.content[0].text).toContain("- dash journal");
    expect(result.details.journal.relativePath).toBe("journals/2026-06-16.markdown");
  });

  test("reads discovered nested org journals by matching yyyy_MM_dd titles", async () => {
    const root = await makeGraph();
    await mkdir(join(root, "journals", "archive", "2026"), { recursive: true });
    await writeFile(join(root, "journals", "archive", "2026", "2026_06_16.org"), "* nested org journal\n");

    const result = await registeredTools().get("logseq_read_journal")!.execute("id", { graphRoot: root, date: "2026-06-16" });

    expect(result.content[0].text).toContain("* nested org journal");
    expect(result.details.journal.relativePath).toBe("journals/archive/2026/2026_06_16.org");
  });

  test("read journal respects discovered hidden config", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "logseq", "config.edn"), '{:hidden ["journals/private"]}');
    await mkdir(join(root, "journals", "private"), { recursive: true });
    await writeFile(join(root, "journals", "private", "2026_06_16.md"), "- hidden\n");

    await expect(registeredTools().get("logseq_read_journal")!.execute("id", { graphRoot: root, date: "2026-06-16" })).rejects.toThrow(/Logseq journal not found/);
  });
});
