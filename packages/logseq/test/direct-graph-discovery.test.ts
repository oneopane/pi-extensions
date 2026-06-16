import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, rm, symlink, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveGraphRoot } from "../src/graph";
import { discoverDirectGraphFiles, journalDayFromTitle, listDirectJournals, listDirectPages, pageTitleFromFile, parseDirectGraphConfig } from "../src/directGraphDiscovery";

const roots: string[] = [];

async function makeGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-direct-"));
  roots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await mkdir(join(root, "logseq"), { recursive: true });
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("direct graph discovery", () => {
  test("parses config subset", () => {
    const config = parseDirectGraphConfig('{:hidden ["private" "/secret"] :file/name-format :triple-lowbar :journal/page-title-format "yyyy_MM_dd"}');
    expect(config.hidden).toEqual(["private", "/secret"]);
    expect(config.fileNameFormat).toBe("triple-lowbar");
    expect(config.journalPageTitleFormat).toBe("yyyy_MM_dd");
  });

  test("derives page titles from Logseq filename formats", () => {
    expect(pageTitleFromFile("foo.bar.md", "legacy")).toBe("foo/bar");
    expect(pageTitleFromFile("foo___bar.md", "triple-lowbar")).toBe("foo/bar");
    expect(pageTitleFromFile("hello%20world.md", "legacy")).toBe("hello world");
    expect(pageTitleFromFile("contents.md", "legacy")).toBe("Contents");
  });

  test("discovers pages and journals while applying ignore rules", async () => {
    const root = await makeGraph();
    await writeFile(join(root, "logseq", "config.edn"), '{:hidden ["private"]}');
    await writeFile(join(root, "pages", "alpha.beta.md"), "- keep");
    await writeFile(join(root, "pages", "ignored.txt"), "ignored");
    await mkdir(join(root, "private"), { recursive: true });
    await writeFile(join(root, "private", "hidden.md"), "- hidden");
    await mkdir(join(root, "logseq", ".recycle"), { recursive: true });
    await writeFile(join(root, "logseq", ".recycle", "old.md"), "- old");
    await writeFile(join(root, "journals", "2026_06_16.md"), "- journal");
    await symlink(join(root, "pages"), join(root, "linked-pages"));

    const graph = await resolveGraphRoot(root);
    const files = await discoverDirectGraphFiles(graph);
    expect(files.map((file) => file.relativePath)).toEqual(["journals/2026_06_16.md", "pages/alpha.beta.md"]);

    const pages = await listDirectPages(graph);
    expect(pages.map((page) => page.title)).toEqual(["alpha/beta"]);

    const journals = await listDirectJournals(graph);
    expect(journals).toMatchObject([{ title: "2026_06_16", journalDay: 20260616 }]);
  });

  test("parses supported journal day title forms", () => {
    expect(journalDayFromTitle("2026_06_16")).toBe(20260616);
    expect(journalDayFromTitle("2026-06-16")).toBe(20260616);
    expect(journalDayFromTitle("Jun 16th, 2026")).toBeUndefined();
  });
});
