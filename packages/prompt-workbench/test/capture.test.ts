import { describe, expect, test } from "bun:test";
import { resolveCapture, resolveCorrectionNote } from "../capture";

function commandContext(options: { hasUI?: boolean; editorText?: string; modalText?: string }) {
  const modalCalls: string[] = [];
  const ctx = {
    hasUI: options.hasUI ?? true,
    ui: {
      getEditorText: () => options.editorText ?? "",
      editor: async (title: string) => {
        modalCalls.push(title);
        return options.modalText;
      },
    },
  } as any;
  return { ctx, modalCalls };
}

describe("prompt workbench capture resolution", () => {
  test("uses command arguments before editor or modal input", async () => {
    const { ctx, modalCalls } = commandContext({ editorText: "editor text", modalText: "modal text" });

    await expect(resolveCapture("  argument text  ", ctx)).resolves.toEqual({ source: "command-args", text: "argument text" });
    expect(modalCalls).toEqual([]);
  });

  test("uses active editor text before modal input", async () => {
    const { ctx, modalCalls } = commandContext({ editorText: "  editor text  ", modalText: "modal text" });

    await expect(resolveCapture("", ctx)).resolves.toEqual({ source: "active-editor", text: "editor text" });
    expect(modalCalls).toEqual([]);
  });

  test("uses modal editor as UI fallback", async () => {
    const { ctx, modalCalls } = commandContext({ editorText: "", modalText: "  modal text  " });

    await expect(resolveCapture("", ctx, "Fallback title")).resolves.toEqual({ source: "modal-editor", text: "modal text" });
    expect(modalCalls).toEqual(["Fallback title"]);
  });

  test("returns undefined for empty headless capture and empty correction notes", async () => {
    const { ctx } = commandContext({ hasUI: false, editorText: "", modalText: "" });

    await expect(resolveCapture("", ctx)).resolves.toBeUndefined();
    await expect(resolveCorrectionNote("", ctx)).resolves.toBeUndefined();
  });

  test("resolves correction notes from args or modal input", async () => {
    await expect(resolveCorrectionNote(" actually make it read-only ", commandContext({}).ctx)).resolves.toBe("actually make it read-only");
    await expect(resolveCorrectionNote("", commandContext({ modalText: "  latest note  " }).ctx)).resolves.toBe("latest note");
  });
});
