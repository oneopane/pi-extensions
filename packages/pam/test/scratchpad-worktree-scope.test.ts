import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { computeWorktreeScope, snapshotWorktree } from "../src/scratchpad/worktreeScope";

function git(cwd: string, args: string[]) {
  return spawnSync("git", args, { cwd, encoding: "utf8", shell: false, timeout: 2_000, maxBuffer: 64 * 1024 });
}

async function tempGitRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pam-worktree-scope-test-"));
  const init = git(root, ["init"]);
  if (init.status !== 0) throw new Error(`git init failed: ${init.stderr || init.stdout}`);
  git(root, ["config", "user.email", "pam@example.invalid"]);
  git(root, ["config", "user.name", "PAM Test"]);
  await writeFile(join(root, "tracked.txt"), "before\n");
  git(root, ["add", "tracked.txt"]);
  const commit = git(root, ["commit", "-m", "initial"]);
  if (commit.status !== 0) throw new Error(`git commit failed: ${commit.stderr || commit.stdout}`);
  return root;
}

describe("scratchpad worktree scope helpers", () => {
  test("detect introduced and cleared paths in a temp git repo", async () => {
    const root = await tempGitRepo();
    const before = snapshotWorktree(root);
    expect(before.vcs).toBe("git");
    expect(before.dirty).toBe(false);

    await writeFile(join(root, "new-file.txt"), "after\n");
    await writeFile(join(root, "tracked.txt"), "changed\n");
    const dirty = snapshotWorktree(root);
    const introduced = computeWorktreeScope(before, dirty);
    expect(introduced.dirtyBefore).toBe(false);
    expect(introduced.dirtyAfter).toBe(true);
    expect(introduced.changedPathsIntroduced).toEqual(["new-file.txt", "tracked.txt"]);
    expect(introduced.summaryChanged).toBe(true);

    git(root, ["checkout", "--", "tracked.txt"]);
    await mkdir(join(root, "nested"), { recursive: true });
    const cleared = computeWorktreeScope(dirty, snapshotWorktree(root));
    expect(cleared.changedPathsCleared).toContain("tracked.txt");
  });
});
