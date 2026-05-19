import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildGetArgs, buildReloadArgs } from "../pi-extension/schemas";

describe("Hunk Pi extension path normalization", () => {
  test("canonicalizes filesystem selectors before invoking Hunk CLI", () => {
    const dir = mkdtempSync(join(tmpdir(), "hunk-pi-paths-"));
    try {
      const canonical = realpathSync.native(dir);
      expect(buildGetArgs({ repo: dir })).toEqual(["session", "get", "--repo", canonical, "--json"]);
      expect(buildGetArgs({ repo: "." }, dir)).toEqual([
        "session",
        "get",
        "--repo",
        canonical,
        "--json",
      ]);
      expect(buildReloadArgs({ sessionPath: dir, source: ".", command: "diff" }, dir)).toEqual([
        "session",
        "reload",
        "--session-path",
        canonical,
        "--source",
        canonical,
        "--json",
        "--",
        "diff",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
