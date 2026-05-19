import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput, jsonSkeletonFromSchema, schemaFormUsesFallback, validateSchemaValue } from "../src/forms";

describe("zod-backed forms", () => {
  test("builds skeletons from common Zod schemas", () => {
    const schema = z.object({
      task: z.string(),
      enabled: z.boolean().default(true),
      optional: z.string().optional(),
      choice: z.enum(["a", "b"]),
      fixed: z.literal("fixed")
    });
    expect(jsonSkeletonFromSchema(schema)).toEqual({ task: "", enabled: true, choice: "a", fixed: "fixed" });
  });

  test("uses Zod as canonical validation", () => {
    const schema = z.object({ task: z.string().min(3), count: z.number().int().positive() });
    const invalid = validateSchemaValue(schema, { task: "x", count: -1 });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues.map(issue => issue.source)).toEqual(["zod", "zod"]);
    expect(invalid.issues.map(issue => issue.path)).toEqual(["$.task", "$.count"]);
    expect(validateSchemaValue(schema, { task: "ship", count: 1 }).ok).toBe(true);
  });

  test("rejects non-Zod schemas instead of using a compatibility path", async () => {
    const jsonLikeSchema = { type: "object", properties: { count: { type: "number" } } };
    expect(jsonSkeletonFromSchema(jsonLikeSchema)).toEqual({});
    const invalid = validateSchemaValue(jsonLikeSchema, { count: 1 });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues[0].code).toBe("invalid_schema");
    await expect(collectSchemaInput({ hasUI: false }, { title: "Compat", schema: jsonLikeSchema, initial: { count: 1 } })).resolves.toEqual({ status: "invalid", issues: invalid.issues });
  });

  test("collectSchemaInput returns parsed Zod output", async () => {
    const schema = z.object({ count: z.coerce.number().int() });
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify({ count: "4" }) } };
    await expect(collectSchemaInput(ctx, { title: "Count", schema })).resolves.toEqual({ status: "submitted", value: { count: 4 } });
  });

  test("collectSchemaInput supports async Zod refinements", async () => {
    const schema = z.object({ name: z.string().refine(async value => value === "Ada", "Expected Ada") });
    const validCtx = { hasUI: true, ui: { editor: async () => JSON.stringify({ name: "Ada" }) } };
    await expect(collectSchemaInput(validCtx, { title: "Async", schema })).resolves.toEqual({ status: "submitted", value: { name: "Ada" } });

    const invalidCtx = { hasUI: true, ui: { editor: async () => JSON.stringify({ name: "Bob" }) } };
    const invalid = await collectSchemaInput(invalidCtx, { title: "Async", schema });
    expect(invalid.status).toBe("invalid");
  });

  test("strict objects and unsupported Zod fallback are surfaced", async () => {
    const strictSchema = z.object({ name: z.string() }).strict();
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify({ name: "Ada", extra: true }) } };
    const invalid = await collectSchemaInput(ctx, { title: "Strict", schema: strictSchema });
    expect(invalid.status).toBe("invalid");

    expect(schemaFormUsesFallback(z.union([z.string(), z.number()]))).toBe(true);
    expect(schemaFormUsesFallback(z.object({ name: z.string() }))).toBe(false);
  });
});
