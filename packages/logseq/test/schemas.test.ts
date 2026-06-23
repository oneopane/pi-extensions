import { describe, expect, test } from "bun:test";
import { EditPageSchema, GraphRefSchema, JournalRefSchema, PageRefSchema, SearchSchema } from "../src/schemas";

const asSchema = (schema: unknown) => schema as any;

describe("Logseq schemas", () => {
  test("graph refs are strict and graphRoot is optional", () => {
    const schema = asSchema(GraphRefSchema);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required ?? []).toEqual([]);
    expect(schema.properties.graphRoot.type).toBe("string");
  });

  test("page refs require page title", () => {
    const schema = asSchema(PageRefSchema);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toContain("page");
    expect(schema.properties.page.type).toBe("string");
  });

  test("journal refs accept optional date", () => {
    const schema = asSchema(JournalRefSchema);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required ?? []).toEqual([]);
    expect(schema.properties.date.type).toBe("string");
  });

  test("search schema requires query and constrains limit", () => {
    const schema = asSchema(SearchSchema);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toContain("query");
    expect(schema.properties.limit.minimum).toBe(1);
    expect(schema.properties.limit.maximum).toBe(100);
  });

  test("edit page schema requires exact replacements", () => {
    const schema = asSchema(EditPageSchema);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toContain("edits");
    expect(schema.properties.edits.minItems).toBe(1);
    expect(schema.properties.edits.items.properties.oldText.minLength).toBe(1);
  });
});
