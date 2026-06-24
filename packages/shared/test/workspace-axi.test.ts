import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { queryWorkspace, workspaceCheck, workspacePackage } from "../src/workspace-axi/index";

function fixture(name: string): string {
  return mkdtempSync(join(tmpdir(), `${name}-`));
}

describe("workspace-axi shared provider core", () => {
  test("detects package.json scripts, dependencies, and Bun check recipes", () => {
    const root = fixture("workspace-node");
    try {
      writeFileSync(join(root, "bun.lock"), "", "utf-8");
      writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.0", packageManager: "bun@1.2.0", scripts: { typecheck: "tsc -p tsconfig.json", test: "bun test", build: "bun build src.ts" }, dependencies: { zod: "^4.0.0" }, devDependencies: { typescript: "^5.0.0" } }, null, 2), "utf-8");
      const result = queryWorkspace({ root, view: "overview" });
      expect(result.totals.manifests).toBe(1);
      const manifest = result.manifests[0];
      expect(manifest.provider).toBe("node");
      expect(manifest.manager).toBe("bun");
      expect(manifest.scripts.map((s) => s.name)).toContain("typecheck");
      expect(manifest.dependencies.map((d) => `${d.group}:${d.name}`)).toContain("dev:typescript");
      expect(manifest.checks.map((c) => c.argv.join(" "))).toContain("bun run test");
      expect(workspaceCheck({ root, dryRun: true, kind: "typecheck" }).recipes[0].argv).toEqual(["bun", "run", "typecheck"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("parses pyproject dependencies and uv-backed check/package plans", () => {
    const root = fixture("workspace-python");
    try {
      writeFileSync(join(root, "uv.lock"), "", "utf-8");
      writeFileSync(join(root, "pyproject.toml"), `[project]\nname = "py-demo"\nversion = "0.1.0"\nrequires-python = ">=3.12"\ndependencies = [\n  "requests>=2",\n  "pytest>=8",\n]\n\n[dependency-groups]\ndev = ["ruff", "mypy", "pyright"]\n\n[tool.ruff]\nline-length = 100\n\n[tool.pytest.ini_options]\naddopts = "-q"\n`, "utf-8");
      const result = queryWorkspace({ root, provider: "python", view: "checks" });
      const manifest = result.manifests[0];
      expect(manifest.name).toBe("py-demo");
      expect(manifest.dependencies.map((d) => d.name)).toEqual(expect.arrayContaining(["requests", "pytest", "ruff", "mypy", "pyright"]));
      expect(manifest.checks.map((c) => c.argv.join(" "))).toEqual(expect.arrayContaining(["uv run pytest", "uv run ruff check .", "uv run mypy .", "uv run pyright"]));
      const pkg = workspacePackage({ root, provider: "python", action: "add", packages: ["httpx>=0.27"], group: "dev", dryRun: true });
      expect(pkg.commands[0].argv).toEqual(["uv", "add", "--dev", "httpx>=0.27"]);
      expect(pkg.applyDeferred).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("detects Zig build files, zon dependencies, and check recipes", () => {
    const root = fixture("workspace-zig");
    try {
      writeFileSync(join(root, "build.zig"), "pub fn build(b: *std.Build) void { _ = b; }\n", "utf-8");
      writeFileSync(join(root, "build.zig.zon"), `. {\n  .name = "zig_demo",\n  .version = "0.1.0",\n  .minimum_zig_version = "0.13.0",\n  .dependencies = .{\n    .zap = .{ .url = "https://example.test/zap.tar.gz", .hash = "1220" },\n  },\n}\n`, "utf-8");
      const result = queryWorkspace({ root, provider: "zig", view: "overview" });
      const manifest = result.manifests[0];
      expect(manifest.name).toBe("zig_demo");
      expect(manifest.dependencies.map((d) => d.name)).toContain("zap");
      expect(manifest.checks.map((c) => c.argv.join(" "))).toEqual(expect.arrayContaining(["zig build", "zig build test", "zig fmt --check ."]));
      expect(manifest.toolchain.map((t) => `${t.key}:${t.value}`)).toContain("minimum_zig_version:0.13.0");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("discovers nested manifests without entering skipped dependency directories", () => {
    const root = fixture("workspace-nested");
    try {
      mkdirSync(join(root, "packages", "app"), { recursive: true });
      mkdirSync(join(root, "node_modules", "dep"), { recursive: true });
      writeFileSync(join(root, "packages", "app", "package.json"), JSON.stringify({ name: "app" }), "utf-8");
      writeFileSync(join(root, "node_modules", "dep", "package.json"), JSON.stringify({ name: "dep" }), "utf-8");
      const result = queryWorkspace({ root });
      expect(result.manifests.map((m) => m.path)).toEqual(["packages/app/package.json"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
