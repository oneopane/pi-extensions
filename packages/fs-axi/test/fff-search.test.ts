import { describe, expect, test } from "bun:test";
import { FffSearchError, FffSearchManager, type FffFinder, type FffFinderFactory, type FffNativeGrepPage } from "../fff-search";

function resultPage(items: FffNativeGrepPage["items"], nextCursor: unknown | null = null): FffNativeGrepPage {
  return { items, nextCursor };
}

function fakeFinder(pages: FffNativeGrepPage[], options: { ready?: boolean; createError?: string } = {}): { finder: FffFinder; factory: FffFinderFactory; creates: () => number; destroys: () => number } {
  let createCount = 0;
  let destroyCount = 0;
  let destroyed = false;
  const finder: FffFinder = {
    get isDestroyed() { return destroyed; },
    destroy() { destroyed = true; destroyCount++; },
    async waitForIndexReady() { return { ok: true as const, value: options.ready ?? true }; },
    grep() { return { ok: true as const, value: pages.shift() ?? resultPage([]) }; },
  };
  return {
    finder,
    factory: { create() { createCount++; return options.createError ? { ok: false as const, error: options.createError } : { ok: true as const, value: finder }; } },
    creates: () => createCount,
    destroys: () => destroyCount,
  };
}

const request = (overrides: Partial<{ root: string; fingerprint: string; cursor: string; pageSize: number }> = {}) => ({
  root: overrides.root ?? "/tmp/fff-manager-root",
  fingerprint: overrides.fingerprint ?? "same-query",
  query: "needle",
  options: { mode: "plain" as const, smartCase: true, beforeContext: 0, afterContext: 0, pageSize: overrides.pageSize ?? 2 },
  ...(overrides.cursor ? { cursor: overrides.cursor } : {}),
});

describe("FffSearchManager", () => {
  test("single-flights creation and buffers file-page overflow", async () => {
    const fake = fakeFinder([resultPage([
      { relativePath: "a.ts", lineNumber: 1, lineContent: "needle" },
      { relativePath: "b.ts", lineNumber: 1, lineContent: "needle" },
      { relativePath: "b.ts", lineNumber: 2, lineContent: "needle" },
    ], { native: "next" })]);
    const manager = new FffSearchManager(fake.factory, { token: () => "token" });
    await Promise.all([manager.warm(request().root), manager.warm(request().root)]);
    expect(fake.creates()).toBe(1);
    const first = await manager.search(request());
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();

    const second = await manager.search(request({ cursor: first.nextCursor }));
    expect(second.items).toEqual([{ relativePath: "b.ts", lineNumber: 2, lineContent: "needle" }]);
    expect(second.hasMore).toBe(true);
  });

  test("rejects mismatched cursors and clears state on root change", async () => {
    const fake = fakeFinder([resultPage([{ relativePath: "a.ts", lineNumber: 1, lineContent: "needle" }], { native: "next" })]);
    const manager = new FffSearchManager(fake.factory, { token: () => "token" });
    const first = await manager.search(request());
    await expect(manager.search(request({ cursor: first.nextCursor, fingerprint: "other-query" }))).rejects.toMatchObject({ code: "stale-cursor" });
    await manager.search(request({ root: "/tmp/fff-manager-other" }));
    await expect(manager.search(request({ cursor: first.nextCursor }))).rejects.toMatchObject({ code: "invalid-cursor" });
    expect(fake.destroys()).toBe(1);
  });

  test("reports timeout, abort, and idempotent teardown", async () => {
    const timedOut = fakeFinder([], { ready: false });
    const timeoutManager = new FffSearchManager(timedOut.factory, { readinessTimeoutMs: 1 });
    await expect(timeoutManager.search(request())).rejects.toBeInstanceOf(FffSearchError);
    const controller = new AbortController(); controller.abort();
    await expect(timeoutManager.search(request(), controller.signal)).rejects.toMatchObject({ code: "aborted" });
    timeoutManager.destroy(); timeoutManager.destroy();
    expect(timedOut.destroys()).toBe(1);
  });
});
