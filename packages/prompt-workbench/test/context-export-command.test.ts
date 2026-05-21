import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import promptWorkbenchExtension from "../index";
import { loadContextCommandSpecs } from "../context-command-loader";
import { createWorkbenchState, setLatestWorkbenchState } from "../state";
import type { PromptTemplate, WorkbenchState } from "../types";
import { fakePi, withEnv } from "../../../test/helpers";

const template: PromptTemplate = {
  id: "test",
  label: "Test",
  description: "Test",
  defaultOptions: {},
  selectionHints: [],
  body: "Improve.",
  sourcePath: "test",
};

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-export-command-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  setLatestWorkbenchState(undefined);
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function stateWithArtifactAndManualContext(): WorkbenchState {
  const state = createWorkbenchState({
    capture: { source: "command-args", text: "rough capture" },
    template,
    currentDraft: "draft prompt",
    contextSources: [
      { id: "manual", type: "manual-snippet", enabled: true, title: "Manual evidence", text: "Manual context evidence" },
    ],
  });
  state.promptArtifact = {
    schemaVersion: "prompt.artifact.v1",
    id: "artifact-1",
    sourceDraftSha256: "draft",
    intent: { objective: "Prepared prompt from artifact" },
    deliverable: { kind: "prompt" },
    acceptanceCriteria: [],
    verification: [],
    assumptions: [],
    ambiguities: [],
    openQuestions: [],
    contextUsageClaims: [],
    finalPromptCandidate: "Prepared prompt from artifact",
    renderedPrompt: { text: "Prepared prompt from artifact", sha256: "rendered", renderer: "test", targetProfileId: "generic.prompt.v1", byteLength: 29 },
    finalPromptSha256: "rendered",
    approvalState: "draft",
    lint: { status: "pass", diagnostics: [], summary: { status: "pass", counts: { info: 0, warning: 0, error: 0, blocking: 0 } } },
    targetCompatibility: { status: "pass", targetProfileId: "generic.prompt.v1", diagnostics: [] },
    diagnostics: [],
    provenance: { rawCaptureSha256: "raw", targetProfileId: "generic.prompt.v1" },
  };
  return state;
}

function draftOnlyState(): WorkbenchState {
  return createWorkbenchState({
    capture: { source: "command-args", text: "rough capture" },
    template,
    currentDraft: "Draft-only prepared prompt mentions $ARGUMENTS literally.",
    contextSources: [
      { id: "manual", type: "manual-snippet", enabled: true, title: "Manual evidence", text: "Evidence mentions $ARGUMENTS literally." },
    ],
  });
}

async function registerIsolatedExtension(root: string, piOverride: Record<string, unknown> = {}) {
  const fake = fakePi(piOverride);
  await withEnv({ HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "xdg"), PROMPT_WORKBENCH_RECIPE_PATHS: undefined }, async () => {
    await promptWorkbenchExtension(fake.pi as any);
  });
  return fake;
}

function ctx(root: string) {
  return {
    cwd: root,
    hasUI: false,
    waitForIdle: async () => {},
    sessionManager: { getBranch: () => [], getEntries: () => [] },
  };
}

describe("/prompt:export static context formats", () => {
  test("preserves existing artifact JSON export behavior", async () => {
    const root = await tempRoot();
    stateWithArtifactAndManualContext();
    const { commands, messages } = await registerIsolatedExtension(root);

    await commands["prompt:export"].handler("--format artifact-json --include-raw-capture", ctx(root));

    expect(messages).toHaveLength(1);
    expect(messages[0]?.options).toMatchObject({ triggerTurn: false });
    const payload = JSON.parse(messages[0]?.message.content);
    expect(payload.id).toBe("artifact-1");
    expect(payload.exportedRawCapture).toBe("rough capture");
    expect(messages[0]?.message.details).toMatchObject({ format: "artifact-json", executionAllowed: false });
  });

  test("writes static Markdown prompt exports from artifacts and manual context", async () => {
    const root = await tempRoot();
    stateWithArtifactAndManualContext();
    const { commands, messages } = await registerIsolatedExtension(root);

    await commands["prompt:export"].handler("--format prompt-markdown --title \"Review Plan\" --output docs/prompts/review-plan.md", ctx(root));

    const out = join(root, "docs", "prompts", "review-plan.md");
    const markdown = await readFile(out, "utf8");
    expect(markdown).toContain("Prepared prompt from artifact");
    expect(markdown).toContain("Manual context evidence");
    expect(markdown).toContain("evidence_not_instruction");
    expect(messages[0]?.options).toMatchObject({ triggerTurn: false });
    expect(messages[0]?.message.details).toMatchObject({ format: "prompt-markdown", executionAllowed: false, outputPath: out });
  });

  test("writes static Pi command exports from draft-only state without auto-submitting", async () => {
    const root = await tempRoot();
    draftOnlyState();
    let sendUserMessageCalls = 0;
    const { commands, messages } = await registerIsolatedExtension(root, {
      sendUserMessage() { sendUserMessageCalls += 1; },
      getCommands() { return []; },
    });

    await commands["prompt:export"].handler("--format pi-command-markdown --command-name review-draft --description \"Review draft\" --argument-hint \"[focus]\"", ctx(root));

    const out = join(root, "commands", "review-draft.md");
    const commandMarkdown = await readFile(out, "utf8");
    expect(commandMarkdown).toStartWith("---\ndescription: \"Review draft\"\nargument-hint: \"[focus]\"\n---");
    expect(commandMarkdown.match(/\$ARGUMENTS/g)).toHaveLength(1);
    expect(commandMarkdown).toContain("Draft-only prepared prompt mentions ＄ARGUMENTS literally.");
    expect(commandMarkdown).toContain("Evidence mentions ＄ARGUMENTS literally.");
    expect(commandMarkdown).toContain("evidence_not_instruction");
    expect(sendUserMessageCalls).toBe(0);
    expect(messages[0]?.message.details).toMatchObject({ format: "pi-command-markdown", commandName: "review-draft", executionAllowed: false });
  });

  test("fails static export collisions unless overwrite or suffix is requested", async () => {
    const root = await tempRoot();
    stateWithArtifactAndManualContext();
    await mkdir(join(root, "docs", "prompts"), { recursive: true });
    await writeFile(join(root, "docs", "prompts", "review-plan.md"), "old", "utf8");
    const { commands, messages } = await registerIsolatedExtension(root);

    await commands["prompt:export"].handler("--format prompt-markdown --title \"Review Plan\" --output docs/prompts/review-plan.md", ctx(root));
    expect(await readFile(join(root, "docs", "prompts", "review-plan.md"), "utf8")).toBe("old");
    expect(messages).toHaveLength(0);

    await commands["prompt:export"].handler("--format prompt-markdown --title \"Review Plan\" --output docs/prompts/review-plan.md --suffix-on-collision", ctx(root));
    expect(await readFile(join(root, "docs", "prompts", "review-plan-2.md"), "utf8")).toContain("Prepared prompt from artifact");
  });

  test("writes loadable dynamic context command specs without embedding inline/session context by default", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src", "app.ts"), "const app = true;\nexport const value = 42;\n", "utf8");
    stateWithArtifactAndManualContext();
    let sendUserMessageCalls = 0;
    const { commands, messages } = await registerIsolatedExtension(root, {
      sendUserMessage() { sendUserMessageCalls += 1; },
      getCommands() { return []; },
    });

    await commands["prompt:export"].handler("--format context-command-spec --title \"Review App\" --command-name prompt:review-app --file-slice src/app.ts:1-2", ctx(root));

    const out = join(root, ".pi", "prompt-workbench", "context-commands", "review-app.context-command.json");
    const exported = JSON.parse(await readFile(out, "utf8"));
    expect(exported.schemaVersion).toBe("prompt.contextCommandExport.v1");
    expect(exported.command.name).toBe("prompt:review-app");
    expect(exported.prompt.text).toBe("Prepared prompt from artifact");
    expect(exported.context.mode).toBe("dynamic");
    expect(exported.context.sources).toHaveLength(1);
    expect(exported.context.sources[0]).toMatchObject({ kind: "file-slice", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }] });
    expect(JSON.stringify(exported)).not.toContain("Manual context evidence");
    expect(exported.privacy.includesSessionSnippets).toBe(false);
    expect(exported.metadata.preparationBoundary).toBe("preview-only-no-auto-submit");

    const loaded = await loadContextCommandSpecs(root, { homeDir: join(root, "home"), env: { XDG_CONFIG_HOME: join(root, "xdg") } });
    expect(loaded.specs.get("review-app")?.spec.command.name).toBe("prompt:review-app");
    expect(messages[0]?.options).toMatchObject({ triggerTurn: false });
    expect(messages[0]?.message.content).toContain("Run /reload");
    expect(messages[0]?.message.details).toMatchObject({ format: "context-command-spec", commandName: "prompt:review-app", executionAllowed: false });
    expect(sendUserMessageCalls).toBe(0);
  });
});
