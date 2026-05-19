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
      ["enabled", "boolean", true],
      ["priority", "enum", true],
      ["tags", "array", false]
    ]);
  });

  test("marks unsupported Zod constructs for JSON fallback", () => {
    const form = compileForm({ title: "Union", schema: z.union([z.string(), z.number()]) });
    expect(form.root.kind).toBe("json");
    expect(form.capabilities.jsonFallback).toBe(true);
    expect(form.capabilities.unsupportedReasons?.[0]).toContain("Unsupported Zod schema type");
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
