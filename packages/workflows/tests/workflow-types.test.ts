import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const fixtureDir = fileURLToPath(new URL("./fixtures/", import.meta.url));
const packageRoot = path.resolve(fixtureDir, "../..");
const tsc = path.join(packageRoot, "node_modules", "typescript", "bin", "tsc");

function typecheckFixture(name: string): void {
  const result = spawnSync(
    process.execPath,
    [
      tsc,
      "--ignoreConfig",
      "--noEmit",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--strict",
      "--skipLibCheck",
      path.join(fixtureDir, name),
    ],
    { cwd: packageRoot, encoding: "utf8" },
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test("workflow ambient types accept the Phase 0 execution request and legacy options", () => {
  typecheckFixture("workflow-execution-options.valid.ts");
  typecheckFixture("workflow-execution-options.legacy.ts");
});

test("workflow ambient types reject thinking levels absent from the resolved SDK", () => {
  typecheckFixture("workflow-thinking-level.invalid.ts");
});
