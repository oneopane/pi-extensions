import { describe, expect, test } from "bun:test";
import { collectSchemaInput, jsonSkeletonFromSchema, schemaFormUsesFallback } from "../src/ui/schemaForm";

describe("schema form primitive", () => {
  test("builds skeletons and returns them without UI", async () => {
    const schema = { type: "object", required: ["task", "enabled"], properties: { task: { type: "string" }, enabled: { type: "boolean", default: true }, optional: { type: "string" } } };
    expect(jsonSkeletonFromSchema(schema)).toEqual({ task: "", enabled: true });
    expect(await collectSchemaInput({ hasUI: false }, { title: "Input", schema })).toEqual({ task: "", enabled: true });
  });

  test("uses JSON fallback for complex unions and parses editor content", async () => {
    const schema = { anyOf: [{ type: "object", required: ["kind"], properties: { kind: { const: "a" } } }, { type: "array" }] };
    expect(schemaFormUsesFallback(schema)).toBe(true);
    let editorTitle = "";
    const ctx = { hasUI: true, ui: { editor: async (title: string) => { editorTitle = title; return JSON.stringify({ kind: "a" }); } } };
    await expect(collectSchemaInput(ctx, { title: "Complex", schema })).resolves.toEqual({ kind: "a" });
    expect(editorTitle).toContain("JSON");
  });
});
