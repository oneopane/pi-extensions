import { describe, expect, test } from "bun:test";
import { createModeStore, standardModes } from "@oneopane/shared/toolbox";

describe("toolBox mode store", () => {
  test("starts at default mode", () => {
    const store = createModeStore({ modes: ["normal", "compact"] as const, defaultMode: "normal" });
    expect(store.get()).toBe("normal");
    expect(store.list()).toEqual(["normal", "compact"]);
  });

  test("accepts declared custom mode names", () => {
    const store = createModeStore({ modes: ["quiet", "loud"] as const, defaultMode: "quiet" });
    expect(store.set("loud")).toBe("loud");
  });

  test("set unknown mode throws", () => {
    const store = createModeStore({ modes: ["normal"] as const, defaultMode: "normal" });
    expect(() => store.set("debug" as "normal")).toThrow("Unknown tool-box mode");
  });

  test("cycle follows extension-provided mode order", () => {
    const store = createModeStore({ modes: ["a", "b", "c"] as const, defaultMode: "b" });
    expect(store.cycle()).toBe("c");
    expect(store.cycle()).toBe("a");
  });

  test("multiple stores are independent", () => {
    const a = createModeStore({ modes: ["normal", "debug"] as const, defaultMode: "normal" });
    const b = createModeStore({ modes: ["normal", "debug"] as const, defaultMode: "normal" });
    a.set("debug");
    expect(a.get()).toBe("debug");
    expect(b.get()).toBe("normal");
  });

  test("standard modes are convenience values only", () => {
    expect(standardModes).toContain("copy-friendly");
    const store = createModeStore({ modes: ["custom"] as const, defaultMode: "custom" });
    expect(store.list()).toEqual(["custom"]);
  });
});
