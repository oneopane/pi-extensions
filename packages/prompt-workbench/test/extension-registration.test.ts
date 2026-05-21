import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import promptWorkbenchExtension from "../index";
import { fakePi, withEnv } from "../../../test/helpers";

const CORE_COMMANDS = ["prompt:export", "prompt:feedback", "prompt:improve", "prompt:recipes", "prompt:refine", "prompt:workbench"];

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-extension-"));
  tempRoots.push(root);
  return root;
}

async function withIsolatedPromptWorkbenchEnv<T>(root: string, options: { recipePaths?: string; contextCommandPaths?: string } | undefined, fn: () => T | Promise<T>): Promise<T> {
  return withEnv({
    HOME: join(root, "home"),
    XDG_CONFIG_HOME: join(root, "xdg"),
    PROMPT_WORKBENCH_RECIPE_PATHS: options?.recipePaths,
    PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: options?.contextCommandPaths,
  }, fn);
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("prompt workbench extension registration", () => {
  test("registers only core prompt commands when no external recipes are installed", async () => {
    const root = await tempRoot();
    const { pi, commands } = fakePi();

    await withIsolatedPromptWorkbenchEnv(root, undefined, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(Object.keys(commands).sort()).toEqual(CORE_COMMANDS.sort());
    expect(commands["prompt:improve"]?.description).toBe("Improve rough notes into a strong prompt");
    expect(commands["prompt:workbench"]?.description).toContain("Open the prompt workbench");
    expect(commands["prompt:refine"]?.description).toContain("correction note");
    expect(Object.keys(commands).filter(name => name.startsWith("clarify:"))).toEqual([]);
  });

  test("registers external recipe commands beside core commands", async () => {
    const root = await tempRoot();
    const recipeDir = join(root, "recipes");
    await mkdir(recipeDir, { recursive: true });
    await writeFile(join(recipeDir, "phase-ten.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "phase-ten",
      label: "Phase Ten",
      description: "Recipe command registration test",
      command: { enabled: true, name: "prompt:phase-ten", description: "Prepare a phase-ten prompt" },
      improvementGuidance: "Improve phase-ten notes.",
    }, null, 2)}\n`);
    await writeFile(join(recipeDir, "prd.recipe.json"), `${JSON.stringify({
      schemaVersion: "prompt.recipe.v1",
      assetType: "recipe",
      id: "prd",
      label: "PRD",
      description: "External PRD recipe",
      command: { enabled: true, name: "prompt:prd", description: "Prepare PRD via installed recipe" },
      improvementGuidance: "Improve PRD notes.",
    }, null, 2)}\n`);

    const { pi, commands } = fakePi();
    await withIsolatedPromptWorkbenchEnv(root, { recipePaths: recipeDir }, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(commands["prompt:phase-ten"]?.description).toBe("Prepare a phase-ten prompt");
    expect(commands["prompt:prd"]?.description).toBe("Prepare PRD via installed recipe");
    expect(commands["prompt:improve"]?.description).toBe("Improve rough notes into a strong prompt");
  });

  test("registers dynamic context commands and runs them as inert previews", async () => {
    const root = await tempRoot();
    const contextCommandDir = join(root, "context-commands");
    await mkdir(contextCommandDir, { recursive: true });
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src", "app.ts"), "const live = true;\nexport const value = 42;\n", "utf8");
    await writeFile(join(contextCommandDir, "review-live.context-command.json"), `${JSON.stringify({
      schemaVersion: "prompt.contextCommandExport.v1",
      assetType: "prompt-context-command-export",
      id: "review-live",
      slug: "review-live",
      title: "Review Live",
      description: "Review live file context",
      command: { enabled: true, name: "prompt:review-live", description: "Review live file context" },
      prompt: { text: "Review the live file context.", argumentInsertion: "append-section" },
      context: {
        mode: "dynamic",
        sources: [{ kind: "file-slice", id: "app", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }], language: "ts" }],
        renderOptions: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true },
      },
      privacy: { mode: "hashes-only" },
      provenance: { exportedAt: "2026-05-20T00:00:00.000Z" },
    }, null, 2)}\n`);
    let sendUserMessageCalls = 0;
    const { pi, commands, messages } = fakePi({ sendUserMessage() { sendUserMessageCalls += 1; } });

    await withIsolatedPromptWorkbenchEnv(root, { contextCommandPaths: contextCommandDir }, async () => {
      await promptWorkbenchExtension(pi as any);
    });

    expect(commands["prompt:review-live"]?.description).toBe("Review live file context");
    await commands["prompt:review-live"].handler("focus risks", { cwd: root, hasUI: false, waitForIdle: async () => {}, sessionManager: { getBranch: () => [], getEntries: () => [] } });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.options).toMatchObject({ triggerTurn: false });
    expect(messages[0]?.message.content).toContain("Review the live file context.");
    expect(messages[0]?.message.content).toContain("focus risks");
    expect(messages[0]?.message.content).toContain("1 | const live = true;");
    expect(messages[0]?.message.details).toMatchObject({ commandName: "prompt:review-live", executionAllowed: false });
    expect(sendUserMessageCalls).toBe(0);
  });
});
