import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerFsAxi from "../index";

const nativeEnabled = process.env.PI_FS_AXI_FFF_NATIVE === "1";

test.skipIf(!nativeEnabled)("fs_search selects FFF, paginates, and falls back for hidden paths", async () => {
  const root = mkdtempSync(join(tmpdir(), "fs-axi-fff-tool-"));
  const tools = new Map<string, any>();
  const events = new Map<string, any>();
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, ".hidden"), { recursive: true });
    writeFileSync(join(root, "src", "a.ts"), "needle a\n", "utf8");
    writeFileSync(join(root, "src", "b.ts"), "needle b\n", "utf8");
    writeFileSync(join(root, ".hidden", "secret.ts"), "needle hidden\n", "utf8");

    registerFsAxi({
      on: (name: string, handler: unknown) => events.set(name, handler),
      registerTool: (tool: { name: string }) => tools.set(tool.name, tool),
    } as any);
    const search = tools.get("fs_search");
    expect(search).toBeDefined();
    const ctx = { cwd: root };

    const first = await search.execute("first", { query: "needle", limit: 1 }, new AbortController().signal, () => undefined, ctx);
    expect(first.details).toMatchObject({ engine: "fff", totalRelation: "lower-bound", hasMore: true });
    const cursor = first.details.nextCursor;
    expect(typeof cursor).toBe("string");

    const second = await search.execute("second", { query: "needle", limit: 1, cursor }, new AbortController().signal, () => undefined, ctx);
    expect(second.details).toMatchObject({ engine: "fff" });
    expect(second.details.items[0]?.path).not.toBe(first.details.items[0]?.path);

    const hidden = await search.execute("hidden", { query: "needle", includeHidden: true }, new AbortController().signal, () => undefined, ctx);
    expect(hidden.details).toMatchObject({ engine: "rg", fallbackReason: "hidden-files" });
    expect(hidden.details.items.some((item: { path: string }) => item.path === ".hidden/secret.ts")).toBe(true);

    const path = await search.execute("path", { query: "*.ts", mode: "path" }, new AbortController().signal, () => undefined, ctx);
    expect(path.details).toMatchObject({ mode: "path", engine: "fallback" });
  } finally {
    await events.get("session_shutdown")?.({}, { cwd: root });
    rmSync(root, { recursive: true, force: true });
  }
});
