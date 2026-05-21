import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { graphRootCandidates, LOGSEQ_GRAPH_ROOT_ENV, resolveGraph, resolveGraphRoot } from "../src/graph";

const tempRoots: string[] = [];

async function makeTempGraph(parts: string[] = ["pages", "journals", "logseq"]) {
  const root = await mkdtemp(join(tmpdir(), "pi-logseq-graph-"));
  tempRoots.push(root);
  for (const part of parts) await mkdir(join(root, part), { recursive: true });
  return root;
}

afterEach(async () => {
  delete process.env[LOGSEQ_GRAPH_ROOT_ENV];
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Logseq graph resolver", () => {
  test("resolves an explicit graph root", async () => {
    const root = await makeTempGraph();
    const graph = await resolveGraphRoot(root);
    expect(graph.root).toBe(root);
    expect(graph.realRoot).toBeTruthy();
    expect(graph.pagesDir).toBe(join(root, "pages"));
  });

  test("rejects directories that do not look like Logseq graphs", async () => {
    const root = await makeTempGraph([]);
    await expect(resolveGraphRoot(root)).rejects.toThrow(/does not look like a Logseq graph/);
  });

  test("uses explicit root before environment root", async () => {
    const explicit = await makeTempGraph(["pages"]);
    const env = await makeTempGraph(["journals"]);
    process.env[LOGSEQ_GRAPH_ROOT_ENV] = env;
    const graph = await resolveGraph({ graphRoot: explicit });
    expect(graph.root).toBe(explicit);
  });

  test("deduplicates graph root candidates", () => {
    process.env[LOGSEQ_GRAPH_ROOT_ENV] = "/tmp/example";
    expect(graphRootCandidates({ graphRoot: "/tmp/example" }).filter((candidate) => candidate === "/tmp/example")).toHaveLength(1);
  });
});
