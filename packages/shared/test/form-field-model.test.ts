import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { compileForm } from "../src/forms";

describe("compiled form field model", () => {
  test("compiles common Zod object shapes to generated fields", () => {
    const form = compileForm({
      title: "Task",
      schema: z.object({
        task: z.string().min(1),
        enabled: z.boolean().default(true),
        priority: z.enum(["low", "high"]),
        tags: z.array(z.string()).optional()
      })
    });

    expect(form.initialValue).toEqual({ task: "", enabled: true, priority: "low" });
    expect(form.capabilities.generatedFields).toBe(true);
    expect(form.root.kind).toBe("object");
    if (form.root.kind !== "object") throw new Error("expected object root");
    expect(form.root.fields.map(field => [field.key, field.kind, field.required])).toEqual([
      ["task", "string", true],
      ["enabled", "boolean", false],
      ["priority", "enum", true],
      ["tags", "array", false]
    ]);
    const enabled = form.root.fields.find(field => field.key === "enabled");
    expect(enabled?.defaulted).toBe(true);
  });

  test("marks unsupported Zod constructs for JSON fallback", () => {
    const form = compileForm({ title: "Union", schema: z.union([z.string(), z.number()]) });
    expect(form.root.kind).toBe("json");
    expect(form.capabilities.jsonFallback).toBe(true);
    expect(form.capabilities.unsupportedReasons?.[0]).toContain("Unsupported Zod schema type");
  });

  test("applies uiSchema metadata, ordering, and nullable metadata", () => {
    const form = compileForm({
      title: "Task",
      schema: z.object({ a: z.string(), b: z.string().nullable() }),
      uiSchema: { order: ["b", "a"], fields: { b: { label: "Bee", hidden: true } } }
    });
    expect(form.root.kind).toBe("object");
    if (form.root.kind !== "object") throw new Error("expected object root");
    expect(form.root.fields.map(field => field.key)).toEqual(["b", "a"]);
    expect(form.root.fields[0].label).toBe("Bee");
    expect(form.root.fields[0].hidden).toBe(true);
    expect(form.root.fields[0].nullable).toBe(true);
  });

  test("compiles JSON compatibility schemas", () => {
    const form = compileForm({ title: "Compat", schema: { type: "object", required: ["name"], properties: { name: { type: "string" }, count: { type: "integer" } } } });
    expect(form.root.kind).toBe("object");
    if (form.root.kind !== "object") throw new Error("expected object root");
    expect(form.root.fields.map(field => [field.key, field.kind, field.required])).toEqual([
      ["name", "string", true],
      ["count", "integer", false]
    ]);
  });
});
