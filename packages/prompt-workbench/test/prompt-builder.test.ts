import { describe, expect, test } from "bun:test";
import { buildImprovementPrompt } from "../prompt-builder";
import { validateCompilerPromptPreflight } from "../validation";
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

  test("passes compiler prompt preflight without contradictory tool wording", () => {
    const state = createWorkbenchState({ capture: { source: "active-editor", text: "Rough notes" }, template });
    const prompt = buildImprovementPrompt(state, "");
    const diagnostics = validateCompilerPromptPreflight(prompt, { usesStructuredOutputTool: true });

    expect(diagnostics.filter(diagnostic => diagnostic.severity === "error")).toHaveLength(0);
    expect(prompt).not.toMatch(/Do NOT call tools/i);
  });

  test("preflight catches missing recipe render hash and broad tool contradiction", () => {
    const diagnostics = validateCompilerPromptPreflight("Do not execute. Do NOT call tools. Use prompt_workbench_output. <raw_capture>x</raw_capture> Correction note rules: x Context rules: x", { hasRecipe: true });

    expect(diagnostics.some(diagnostic => diagnostic.code === "missing-recipe-render-hash")).toBe(true);
    expect(diagnostics.some(diagnostic => diagnostic.code === "contradictory-tool-wording")).toBe(true);
  });
});
