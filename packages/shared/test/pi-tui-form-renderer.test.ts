import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { compileForm } from "../src/forms";
import { forms } from "../src/pi";

describe("Pi TUI form renderer adapter", () => {
  test("advertises support only for ctx.ui.custom and delegates collection", async () => {
    const options = { title: "Pi", schema: z.object({ name: z.string() }) };
    const form = compileForm(options);
    expect(forms.piTuiFormRenderer.supports(form, { hasUI: true, ui: {} }, options).supported).toBe(false);
    const ctx = { hasUI: true, ui: { custom: async () => null, editor: async () => JSON.stringify({ name: "Grace" }) } };
    expect(forms.piTuiFormRenderer.supports(form, ctx, options).supported).toBe(true);
    await expect(forms.piTuiFormRenderer.collect(ctx, form, options)).resolves.toEqual({ status: "submitted", value: { name: "Grace" } });
  });
});
