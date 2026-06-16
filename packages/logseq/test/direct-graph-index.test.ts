import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDirectPageBlocks, searchDirectBlocks } from "../src/directGraphIndex";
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

  test("searches parsed blocks across pages", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "pages", "One.md"), "- Alpha\n  - Beta target");
    await writeFile(join(root, "pages", "Two.md"), "- target again");
    const graph = await resolveGraphRoot(root);
    const result = await searchDirectBlocks(graph, "target", 1);

    expect(result.truncated).toBe(true);
    expect(result.matches).toMatchObject([{ page: "One", lineStart: 2, content: "Beta target" }]);
  });
});
