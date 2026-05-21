import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveGraphRoot } from "../src/graph";
import { searchGraph } from "../src/search";

const roots: string[] = [];
async function graph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-search-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await writeFile(join(root, "pages", "Inbox.md"), "- TODO capture\n- later\n");
  await writeFile(join(root, "journals", "2026_06_15.md"), "- todo journal\n");
  return resolveGraphRoot(root);
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Logseq search", () => {
  test("finds case-insensitive matches in pages and journals", async () => {
    const result = await searchGraph(await graph(), "todo");
    expect(result.matches.map((match) => match.path)).toEqual(["journals/2026_06_15.md", "pages/Inbox.md"]);
  });

  test("truncates at limit", async () => {
    const result = await searchGraph(await graph(), "todo", 1);
    expect(result.matches).toHaveLength(1);
    expect(result.truncated).toBe(true);
  });
});
