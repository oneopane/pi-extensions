import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { collectSchemaInput, compileForm, headlessFormRenderer, jsonEditorFormRenderer, selectRenderer } from "../src/forms";

describe("form renderers", () => {
  test("selects headless renderer without UI", () => {
    const form = compileForm({ title: "No UI", schema: z.object({ name: z.string() }) });
    expect(selectRenderer(form, { hasUI: false }, { title: "No UI", schema: z.object({ name: z.string() }) }).kind).toBe("headless");
  });

  test("selects JSON editor renderer with editor UI", () => {
    const options = { title: "With UI", schema: z.object({ name: z.string() }) };
    const form = compileForm(options);
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify({ name: "Ada" }) } };
    expect(selectRenderer(form, ctx, options).kind).toBe("json");
    expect(jsonEditorFormRenderer.supports(form, ctx, options).supported).toBe(true);
    expect(headlessFormRenderer.supports(form, ctx, options).supported).toBe(true);
  });

  test("headless renderer honors noUiBehavior", async () => {
    const schema = z.object({ name: z.string() });
    await expect(collectSchemaInput({ hasUI: false }, { title: "Cancel", schema, noUiBehavior: "cancel" })).resolves.toEqual({ status: "cancelled" });
    const invalid = await collectSchemaInput({ hasUI: false }, { title: "Error", schema, noUiBehavior: "error" });
    expect(invalid.status).toBe("invalid");
  });

  test("JSON editor renderer retries invalid input", async () => {
    const edits = ["{", JSON.stringify({ count: "4" })];
    const seenInitials: string[] = [];
    const notifications: string[] = [];
    const ctx = { hasUI: true, ui: { editor: async (_title: string, initial: string) => { seenInitials.push(initial); return edits.shift(); }, notify: (message: string) => notifications.push(message) } };
    await expect(collectSchemaInput(ctx, { title: "Retry", schema: z.object({ count: z.coerce.number() }), retryOnInvalid: true })).resolves.toEqual({ status: "submitted", value: { count: 4 } });
    expect(seenInitials[1]).toBe("{");
    expect(notifications[0]).toContain("Invalid form input");
  });

  test("renderer selection honors unavailable explicit renderers and fallbackJson", async () => {
    const schema = z.object({ name: z.string() });
    const ctx = { hasUI: true, ui: { editor: async () => JSON.stringify({ name: "Ada" }) } };
    await expect(collectSchemaInput(ctx, { title: "TUI fallback", schema, preferredRenderer: "tui" })).resolves.toEqual({ status: "submitted", value: { name: "Ada" } });

    const noFallback = await collectSchemaInput(ctx, { title: "TUI", schema, preferredRenderer: "tui", fallbackJson: false });
    expect(noFallback.status).toBe("invalid");

    const formModeNoFallback = await collectSchemaInput(ctx, { title: "Form", schema, mode: "form", fallbackJson: false });
    expect(formModeNoFallback.status).toBe("invalid");
  });
});
