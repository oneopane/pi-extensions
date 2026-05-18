import { describe, expect, test } from "bun:test";
import { collectSchemaInput } from "@oneopane/shared/forms";
import { widgetCapabilities } from "@oneopane/shared/forms";
import { runWizard } from "@oneopane/shared/forms";

describe("forms wizard and widgets placeholder", () => {
  test("wizard collects steps sequentially", async () => {
    const values = [{ a: "one" }, { b: 2 }];
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify(values.shift()) } };
    const result = await runWizard(ctx, { steps: [
      { id: "first", title: "First", schema: { type: "object", required: ["a"], properties: { a: { type: "string" } } } },
      { id: "second", title: "Second", schema: { type: "object", required: ["b"], properties: { b: { type: "integer" } } } }
    ] });
    expect(result).toEqual({ status: "submitted", value: { first: { a: "one" }, second: { b: 2 } } });
  });

  test("mode=form warns and falls back to JSON editor", async () => {
    const notifications: string[] = [];
    let title = "";
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message), editor: async (nextTitle: string) => { title = nextTitle; return JSON.stringify({ ok: true }); } } };
    const result = await collectSchemaInput(ctx, { title: "Generated", mode: "form", schema: { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } } });
    expect(result.status).toBe("submitted");
    expect(title).toContain("JSON");
    expect(notifications.some(m => m.includes("Rich generated form widgets"))).toBe(true);
    expect(widgetCapabilities().find(c => c.kind === "generated-form-placeholder")?.supported).toBe(false);
  });
});
