import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveGraphRoot } from "../src/graph";
import { safeJoinExisting, safeJoinForCreate } from "../src/paths";

const tempRoots: string[] = [];

async function makeGraph() {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-paths-"));
  tempRoots.push(root);
  await mkdir(join(root, "pages"), { recursive: true });
  await mkdir(join(root, "journals"), { recursive: true });
  await mkdir(join(root, "logseq"), { recursive: true });
  return resolveGraphRoot(root);
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Logseq path safety", () => {
  test("joins existing paths inside graph root", async () => {
    const graph = await makeGraph();
    await writeFile(join(graph.root, "pages", "Inbox.md"), "- hello\n");
    await expect(safeJoinExisting(graph, "pages/Inbox.md")).resolves.toBe(join(graph.root, "pages", "Inbox.md"));
  });

  test("rejects traversal attempts", async () => {
    const graph = await makeGraph();
    await expect(safeJoinExisting(graph, "../outside.md")).rejects.toThrow(/traversal/);
  });

  test("rejects absolute paths", async () => {
    const graph = await makeGraph();
    await expect(safeJoinExisting(graph, "/tmp/outside.md")).rejects.toThrow(/Absolute paths/);
  });

  test("rejects symlink escapes", async () => {
    const graph = await makeGraph();
    const outside = await mkdtemp(join(tmpdir(), "pi-logseq-outside-"));
    tempRoots.push(outside);
    await writeFile(join(outside, "secret.md"), "secret");
    await symlink(join(outside, "secret.md"), join(graph.root, "pages", "secret-link.md"));
    await expect(safeJoinExisting(graph, "pages/secret-link.md")).rejects.toThrow(/escapes/);
  });

  test("allows create paths only when parent remains inside graph", async () => {
    const graph = await makeGraph();
    await expect(safeJoinForCreate(graph, "pages/New.md")).resolves.toBe(join(graph.root, "pages", "New.md"));
    await expect(safeJoinForCreate(graph, "pages/../New.md")).rejects.toThrow(/traversal/);
  });
});
