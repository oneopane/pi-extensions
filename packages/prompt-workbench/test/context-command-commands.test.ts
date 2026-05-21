import { describe, expect, test } from "bun:test";
import { buildContextCommandMap, registerContextCommandCommands } from "../context-command-commands";
import { CORE_PROMPT_COMMANDS } from "../recipe-commands";
import type { ContextCommandLoadResult, LoadedContextCommandSpec } from "../context-command-loader";
import type { PromptContextCommandExportSpec } from "../context-export-types";
import { fakePi } from "../../../test/helpers";

function spec(id: string, command: PromptContextCommandExportSpec["command"]): PromptContextCommandExportSpec {
  return {
    schemaVersion: "prompt.contextCommandExport.v1",
    assetType: "prompt-context-command-export",
    id,
    slug: id,
    title: `${id} title`,
    description: `${id} description`,
    command,
    prompt: { text: `Prepared prompt ${id}.`, argumentInsertion: "append-section" },
    context: {
      mode: "dynamic",
      sources: [{ kind: "file-slice", id: "file", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }] }],
      renderOptions: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true },
    },
    privacy: { mode: "hashes-only" },
    provenance: { exportedAt: "2026-05-20T00:00:00.000Z" },
  };
}

function loaded(spec: PromptContextCommandExportSpec, index: number): LoadedContextCommandSpec {
  return {
    spec,
    source: {
      scope: "env",
      path: `/tmp/context-commands/${index}-${spec.id}.context-command.json`,
      uri: `file:///tmp/context-commands/${index}-${spec.id}.context-command.json`,
      sha256: String(index).padStart(64, "0"),
    },
    validationDiagnostics: [],
  };
}

function loadResult(items: LoadedContextCommandSpec[]): ContextCommandLoadResult {
  const specs = new Map<string, LoadedContextCommandSpec>();
  for (const item of items) specs.set(item.spec.id, item);
  return { specs, loaded: items, diagnostics: [], searchDirs: [] };
}

describe("prompt workbench dynamic context command registration", () => {
  test("builds generated command entries for enabled prompt namespace specs", () => {
    const item = loaded(spec("custom", { enabled: true, name: "prompt:custom", description: "Custom context command" }), 1);
    const result = buildContextCommandMap(loadResult([item]));

    expect(result.entries.map(entry => entry.commandName)).toEqual(["prompt:custom"]);
    expect(result.entries[0]?.description).toBe("Custom context command");
    expect(result.diagnostics).toEqual([]);
  });

  test("skips disabled specs without diagnostics", () => {
    const item = loaded(spec("disabled", { enabled: false, name: "prompt:disabled" }), 1);
    const result = buildContextCommandMap(loadResult([item]));

    expect(result.entries).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });

  test("skips reserved and occupied commands", () => {
    const reserved = loaded(spec("reserved", { enabled: true, name: CORE_PROMPT_COMMANDS[0] }), 1);
    const occupied = loaded(spec("occupied", { enabled: true, name: "prompt:prd" }), 2);
    const result = buildContextCommandMap(loadResult([reserved, occupied]), { occupiedCommands: ["prompt:prd"] });

    expect(result.entries).toEqual([]);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([
      "context-command-reserved",
      "context-command-occupied",
    ]);
  });

  test("uses higher-precedence loaded spec when two specs define the same generated command", () => {
    const lower = loaded(spec("lower", { enabled: true, name: "prompt:same" }), 1);
    const higher = loaded(spec("higher", { enabled: true, name: "prompt:same" }), 2);
    const result = buildContextCommandMap(loadResult([lower, higher]));

    expect(result.entries.map(entry => `${entry.commandName}:${entry.loaded.spec.id}`)).toEqual(["prompt:same:higher"]);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual(["context-command-duplicate"]);
  });

  test("ignores lower-precedence copies of the same spec id", () => {
    const lower = loaded(spec("same-id", { enabled: true, name: "prompt:lower" }), 1);
    const higher = loaded(spec("same-id", { enabled: true, name: "prompt:higher" }), 2);
    const result = buildContextCommandMap(loadResult([lower, higher]));

    expect(result.entries.map(entry => entry.commandName)).toEqual(["prompt:higher"]);
    expect(result.diagnostics).toEqual([]);
  });

  test("skips commands outside the prompt namespace by default", () => {
    const item = loaded(spec("outside", { enabled: true, name: "not-prompt:outside" }), 1);
    const result = buildContextCommandMap(loadResult([item]));

    expect(result.entries).toEqual([]);
    expect(result.diagnostics[0]).toMatchObject({ code: "context-command-invalid-namespace", commandName: "not-prompt:outside" });
  });

  test("can allow non-prompt namespace commands for explicit advanced callers", () => {
    const item = loaded(spec("outside", { enabled: true, name: "outside" }), 1);
    const result = buildContextCommandMap(loadResult([item]), { requirePromptNamespace: false });

    expect(result.entries.map(entry => entry.commandName)).toEqual(["outside"]);
    expect(result.diagnostics).toEqual([]);
  });

  test("registers generated command handlers without overwriting occupied commands", async () => {
    const generated = loaded(spec("generated", { enabled: true, name: "prompt:generated" }), 1);
    const occupied = loaded(spec("occupied", { enabled: true, name: "prompt:prd" }), 2);
    const { pi, commands } = fakePi();
    const calls: string[] = [];

    const result = registerContextCommandCommands(
      pi as any,
      loadResult([generated, occupied]),
      (entry) => async (args) => { calls.push(`${entry.commandName}:${args}`); },
      { occupiedCommands: ["prompt:prd"] },
    );

    expect(commands["prompt:generated"]?.description).toBe("generated description");
    expect(commands["prompt:prd"]).toBeUndefined();
    expect(result.entries).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("context-command-occupied");

    await commands["prompt:generated"].handler("runtime args", {});
    expect(calls).toEqual(["prompt:generated:runtime args"]);
  });
});
