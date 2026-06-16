import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { getDirectPageBlocks, indexDirectGraphBlocks, searchDirectBlocks } from "../src/directGraphIndex";
import { resolveGraphRoot } from "../src/graph";

const roots: string[] = [];

async function makeGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-index-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await mkdir(join(root, "logseq"), { recursive: true });
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("direct graph block index", () => {
  test("parses Markdown blocks with nesting, refs, tags, properties, and markers", async () => {
    const root = await makeGraph();
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    await writeFile(
      join(root, "pages", "Project.md"),
      [`- TODO parent [[Area]] #work`, `  id:: ${uuid}`, `  - child references ((${uuid}))`, `    tags:: [[Child Tag]]`, `- DONE second`].join("\n"),
    );
    const graph = await resolveGraphRoot(root);
    const page = await getDirectPageBlocks(graph, "Project");

    expect(page?.blocks).toHaveLength(2);
    expect(page?.blocks[0]).toMatchObject({ marker: "TODO", refs: ["Area"], tags: ["work"], uuid });
    expect(page?.blocks[0].children[0]).toMatchObject({ blockRefs: [uuid], refs: ["Child Tag"] });
    expect(page?.blocks[1]).toMatchObject({ marker: "DONE", content: "DONE second" });
  });

  test("parses parser metadata additively", async () => {
    const root = await makeGraph();
    const uuid = "123e4567-e89b-12d3-a456-426614174001";
    await mkdir(join(root, "pages", "Projects"), { recursive: true });
    await writeFile(
      join(root, "pages", "Projects", "Parser.md"),
      [
        "aliases:: Parser Index, Parsing",
        "tags:: #logseq [[Direct Graph]]",
        "- TODO [#A] ship parser SCHEDULED: <2026-06-16 Tue> DEADLINE: <2026-06-17 Wed> [[Milestone]]",
        `  id:: ${uuid}`,
      ].join("\n"),
    );
    const graph = await resolveGraphRoot(root);
    const page = await getDirectPageBlocks(graph, "Parser");

    expect(page?.metadata).toMatchObject({ aliases: ["Parser Index", "Parsing"], tags: ["logseq", "Direct Graph"], pathRefs: ["Projects"] });
    expect(page?.blocks[0]).toMatchObject({
      priority: "A",
      scheduled: { raw: "<2026-06-16 Tue>", normalized: "2026-06-16" },
      deadline: { raw: "<2026-06-17 Wed>", normalized: "2026-06-17" },
      refs: ["Projects", "Milestone"],
      uuid,
    });
  });

  test("parses Org headings and properties", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "Org.md"), ["* TODO heading [[Area]]", ":PROPERTIES:", ":CUSTOM_ID: abc", ":Effort: 2", ":END:", "** DONE child"].join("\n"));
    const graph = await resolveGraphRoot(root);
    const page = await getDirectPageBlocks(graph, "Org");

    expect(page?.blocks[0]).toMatchObject({ marker: "TODO", refs: ["Area"], properties: { id: "abc", effort: 2 } });
    expect(page?.blocks[0].children[0]).toMatchObject({ marker: "DONE", content: "DONE child" });
  });

  test("reports duplicate UUIDs across indexed pages", async () => {
    const root = await makeGraph();
    const uuid = "123e4567-e89b-12d3-a456-426614174002";
    await writeFile(join(root, "pages", "One.md"), `- first\n  id:: ${uuid}`);
    await writeFile(join(root, "pages", "Two.md"), `- second\n  id:: ${uuid}`);
    const graph = await resolveGraphRoot(root);
    const pages = await indexDirectGraphBlocks(graph);

    expect(pages.flatMap((page) => page.warnings)).toContainEqual({
      code: "duplicate-uuid",
      uuid,
      blocks: expect.arrayContaining([expect.objectContaining({ page: "One" }), expect.objectContaining({ page: "Two" })]),
    });
  });

  test("searches parsed blocks across pages", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "One.md"), "- Alpha\n  - Beta target");
    await writeFile(join(root, "pages", "Two.md"), "- target again");
    const graph = await resolveGraphRoot(root);
    const result = await searchDirectBlocks(graph, "target", 1);

    expect(result.truncated).toBe(true);
    expect(result.matches).toMatchObject([{ page: "One", lineStart: 2, content: "Beta target" }]);
  });

  test("matches documented direct graph fixture golden", async () => {
    const docsRoot = process.cwd().endsWith("packages/logseq") ? resolve("docs/direct") : resolve("packages/logseq/docs/direct");
    const fixtureRoot = join(docsRoot, "fixtures", "basic-graph");
    const goldenPath = join(docsRoot, "goldens", "basic-index.json");
    const graph = await resolveGraphRoot(fixtureRoot);
    const actual = await indexDirectGraphBlocks(graph);
    const expected = JSON.parse(await readFile(goldenPath, "utf8"));

    expect(actual).toEqual(expected);
  });
});
