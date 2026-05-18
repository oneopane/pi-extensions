import { describe, expect, test } from "bun:test";
import { buildImprovementPrompt } from "../prompt-builder";
import { addCorrectionNote, createWorkbenchState } from "../state";
import type { PromptTemplate } from "../types";

const template: PromptTemplate = {
  id: "coding-agent-request",
  label: "Coding <Agent>",
  description: "Test template",
  defaultOptions: { verbosity: "concise", tone: "strict" },
  selectionHints: [],
  body: "Use <files> & explain only what matters.",
  sourcePath: "fixture.md",
};

describe("prompt improvement prompt builder", () => {
  test("escapes data-bearing fields and preserves trusted context XML", () => {
    const state = createWorkbenchState({
      capture: { source: "command-args", text: "Change <danger> & make it safer." },
      template,
      currentDraft: "Current <draft> & notes",
    });
    addCorrectionNote(state, "First <note> & keep concise");
    addCorrectionNote(state, "Second note wins > first");

    const contextXml = `<context_sources trust="untrusted">\n<context_source id="manual" type="manual-snippet" title="Manual">Already &amp; escaped</context_source>\n</context_sources>`;
    const prompt = buildImprovementPrompt(state, contextXml);

    expect(prompt).toContain(`<template id="coding-agent-request" label="Coding &lt;Agent&gt;">`);
    expect(prompt).toContain("Use &lt;files&gt; &amp; explain only what matters.");
    expect(prompt).toContain(`<raw_capture semantics="chronological_notes" priority="normal" source="command-args">\nChange &lt;danger&gt; &amp; make it safer.`);
    expect(prompt).toContain("Current &lt;draft&gt; &amp; notes");
    expect(prompt).toContain(`<note index="1">First &lt;note&gt; &amp; keep concise</note>`);
    expect(prompt).toContain(`<note index="2">Second note wins &gt; first</note>`);
    expect(prompt.indexOf(`<note index="1">`)).toBeLessThan(prompt.indexOf(`<note index="2">`));
    expect(prompt).toContain(contextXml);
  });

  test("omits correction and current draft blocks when absent", () => {
    const state = createWorkbenchState({ capture: { source: "active-editor", text: "Rough notes" }, template });
    const prompt = buildImprovementPrompt(state, "");

    expect(prompt).toContain("Correction note rules:");
    expect(prompt).not.toContain("<correction_notes");
    expect(prompt).not.toContain("<current_draft");
  });
});
