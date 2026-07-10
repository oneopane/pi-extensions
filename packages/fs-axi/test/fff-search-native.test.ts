import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const nativeEnabled = process.env.PI_FS_AXI_FFF_NATIVE === "1";

test.skipIf(!nativeEnabled)("FFF native fixture supports readiness, context, pagination, rescan, and teardown", async () => {
  const { FileFinder } = await import("@ff-labs/fff-node");
  const root = mkdtempSync(join(tmpdir(), "fs-axi-fff-native-"));
  let finder: InstanceType<typeof FileFinder> | undefined;
  try {
    writeFileSync(join(root, "a.ts"), "before\nneedle alpha\nafter\n", "utf8");
    writeFileSync(join(root, "b.ts"), "needle beta\n", "utf8");

    const created = FileFinder.create({ basePath: root, aiMode: true, enableFsRootScanning: false, enableHomeDirScanning: false, followSymlinks: false });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    finder = created.value;

    const ready = await finder.waitForIndexReady(15_000);
    expect(ready).toEqual({ ok: true, value: true });

    const first = finder.grep("needle", { mode: "plain", smartCase: true, beforeContext: 1, afterContext: 1, pageSize: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items.length).toBeGreaterThanOrEqual(1);
    expect(first.value.items[0]?.contextBefore).toEqual(["before"]);
    expect(first.value.items[0]?.contextAfter).toEqual(["after"]);
    expect(first.value.nextCursor).not.toBeNull();

    const second = finder.grep("needle", { mode: "plain", smartCase: true, pageSize: 1, cursor: first.value.nextCursor });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.items.some((item) => item.relativePath === "b.ts")).toBe(true);

    writeFileSync(join(root, "b.ts"), "watchneedle beta\n", "utf8");
    expect(finder.scanFiles().ok).toBe(true);
    expect(await finder.waitForIndexReady(15_000)).toEqual({ ok: true, value: true });
    const updated = finder.grep("watchneedle", { mode: "plain", smartCase: true, pageSize: 10 });
    expect(updated.ok).toBe(true);
    if (updated.ok) expect(updated.value.items).toContainEqual(expect.objectContaining({ relativePath: "b.ts", lineNumber: 1 }));
  } finally {
    finder?.destroy();
    expect(finder?.isDestroyed).toBe(true);
    rmSync(root, { recursive: true, force: true });
  }
});
