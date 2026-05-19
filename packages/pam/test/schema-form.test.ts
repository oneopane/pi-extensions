import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput, jsonSkeletonFromSchema, schemaFormUsesFallback } from "../src/ui/schemaForm";

describe("schema form primitive", () => {
  test("builds Zod skeletons and returns them without UI", async () => {
    const schema = z.object({ task: z.string(), enabled: z.boolean().default(true), optional: z.string().optional() });
    expect(jsonSkeletonFromSchema(schema)).toEqual({ task: "", enabled: true });
    expect(await collectSchemaInput({ hasUI: false }, { title: "Input", schema })).toEqual({ task: "", enabled: true });
  });

  test("uses JSON rendering fallback for complex Zod unions and parses editor content", async () => {
    const schema = z.union([z.object({ kind: z.literal("a") }), z.array(z.string())]);
    expect(schemaFormUsesFallback(schema)).toBe(true);
    let editorTitle = "";
    const ctx = { hasUI: true, ui: { editor: async (title: string) => { editorTitle = title; return JSON.stringify({ kind: "a" }); } } };
    await expect(collectSchemaInput(ctx, { title: "Complex", schema })).resolves.toEqual({ kind: "a" });
    expect(editorTitle).toContain("JSON");
  });
});
