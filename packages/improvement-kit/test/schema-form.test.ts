import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput } from "@oneopane/shared/forms";
import { jsonSkeletonFromSchema, schemaFormUsesFallback } from "@oneopane/shared/forms";

describe("schema form utilities", () => {
  test("builds skeletons for Zod objects, arrays, enums, defaults, and literals", () => {
    expect(jsonSkeletonFromSchema(z.object({ task: z.string(), enabled: z.boolean().default(true), optional: z.string().optional() }))).toEqual({ task: "", enabled: true });
    expect(jsonSkeletonFromSchema(z.array(z.string()))).toEqual([]);
    expect(jsonSkeletonFromSchema(z.enum(["a", "b"]))).toBe("a");
    expect(jsonSkeletonFromSchema(z.number().int().default(7))).toBe(7);
    expect(jsonSkeletonFromSchema(z.literal("fixed"))).toBe("fixed");
  });

  test("detects rendering fallback for complex Zod unions", () => {
    expect(schemaFormUsesFallback(z.union([z.object({ kind: z.literal("a") }), z.array(z.string())]))).toBe(true);
    expect(schemaFormUsesFallback(z.object({ name: z.string() }))).toBe(false);
  });

  test("returns submitted skeleton without UI unless disabled", async () => {
    const schema = z.object({ task: z.string() });
    await expect(collectSchemaInput({ hasUI: false }, { title: "Input", schema })).resolves.toEqual({ status: "submitted", value: { task: "" } });
    await expect(collectSchemaInput({ hasUI: false }, { title: "Input", schema, returnSkeletonWithoutUi: false })).resolves.toEqual({ status: "cancelled" });
  });

  test("uses initial values as editable prefill when UI is available", async () => {
    let initialText = "";
    const ctx = { hasUI: true, ui: { editor: async (_title: string, initial: string) => { initialText = initial; return JSON.stringify({ task: "edited" }); } } };
    const schema = z.object({ task: z.string() });
    await expect(collectSchemaInput(ctx, { title: "Input", schema, initial: { task: "seed" } })).resolves.toEqual({ status: "submitted", value: { task: "edited" } });
    expect(JSON.parse(initialText)).toEqual({ task: "seed" });
  });

  test("parses editor content and distinguishes cancel and invalid JSON", async () => {
    let title = "";
    const ctx = { hasUI: true, ui: { editor: async (nextTitle: string) => { title = nextTitle; return JSON.stringify({ kind: "a" }); } } };
    const schema = z.union([z.object({ kind: z.literal("a") }), z.array(z.string())]);
    await expect(collectSchemaInput(ctx, { title: "Complex", schema })).resolves.toEqual({ status: "submitted", value: { kind: "a" } });
    expect(title).toContain("JSON");

    await expect(collectSchemaInput({ hasUI: true, ui: { editor: async () => undefined } }, { title: "Cancel", schema })).resolves.toEqual({ status: "cancelled" });
    const invalid = await collectSchemaInput({ hasUI: true, ui: { editor: async () => "{" } }, { title: "Invalid", schema });
    expect(invalid.status).toBe("invalid");
  });
});
