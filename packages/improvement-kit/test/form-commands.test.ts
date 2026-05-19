import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { installImprovementKit } from "../src/sdk";

const require = createRequire(import.meta.url);
const zodUrl = pathToFileURL(require.resolve("zod")).href;

describe("/form commands", () => {
  test("prints skeleton, validates input, and collects Zod schemas through editor", async () => {
    const notifications: string[] = [];
    const commands: Record<string, any> = {};
    const pi = { on() {}, getCommands: () => [], getAllTools: () => [], registerTool() {}, registerCommand: (name: string, command: any) => { commands[name] = command; } };
    const root = await mkdtemp(join(tmpdir(), "improvement-kit-form-command-test-"));
    installImprovementKit(pi as any, { storeDir: join(root, "store") });
    const schemaPath = join(root, "schema.ts");
    const inputPath = join(root, "input.json");
    await writeFile(schemaPath, `import { z } from ${JSON.stringify(zodUrl)}; export default z.object({ name: z.string() });\n`);
    await writeFile(inputPath, JSON.stringify({ name: "Ada" }));
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message), editor: async () => JSON.stringify({ name: "Grace" }) } };

    await commands.form.handler(`skeleton --schema ${schemaPath}`, ctx);
    await commands.form.handler(`validate --schema ${schemaPath} --input ${inputPath}`, ctx);
    await commands.form.handler(`collect --schema ${schemaPath} --title "Name"`, ctx);

    expect(notifications.some(m => m.includes('"name": ""'))).toBe(true);
    expect(notifications).toContain("Input is valid.");
    expect(notifications.some(m => m.includes('"Grace"'))).toBe(true);
  });
});
