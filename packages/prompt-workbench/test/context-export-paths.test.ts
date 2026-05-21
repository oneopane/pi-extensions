import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defaultContextExportCommandName, defaultContextExportRelativePath, resolveContextExportPath, writeContextExportFile } from "../context-export-paths";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-paths-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("Prompt Workbench context export paths", () => {
  test("builds safe default output paths and command names from slugs", () => {
    expect(defaultContextExportRelativePath("prompt-markdown", "Prompt: Plan!")).toBe(join("docs", "prompts", "prompt-plan.md"));
    expect(defaultContextExportRelativePath("pi-command-markdown", "Prompt: Plan!")).toBe(join("commands", "prompt-plan.md"));
    expect(defaultContextExportRelativePath("context-command-spec", "Prompt: Plan!")).toBe(join(".pi", "prompt-workbench", "context-commands", "prompt-plan.context-command.json"));
    expect(defaultContextExportCommandName("pi-command-markdown", "Prompt: Plan!")).toBe("prompt-plan");
    expect(defaultContextExportCommandName("context-command-spec", "Prompt: Plan!")).toBe("prompt:prompt-plan");
  });

  test("resolves default Markdown artifact paths inside the project root", async () => {
    const root = await tempRoot();
    const result = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", slug: "Implementation Plan" });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected path result");
    expect(result.slug).toBe("implementation-plan");
    expect(result.outputPath).toBe(join(root, "docs", "prompts", "implementation-plan.md"));
    expect(result.relativePath).toBe(join("docs", "prompts", "implementation-plan.md"));
    expect(result.commandName).toBeUndefined();
  });

  test("rejects relative traversal outside the project root", async () => {
    const root = await tempRoot();
    const result = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", outputPath: "../outside.md" });

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-output-outside-root", severity: "error" }));
  });

  test("allows explicit absolute output outside the project root only when confirmed", async () => {
    const root = await tempRoot();
    const outside = join(await tempRoot(), "outside.md");

    const rejected = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", outputPath: outside });
    expect(rejected.ok).toBe(false);

    const allowed = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", outputPath: outside, allowAbsoluteOutput: true });
    expect(allowed.ok).toBe(true);
    if (!allowed.ok) throw new Error("expected allowed absolute output");
    expect(allowed.outputPath).toBe(resolve(outside));
    expect(allowed.relativePath).toBeUndefined();
  });

  test("fails on existing files by default and supports overwrite", async () => {
    const root = await tempRoot();
    const file = join(root, "docs", "prompts", "existing.md");
    await mkdir(join(root, "docs", "prompts"), { recursive: true });
    await writeFile(file, "old", "utf8");

    const failed = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", slug: "existing" });
    expect(failed.ok).toBe(false);
    expect(failed.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-output-exists" }));

    const overwritten = await writeContextExportFile({ cwd: root, format: "prompt-markdown", slug: "existing", collisionPolicy: "overwrite", content: "new" });
    expect(overwritten.ok).toBe(true);
    expect(await readFile(file, "utf8")).toBe("new");
    expect(overwritten.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-overwrite", severity: "warning" }));
  });

  test("suffixes paths on file collisions", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "docs", "prompts"), { recursive: true });
    await writeFile(join(root, "docs", "prompts", "plan.md"), "old", "utf8");

    const result = await resolveContextExportPath({ cwd: root, format: "prompt-markdown", slug: "plan", collisionPolicy: "suffix" });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected suffix result");
    expect(result.slug).toBe("plan-2");
    expect(result.outputPath).toBe(join(root, "docs", "prompts", "plan-2.md"));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-output-exists", severity: "info" }));
  });

  test("detects static prompt-template command collisions and suffixes command filenames", async () => {
    const root = await tempRoot();
    const failed = await resolveContextExportPath({
      cwd: root,
      format: "pi-command-markdown",
      slug: "review-plan",
      existingCommands: ["review-plan"],
    });

    expect(failed.ok).toBe(false);
    expect(failed.diagnostics).toContainEqual(expect.objectContaining({ code: "context-export-command-name-collision", commandName: "review-plan" }));

    const suffixed = await resolveContextExportPath({
      cwd: root,
      format: "pi-command-markdown",
      slug: "review-plan",
      existingCommands: ["review-plan"],
      collisionPolicy: "suffix",
    });

    expect(suffixed.ok).toBe(true);
    if (!suffixed.ok) throw new Error("expected static command suffix");
    expect(suffixed.commandName).toBe("review-plan-2");
    expect(suffixed.outputPath).toBe(join(root, "commands", "review-plan-2.md"));
  });

  test("resolves private dynamic context command specs and suffixes prompt namespace command collisions", async () => {
    const root = await tempRoot();
    const result = await resolveContextExportPath({ cwd: root, format: "context-command-spec", slug: "Review Plan" });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected dynamic spec path");
    expect(result.commandName).toBe("prompt:review-plan");
    expect(result.outputPath).toBe(join(root, ".pi", "prompt-workbench", "context-commands", "review-plan.context-command.json"));

    const suffixed = await resolveContextExportPath({
      cwd: root,
      format: "context-command-spec",
      slug: "Review Plan",
      existingCommands: [{ name: "prompt:review-plan" }],
      collisionPolicy: "suffix",
    });

    expect(suffixed.ok).toBe(true);
    if (!suffixed.ok) throw new Error("expected dynamic suffix");
    expect(suffixed.slug).toBe("review-plan-2");
    expect(suffixed.commandName).toBe("prompt:review-plan-2");
    expect(suffixed.outputPath).toBe(join(root, ".pi", "prompt-workbench", "context-commands", "review-plan-2.context-command.json"));
  });

  test("treats explicit directory outputs as destinations for default filenames", async () => {
    const root = await tempRoot();
    const outDir = join(root, "exports");
    await mkdir(outDir, { recursive: true });

    const result = await resolveContextExportPath({ cwd: root, format: "pi-command-markdown", slug: "My Command", outputPath: outDir });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected directory output");
    expect(result.outputPath).toBe(join(outDir, "my-command.md"));
    expect(result.commandName).toBe("my-command");
  });
});
