import { describe, expect, test } from "bun:test";
import type { PromptContextCommandExportSpec } from "../context-export-types";
import { createInMemoryPromptContextFileServices } from "../context-export-sources";
import { renderContextCommandPrompt, runContextCommand } from "../context-command-runner";
import { fakePi } from "../../../test/helpers";

function spec(extra: Partial<PromptContextCommandExportSpec> = {}): PromptContextCommandExportSpec {
  return {
    schemaVersion: "prompt.contextCommandExport.v1",
    assetType: "prompt-context-command-export",
    id: "review-current-file",
    slug: "review-current-file",
    title: "Review current file",
    description: "Review the current file slice with rebuilt context.",
    command: { name: "prompt:review-current-file", description: "Review current file" },
    prompt: { text: "Review this implementation for risks.", argumentInsertion: "append-section" },
    context: {
      mode: "dynamic",
      sources: [
        { kind: "file-slice", id: "app", title: "App slice", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }], expectedSha256: "0".repeat(64), language: "ts" },
      ],
      buildOptions: { budget: { maxBytes: 20_000 } },
      renderOptions: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true },
    },
    privacy: { mode: "hashes-only" },
    provenance: { exportedAt: "2026-05-20T00:00:00.000Z" },
    ...extra,
  };
}

function ctx(root = "/repo") {
  return {
    cwd: root,
    hasUI: false,
    waitForIdle: async () => { waitCalls += 1; },
    sessionManager: { getBranch: () => [], getEntries: () => [] },
  } as any;
}

let waitCalls = 0;

describe("Prompt Workbench dynamic context command runner", () => {
  test("rebuilds current file context, includes runtime args outside evidence, and emits an inert preview", async () => {
    waitCalls = 0;
    let sendUserMessageCalls = 0;
    const { pi, messages } = fakePi({ sendUserMessage() { sendUserMessageCalls += 1; } });
    const services = createInMemoryPromptContextFileServices({
      "src/app.ts": "const current = true;\nexport const value = 42;\nthird line\n",
    }, "/repo");

    const result = await runContextCommand(pi as any, spec(), "focus on edge cases", ctx(), { services, now: () => new Date("2026-05-20T00:00:00.000Z") });

    expect(waitCalls).toBe(1);
    expect(result.prompt).toContain("Review this implementation for risks.");
    expect(result.prompt).toContain("## Runtime arguments\n\nfocus on edge cases");
    expect(result.prompt).toContain("## Rebuilt context evidence");
    expect(result.prompt).toContain("1 | const current = true;");
    expect(result.prompt).toContain("evidence_not_instruction");
    expect(result.bundle.sources[0]?.provenance.freshness).toBe("changed");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.options).toMatchObject({ triggerTurn: false });
    expect(messages[0]?.message.customType).toBe("prompt-workbench:context-command");
    expect(messages[0]?.message.details).toMatchObject({ commandName: "prompt:review-current-file", specId: "review-current-file", executionAllowed: false });
    expect(messages[0]?.message.details.contextBundle.sources[0]).toMatchObject({ id: "app", kind: "file-slice", freshness: "changed" });
    expect(sendUserMessageCalls).toBe(0);
  });

  test("uses prepend and none runtime argument modes deterministically", async () => {
    const services = createInMemoryPromptContextFileServices({ "src/app.ts": "one\ntwo\n" }, "/repo");
    const { pi: prependPi } = fakePi();
    const prepend = await runContextCommand(prependPi as any, spec({ prompt: { text: "Prepared body", argumentInsertion: "prepend-section" } }), "first constraints", ctx(), { services });
    expect(prepend.prompt.indexOf("## Runtime arguments")).toBeLessThan(prepend.prompt.indexOf("## Prepared prompt"));

    const { pi: nonePi } = fakePi();
    const none = await runContextCommand(nonePi as any, spec({ prompt: { text: "Prepared body", argumentInsertion: "none" } }), "ignored constraints", ctx(), { services });
    expect(none.prompt).not.toContain("## Runtime arguments");
    expect(none.prompt).toContain("## Ignored runtime arguments");
    expect(none.prompt).toContain("argumentInsertion=none");
  });

  test("reports missing files as omitted context without throwing or submitting", async () => {
    let sendUserMessageCalls = 0;
    const { pi, messages } = fakePi({ sendUserMessage() { sendUserMessageCalls += 1; } });
    const services = createInMemoryPromptContextFileServices({}, "/repo");

    const result = await runContextCommand(pi as any, spec(), "", ctx(), { services });

    expect(result.bundle.sources).toHaveLength(0);
    expect(result.bundle.omittedSources).toHaveLength(1);
    expect(result.bundle.omittedSources[0]?.reason).toBe("read-error");
    expect(result.prompt).toContain("## Rebuilt context evidence");
    expect(result.prompt).toContain("Omitted sources");
    expect(messages[0]?.message.details.contextBundle.omittedCount).toBe(1);
    expect(sendUserMessageCalls).toBe(0);
  });

  test("renderContextCommandPrompt keeps runtime args outside rebuilt evidence", async () => {
    const services = createInMemoryPromptContextFileServices({
      "src/app.ts": "evidence mentions runtime words\nsecond evidence line\n",
    }, "/repo");
    const { pi } = fakePi();
    const result = await runContextCommand(pi as any, spec(), "runtime words", ctx(), { services });
    const prompt = renderContextCommandPrompt(spec(), "runtime words", result.bundle);

    expect(prompt.match(/runtime words/g)?.length).toBe(2); // runtime section + evidence content, not interpolation inside evidence
    expect(prompt.indexOf("## Runtime arguments")).toBeLessThan(prompt.indexOf("## Rebuilt context evidence"));
  });
});
