import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { loadContextCommandSpecs, renderContextCommandSpecsDoctor } from "../context-command-loader";
import { getContextCommandSearchDirs, splitContextCommandPathList } from "../context-command-paths";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-context-commands-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function spec(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: "prompt.contextCommandExport.v1",
    assetType: "prompt-context-command-export",
    id,
    slug: id,
    title: `${id} title`,
    description: `${id} description`,
    command: { name: `prompt:${id}`, description: `Run ${id}` },
    prompt: { text: `Prepared prompt ${id}.`, argumentInsertion: "append-section" },
    context: {
      mode: "dynamic",
      sources: [{ kind: "file-slice", id: "file", path: "src/app.ts", ranges: [{ startLine: 1, endLine: 2 }] }],
      renderOptions: { format: "markdown", includeHeader: true, includeOmitted: true, lineNumbers: true },
    },
    privacy: { mode: "hashes-only" },
    provenance: { exportedAt: "2026-05-20T00:00:00.000Z" },
    ...extra,
  };
}

async function writeJson(dir: string, name: string, value: unknown): Promise<string> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, name);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return path;
}

async function writeText(dir: string, name: string, value: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, name);
  await writeFile(path, value, "utf8");
  return path;
}

describe("prompt workbench context command paths", () => {
  test("returns default dirs plus env and explicit paths in precedence order", async () => {
    const root = await tempRoot();
    const cwd = join(root, "project");
    const home = join(root, "home");
    const envA = join(root, "env-a");
    const envB = join(root, "env-b");
    const explicit = join(root, "explicit");

    const dirs = getContextCommandSearchDirs(cwd, {
      homeDir: home,
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: `${envA}${delimiter}${envB}`,
      },
      contextCommandPaths: [explicit],
    });

    expect(dirs.map(dir => dir.source)).toEqual(["xdg", "pi-global", "project", "env", "env", "explicit"]);
    expect(dirs.map(dir => dir.precedence)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(dirs.at(-1)?.dir).toBe(resolve(explicit));
  });

  test("splits configured context command paths using the platform delimiter", async () => {
    const root = await tempRoot();
    expect(splitContextCommandPathList(`${join(root, "a")}${delimiter}${join(root, "b")}`, root)).toEqual([
      resolve(join(root, "a")),
      resolve(join(root, "b")),
    ]);
  });
});

describe("prompt workbench context command loader", () => {
  test("returns an empty map when no context command dirs exist", async () => {
    const root = await tempRoot();
    const result = await loadContextCommandSpecs(join(root, "project"), {
      homeDir: join(root, "home"),
      env: { XDG_CONFIG_HOME: join(root, "xdg") },
    });

    expect(result.specs.size).toBe(0);
    expect(result.loaded).toHaveLength(0);
    expect(result.diagnostics).toEqual([]);
  });

  test("loads valid JSON specs and records source metadata", async () => {
    const root = await tempRoot();
    const xdgDir = join(root, "xdg", "pi", "prompt-workbench", "context-commands");
    const specPath = await writeJson(xdgDir, "review.context-command.json", spec("review"));
    await writeText(xdgDir, "ignored.json", "{}");

    const result = await loadContextCommandSpecs(join(root, "project"), {
      homeDir: join(root, "home"),
      env: { XDG_CONFIG_HOME: join(root, "xdg") },
    });

    const loaded = result.specs.get("review");
    expect(result.specs.size).toBe(1);
    expect(loaded?.spec.command.name).toBe("prompt:review");
    expect(loaded?.spec.context.sources[0]?.kind).toBe("file-slice");
    expect(loaded?.source.scope).toBe("global");
    expect(loaded?.source.path).toBe(resolve(specPath));
    expect(loaded?.source.uri).toStartWith("file:");
    expect(loaded?.source.sha256).toHaveLength(64);
    expect(loaded?.spec.provenance.source?.path).toBe(resolve(specPath));
  });

  test("reports parse diagnostics and skips malformed JSON", async () => {
    const root = await tempRoot();
    const envDir = join(root, "env-context-commands");
    await writeText(envDir, "bad.context-command.json", "{ bad json");

    const result = await loadContextCommandSpecs(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: envDir,
      },
    });

    expect(result.specs.size).toBe(0);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "invalid-context-command-json", path: join(envDir, "bad.context-command.json") }));
  });

  test("reports validation diagnostics and skips invalid specs", async () => {
    const root = await tempRoot();
    const envDir = join(root, "env-context-commands");
    await writeJson(envDir, "invalid.context-command.json", {
      schemaVersion: "prompt.contextCommandExport.v1",
      assetType: "prompt-context-command-export",
      id: "invalid",
      title: "Invalid",
      prompt: { text: "x" },
      context: { mode: "dynamic", sources: [{ kind: "file-slice", path: "src/app.ts" }] },
      privacy: { mode: "hashes-only" },
      provenance: {},
    });

    const result = await loadContextCommandSpecs(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: envDir,
      },
    });

    expect(result.specs.size).toBe(0);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: "invalid-context-command",
      fieldPath: "$.context.sources[0].ranges",
      specId: "invalid",
    }));
  });

  test("higher-precedence context command dirs override lower-precedence spec IDs", async () => {
    const root = await tempRoot();
    const cwd = join(root, "project");
    const xdgDir = join(root, "xdg", "pi", "prompt-workbench", "context-commands");
    const projectDir = join(cwd, ".pi", "prompt-workbench", "context-commands");
    const envDir = join(root, "env-context-commands");

    await writeJson(xdgDir, "same.context-command.json", spec("same", { title: "XDG" }));
    await writeJson(projectDir, "same.context-command.json", spec("same", { title: "Project" }));
    await writeJson(envDir, "same.context-command.json", spec("same", { title: "Env" }));

    const result = await loadContextCommandSpecs(cwd, {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: envDir,
      },
    });

    expect(result.specs.get("same")?.spec.title).toBe("Env");
    expect(result.loaded).toHaveLength(3);
    expect(result.diagnostics.filter(diagnostic => diagnostic.code === "context-command-overridden")).toHaveLength(2);
  });

  test("renders doctor output with search dirs, loaded specs, diagnostics, and data-only boundary", async () => {
    const root = await tempRoot();
    const envDir = join(root, "env-context-commands");
    await writeJson(envDir, "valid.context-command.json", spec("valid"));
    await writeText(envDir, "bad.context-command.json", "{ bad json");

    const result = await loadContextCommandSpecs(join(root, "project"), {
      homeDir: join(root, "home"),
      env: {
        XDG_CONFIG_HOME: join(root, "xdg"),
        PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS: envDir,
      },
    });
    const text = renderContextCommandSpecsDoctor(result);

    expect(text).toContain("# Prompt Workbench context commands");
    expect(text).toContain(envDir);
    expect(text).toContain("valid (active)");
    expect(text).toContain("prompt:valid");
    expect(text).toContain("invalid-context-command-json");
    expect(text).toContain("data-only");
    expect(text).toContain("do not submit prompts");
  });
});
