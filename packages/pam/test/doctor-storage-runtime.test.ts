import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonMeshStoreBackend, MeshStore } from "../src/store";
import { serviceContext } from "../src/services";
import { runtimeDoctor, storageDoctor } from "../src/doctor";

async function ctx() { const root = await mkdtemp(join(tmpdir(), "pam-doctor-storage-test-")); const store = new MeshStore(join(root, "store"), root, new JsonMeshStoreBackend(join(root, "store"), root)); await store.init(); return serviceContext(store); }

describe("storage and runtime doctor", () => {
  test("checks initialized temp store", async () => { const items = await storageDoctor(await ctx()); expect(items.some(i => i.id === "storage.load" && i.severity === "ok")).toBe(true); expect(items.some(i => i.id === "storage.events" && i.severity === "ok")).toBe(true); });
  test("runtime snapshot and sdk dispatch availability", async () => { const items = await runtimeDoctor(await ctx()); expect(items.some(i => i.id === "runtime.snapshot" && i.severity === "ok")).toBe(true); const sdk = items.find(i => i.id === "runtime.sdk-dispatch"); expect(sdk).toBeTruthy(); expect(sdk?.severity).not.toBe("warn"); expect((sdk?.evidence as any)?.createAgentSessionAvailable).toBe(true); expect((sdk?.evidence as any)?.sessionManagerAvailable).toBe(true); });
});
