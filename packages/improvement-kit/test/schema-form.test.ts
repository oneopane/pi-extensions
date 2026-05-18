import { describe, expect, test } from "bun:test";
import { collectSchemaInput } from "@oneopane/shared/forms";
import { jsonSkeletonFromSchema, schemaFormUsesFallback } from "@oneopane/shared/forms";

describe("schema form utilities", () => {
  test("builds skeletons for objects, arrays, enums, defaults, and anyOf", () => {
    expect(jsonSkeletonFromSchema({ type: "object", required: ["task", "enabled"], properties: { task: { type: "string" }, enabled: { type: "boolean", default: true }, optional: { type: "string" } } })).toEqual({ task: "", enabled: true });
    expect(jsonSkeletonFromSchema({ type: "array", items: { type: "string" } })).toEqual([]);
    expect(jsonSkeletonFromSchema({ enum: ["a", "b"] })).toBe("a");
    expect(jsonSkeletonFromSchema({ anyOf: [{ type: "integer", default: 7 }, { type: "string" }] })).toBe(7);
    expect(jsonSkeletonFromSchema({ const: "fixed" })).toBe("fixed");
  });

  test("detects JSON fallback for complex unions", () => {
    expect(schemaFormUsesFallback({ anyOf: [{ type: "object" }, { type: "array" }] })).toBe(true);
    expect(schemaFormUsesFallback({ type: "object", properties: { name: { type: "string" } } })).toBe(false);
  });

  test("returns submitted skeleton without UI unless disabled", async () => {
    const schema = { type: "object", required: ["task"], properties: { task: { type: "string" } } };
    await expect(collectSchemaInput({ hasUI: false }, { title: "Input", schema })).resolves.toEqual({ status: "submitted", value: { task: "" } });
    await expect(collectSchemaInput({ hasUI: false }, { title: "Input", schema, returnSkeletonWithoutUi: false })).resolves.toEqual({ status: "cancelled" });
  });

  test("uses initial values as editable prefill when UI is available", async () => {
    let initialText = "";
    const ctx = { hasUI: true, ui: { editor: async (_title: string, initial: string) => { initialText = initial; return JSON.stringify({ task: "edited" }); } } };
    const schema = { type: "object", required: ["task"], properties: { task: { type: "string" } } };
    await expect(collectSchemaInput(ctx, { title: "Input", schema, initial: { task: "seed" } })).resolves.toEqual({ status: "submitted", value: { task: "edited" } });
    expect(JSON.parse(initialText)).toEqual({ task: "seed" });
  });

  test("parses editor content and distinguishes cancel and invalid JSON", async () => {
    let title = "";
    const ctx = { hasUI: true, ui: { editor: async (nextTitle: string) => { title = nextTitle; return JSON.stringify({ kind: "a" }); } } };
    const schema = { anyOf: [{ type: "object", required: ["kind"], properties: { kind: { const: "a" } } }, { type: "array" }] };
    await expect(collectSchemaInput(ctx, { title: "Complex", schema })).resolves.toEqual({ status: "submitted", value: { kind: "a" } });
    expect(title).toContain("JSON");

    await expect(collectSchemaInput({ hasUI: true, ui: { editor: async () => undefined } }, { title: "Cancel", schema })).resolves.toEqual({ status: "cancelled" });
    const invalid = await collectSchemaInput({ hasUI: true, ui: { editor: async () => "{" } }, { title: "Invalid", schema });
    expect(invalid.status).toBe("invalid");
  });
});
