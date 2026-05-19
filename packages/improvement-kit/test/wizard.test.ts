import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput } from "@oneopane/shared/forms";
import { widgetCapabilities } from "@oneopane/shared/forms";
import { runWizard } from "@oneopane/shared/forms";

describe("forms wizard and widgets placeholder", () => {
  test("wizard collects steps sequentially", async () => {
    const values = [{ a: "one" }, { b: 2 }];
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify(values.shift()) } };
    const result = await runWizard(ctx, { steps: [
      { id: "first", title: "First", schema: z.object({ a: z.string() }) },
      { id: "second", title: "Second", schema: z.object({ b: z.number().int() }) }
    ] });
    expect(result).toEqual({ status: "submitted", value: { first: { a: "one" }, second: { b: 2 } } });
  });

  test("mode=form warns and falls back to JSON editor", async () => {
    const notifications: string[] = [];
    let title = "";
    const ctx = { hasUI: true, ui: { notify: (message: string) => notifications.push(message), editor: async (nextTitle: string) => { title = nextTitle; return JSON.stringify({ ok: true }); } } };
    const result = await collectSchemaInput(ctx, { title: "Generated", mode: "form", schema: z.object({ ok: z.boolean() }) });
    expect(result.status).toBe("submitted");
    expect(title).toContain("JSON");
    expect(notifications.some(m => m.includes("Rich generated form widgets"))).toBe(true);
    expect(widgetCapabilities().find(c => c.kind === "generated-form-placeholder")?.supported).toBe(false);
  });
});
