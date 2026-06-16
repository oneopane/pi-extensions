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
  await mkdir(join(root, "logseq"), { recursive: true });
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

  test("discovers recursive page and journal files", async () => {
    const root = await graph();
    await mkdir(join(root.root, "pages", "Projects"), { recursive: true });
    await mkdir(join(root.root, "journals", "archive", "2026"), { recursive: true });
    await writeFile(join(root.root, "pages", "Projects", "Nested.md"), "recursive needle page\n");
    await writeFile(join(root.root, "journals", "archive", "2026", "2026_06_16.md"), "recursive needle journal\n");

    const result = await searchGraph(root, "recursive needle");

    expect(result.matches.map((match) => match.path)).toEqual(["journals/archive/2026/2026_06_16.md", "pages/Projects/Nested.md"]);
  });

  test("searches markdown and org files", async () => {
    const root = await graph();
    await writeFile(join(root.root, "pages", "Reference.markdown"), "format needle markdown\n");
    await writeFile(join(root.root, "journals", "2026-06-16.org"), "format needle org\n");

    const result = await searchGraph(root, "format needle");

    expect(result.matches.map((match) => match.path)).toEqual(["journals/2026-06-16.org", "pages/Reference.markdown"]);
  });

  test("respects hidden config when discovering search files", async () => {
    const root = await graph();
    await writeFile(join(root.root, "logseq", "config.edn"), '{:hidden ["pages/private" "journals/private"]}');
    await mkdir(join(root.root, "pages", "private"), { recursive: true });
    await mkdir(join(root.root, "journals", "private"), { recursive: true });
    await writeFile(join(root.root, "pages", "private", "Secret.md"), "hidden needle page\n");
    await writeFile(join(root.root, "journals", "private", "2026_06_16.md"), "hidden needle journal\n");
    await writeFile(join(root.root, "pages", "Public.md"), "hidden needle public\n");

    const result = await searchGraph(root, "hidden needle");

    expect(result.matches.map((match) => match.path)).toEqual(["pages/Public.md"]);
  });
});
