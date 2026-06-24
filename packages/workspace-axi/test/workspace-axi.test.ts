import { describe, expect, test } from "bun:test";

import { __testing } from "../index";

describe("workspace-axi extension helpers", () => {
  test("classifies shell commands covered by workspace tools", () => {
    expect(__testing.classifyWorkspaceShellCommand("bun run typecheck")?.surface).toBe("workspace_check");
    expect(__testing.classifyWorkspaceShellCommand("uv add pytest")?.surface).toBe("workspace_package");
    expect(__testing.classifyWorkspaceShellCommand("cd packages/app && python -m pytest")?.surface).toBe("workspace_check");
    expect(__testing.classifyWorkspaceShellCommand("echo pytest")).toBeUndefined();
  });
});
