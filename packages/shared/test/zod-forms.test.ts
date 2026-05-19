import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput, jsonSkeletonFromSchema, validateSchemaValue } from "../src/forms";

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

  test("collectSchemaInput returns parsed Zod output", async () => {
    const schema = z.object({ count: z.coerce.number().int() });
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify({ count: "4" }) } };
    await expect(collectSchemaInput(ctx, { title: "Count", schema })).resolves.toEqual({ status: "submitted", value: { count: 4 } });
  });
});
