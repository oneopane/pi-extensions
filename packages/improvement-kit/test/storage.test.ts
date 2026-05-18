import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImprovementKitStore } from "@oneopane/shared/storage";

async function tempStore(): Promise<ImprovementKitStore> {
  const root = await mkdtemp(join(tmpdir(), "improvement-kit-store-test-"));
  return new ImprovementKitStore(join(root, "store"));
}

describe("improvement-kit storage", () => {
  test("appends events and replays state", async () => {
    const store = await tempStore();
    await store.init();
    await store.record("domain.registered", { domain: {
      id: "test",
      displayName: "Test",
      categories: [],
      targetTypes: [],
      defaultCategory: "note",
      defaultSeverity: "info",
      autoDiscovered: false,
      createdAt: "2026-05-17T00:00:00.000Z",
      updatedAt: "2026-05-17T00:00:00.000Z"
    } });

    const state = await store.load();
    expect(state.domains.test?.displayName).toBe("Test");
    expect((await store.readEvents())).toHaveLength(1);
    expect((await store.replay()).domains.test?.id).toBe("test");
  });

  test("creates missing store directories automatically", async () => {
    const store = await tempStore();
    await store.record("domain.registered", { domain: {
      id: "auto",
      displayName: "Auto",
      categories: [],
      targetTypes: [],
      defaultCategory: "note",
      defaultSeverity: "info",
      autoDiscovered: false,
      createdAt: "2026-05-17T00:00:00.000Z",
      updatedAt: "2026-05-17T00:00:00.000Z"
    } });
    expect((await store.load()).domains.auto?.displayName).toBe("Auto");
  });
});
