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
    await mkdir(join(g.root, "logseq"), { recursive: true });
    await writeFile(join(g.root, "logseq", "config.edn"), "{:file/name-format :triple-lowbar}");
    await writeFile(join(g.pagesDir, "Inbox.md"), "- hi\n");
    await writeFile(join(g.pagesDir, "Projects___Pi.md"), "- build\n");
    const pages = await listPageFiles(g);
    expect(pages.map((page) => page.title)).toEqual(["Inbox", "Projects/Pi"]);
    expect((await findPageFile(g, "projects/pi"))?.fileName).toBe("Projects___Pi.md");
  });

  test("recursively resolves page files under pages", async () => {
    const g = await graph();
    await mkdir(join(g.root, "logseq"), { recursive: true });
    await writeFile(join(g.root, "logseq", "config.edn"), "{:file/name-format :triple-lowbar}");
    await mkdir(join(g.pagesDir, "nested"), { recursive: true });
    await writeFile(join(g.pagesDir, "nested", "Deep___Page.md"), "- hi\n");

    const page = await findPageFile(g, "deep/page");

    expect(page?.fileName).toBe("Deep___Page.md");
    expect(page?.path).toBe(join(g.pagesDir, "nested", "Deep___Page.md"));
  });

  test("honors hidden config when resolving pages", async () => {
    const g = await graph();
    await mkdir(join(g.root, "logseq"), { recursive: true });
    await mkdir(join(g.pagesDir, "private"), { recursive: true });
    await writeFile(join(g.root, "logseq", "config.edn"), '{:hidden ["/pages/private"]}');
    await writeFile(join(g.pagesDir, "Visible.md"), "- shown\n");
    await writeFile(join(g.pagesDir, "private", "Secret.md"), "- hidden\n");

    expect((await listPageFiles(g)).map((page) => page.title)).toEqual(["Visible"]);
    expect(await findPageFile(g, "Secret")).toBeUndefined();
  });

  test("uses configured legacy filename format", async () => {
    const g = await graph();
    await mkdir(join(g.root, "logseq"), { recursive: true });
    await writeFile(join(g.root, "logseq", "config.edn"), "{:file/name-format :legacy}");
    await writeFile(join(g.pagesDir, "Area.Topic.md"), "- hi\n");

    expect((await findPageFile(g, "area/topic"))?.fileName).toBe("Area.Topic.md");
  });

  test("can resolve by title property near top of file", async () => {
    const g = await graph();
    await writeFile(join(g.pagesDir, "opaque.md"), "title:: Human Title\n- hi\n");
    expect((await findPageFile(g, "human title"))?.fileName).toBe("opaque.md");
  });
});
