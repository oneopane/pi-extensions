import { describe, expect, test } from "bun:test";
import { addUnique, buildSessionResourceDiscovery, getPiResourcesArgumentCompletions, getStringArray, parsePiResourcesArgs, parseSettingsJson, pickSessionResources, resolveSettingsPath, setStringArray } from "../index.ts";

describe("pi-resource-control helpers", () => {
  test("resolves global and project settings paths", () => {
    expect(resolveSettingsPath("global", "/repo", "/home/me")).toBe("/home/me/.pi/agent/settings.json");
    expect(resolveSettingsPath("project", "/repo", "/home/me")).toBe("/repo/.pi/settings.json");
  });

  test("parses empty and object settings only", () => {
    expect(parseSettingsJson("")).toEqual({ ok: true, settings: {} });
    expect(parseSettingsJson("[]").ok).toBe(false);
    expect(parseSettingsJson("{\"extensions\":[\"./x.ts\"]}")).toEqual({ ok: true, settings: { extensions: ["./x.ts"] } });
  });

  test("reads and updates string resource arrays while preserving non-string entries", () => {
    const settings = { packages: ["pkg-a", { source: "pkg-b", skills: ["one"] }, "pkg-c"] };
    expect(getStringArray(settings, "packages")).toEqual(["pkg-a", "pkg-c"]);
    expect(setStringArray(settings, "packages", ["pkg-d"])).toEqual({ packages: ["pkg-d", { source: "pkg-b", skills: ["one"] }] });
  });

  test("adds unique values without reordering existing entries", () => {
    expect(addUnique(["a", "b"], "b")).toEqual(["a", "b"]);
    expect(addUnique(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });

  test("parses and completes pi-resources arguments", () => {
    expect(parsePiResourcesArgs("")).toEqual({});
    expect(parsePiResourcesArgs("session")).toEqual({ mode: "session" });
    expect(parsePiResourcesArgs("clear-session")).toEqual({ mode: "clear-session" });
    expect(parsePiResourcesArgs("--help")).toEqual({ help: true });
    expect(parsePiResourcesArgs("wat").error).toContain("Unknown");
    expect(getPiResourcesArgumentCompletions("g")?.map((item) => item.value)).toEqual(["global"]);
    expect(getPiResourcesArgumentCompletions("")?.map((item) => item.value)).toContain("session");
  });

  test("builds session-only resource discovery without non-string entries", () => {
    const session = pickSessionResources({
      packages: ["pkg-a", { source: "pkg-b" }],
      extensions: ["./x.ts"],
      skills: ["./skills"],
      enableSkillCommands: false,
    });
    expect(session).toEqual({ packages: ["pkg-a"], extensions: ["./x.ts"], skills: ["./skills"], enableSkillCommands: false });
    expect(buildSessionResourceDiscovery(session)).toEqual({
      packagePaths: ["pkg-a"],
      extensionPaths: ["./x.ts"],
      skillPaths: ["./skills"],
      promptPaths: [],
      themePaths: [],
      enableSkillCommands: false,
    });
  });
});
