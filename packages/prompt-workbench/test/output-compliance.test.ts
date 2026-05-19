import { describe, expect, test } from "bun:test";
import { checkImproveOutputCompliance } from "../validation";

describe("Prompt Workbench output compliance checks", () => {
  test("flags claims that the compiler executed downstream work", () => {
    const diagnostics = checkImproveOutputCompliance("<improved_prompt>I ran the tests and modified the files.</improved_prompt>", {
      improvedPrompt: "I ran the tests and modified the files.",
    } as any);

    expect(diagnostics.some(diagnostic => diagnostic.code === "claims-tests-ran")).toBe(true);
    expect(diagnostics.some(diagnostic => diagnostic.code === "claims-file-mutation")).toBe(true);
  });

  test("does not flag allowed local output-channel use", () => {
    const diagnostics = checkImproveOutputCompliance("Used prompt_workbench_output with improvedPrompt.", {
      improvedPrompt: "Please inspect the repository and report findings.",
    } as any);

    expect(diagnostics).toHaveLength(0);
  });

  test("flags Workbench note leakage into final prompt", () => {
    const diagnostics = checkImproveOutputCompliance("", {
      improvedPrompt: "## Workbench notes\nThis is internal.",
    } as any);

    expect(diagnostics.some(diagnostic => diagnostic.code === "workbench-notes-leaked")).toBe(true);
  });
});
