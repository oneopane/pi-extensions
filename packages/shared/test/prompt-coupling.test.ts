import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function listTypeScriptFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listTypeScriptFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
  }
  return files;
}

describe("shared package boundaries", () => {
  test("prompt source does not import PAM or Prompt Workbench", async () => {
    const promptSourceDir = join(import.meta.dir, "..", "src", "prompt");
    const banned = /(@oneopane\/persistent-agent-mesh|@oneopane\/prompt-workbench|packages\/pam|packages\/prompt-workbench|\.\.\/\.\.\/pam|\.\.\/\.\.\/prompt-workbench)/;
    const offenders: string[] = [];

    for (const file of await listTypeScriptFiles(promptSourceDir)) {
      const text = await readFile(file, "utf8");
      if (banned.test(text)) offenders.push(file);
    }

    expect(offenders).toEqual([]);
  });

  test("shared source has no PAM-specific coupling", async () => {
    const sourceDir = join(import.meta.dir, "..", "src");
    const banned = /(@oneopane\/persistent-agent-mesh|packages\/pam|\.\.\/\.\.\/pam|persistent-agent-mesh|Persistent Agent Mesh|PAM_SESSION_ROOTS|importPam|\bpam\b)/i;
    const offenders: string[] = [];

    for (const file of await listTypeScriptFiles(sourceDir)) {
      const text = await readFile(file, "utf8");
      if (banned.test(text)) offenders.push(file);
    }

    expect(offenders).toEqual([]);
  });
});
