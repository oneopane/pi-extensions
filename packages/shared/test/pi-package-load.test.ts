import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";

const repoRoot = resolve(import.meta.dir, "..", "..", "..");

function repoRelative(path: string): string {
  return relative(repoRoot, path).replaceAll("\\", "/");
}

describe("Pi package extension loading", () => {
  test("loads all root package extension entrypoints with Pi's DefaultResourceLoader", async () => {
    const agentDir = await mkdtemp(join(tmpdir(), "pi-package-load-test-"));
    try {
      const loader = new DefaultResourceLoader({
        cwd: repoRoot,
        agentDir,
        settingsManager: SettingsManager.inMemory(),
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
        additionalExtensionPaths: [repoRoot],
      });

      await loader.reload();
      const result = loader.getExtensions();
      const loaded = result.extensions.map(extension => repoRelative(extension.resolvedPath)).sort();

      const manifest = JSON.parse(await readFile(join(repoRoot, "package.json"), "utf8"));
      const expected = manifest.pi.extensions.map((entry: string) => repoRelative(resolve(repoRoot, entry))).sort();

      expect(result.errors).toEqual([]);
      expect(loaded).toEqual(expected);
    } finally {
      await rm(agentDir, { recursive: true, force: true });
    }
  }, 15000);
});
