import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileStemToTitle, findPageFile, listPageFiles, titleToFileStem, titleToPageFileName } from "../src/filename";
import { resolveGraphRoot } from "../src/graph";

const roots: string[] = [];
async function graph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-filename-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  return resolveGraphRoot(root);
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Logseq filename helpers", () => {
  test("maps namespaced page titles to triple-lowbar file stems", () => {
    expect(titleToFileStem("Projects/Pi/Logseq")).toBe("Projects___Pi___Logseq");
    expect(fileStemToTitle("Projects___Pi___Logseq")).toBe("Projects/Pi/Logseq");
  });

  test("sanitizes reserved characters for new page files", () => {
    expect(titleToPageFileName('Bad: <Name>?')).toBe("Bad_ _Name_.md");
  });

  test("lists and resolves existing page files", async () => {
    const g = await graph();
    await writeFile(join(g.pagesDir, "Inbox.md"), "- hi\n");
    await writeFile(join(g.pagesDir, "Projects___Pi.md"), "- build\n");
    const pages = await listPageFiles(g);
    expect(pages.map((page) => page.title)).toEqual(["Inbox", "Projects/Pi"]);
    expect((await findPageFile(g, "projects/pi"))?.fileName).toBe("Projects___Pi.md");
  });

  test("can resolve by title property near top of file", async () => {
    const g = await graph();
    await writeFile(join(g.pagesDir, "opaque.md"), "title:: Human Title\n- hi\n");
    expect((await findPageFile(g, "human title"))?.fileName).toBe("opaque.md");
  });
});
