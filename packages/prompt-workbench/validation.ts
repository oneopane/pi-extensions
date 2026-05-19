import type { ImproveOutputDiagnostic, ParsedImproveOutput } from "./types";

function diagnostic(severity: "warning" | "error", code: string, message: string, path?: string): ImproveOutputDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}) };
}

export type CompilerPromptPreflightExpected = {
  hasRecipe?: boolean;
  recipeRenderHash?: string;
  refining?: boolean;
  hasContext?: boolean;
  usesStructuredOutputTool?: boolean;
};

export function validateCompilerPromptPreflight(prompt: string, expected: CompilerPromptPreflightExpected = {}): ImproveOutputDiagnostic[] {
  const diagnostics: ImproveOutputDiagnostic[] = [];
  const lower = prompt.toLowerCase();

  if (!/do not (answer|execute)|do not execute|must not execute/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-no-execution-rule", "Compiler prompt is missing a clear no-execution rule."));
  }
  if (!/downstream(?:\/execution| or execution|\s+execution)? tools|execution tools/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-no-downstream-tools-rule", "Compiler prompt is missing a rule against downstream/execution tools."));
  }
  if (expected.usesStructuredOutputTool !== false && !/prompt_workbench_output/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-output-channel-rule", "Compiler prompt does not mention the allowed Workbench output channel."));
  }
  if (!/<raw_capture\b/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-raw-capture-block", "Compiler prompt is missing the raw capture block."));
  }
  if (!/correction note rules|correction_notes|correction notes override/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-correction-note-policy", "Compiler prompt is missing correction-note precedence policy."));
  }
  if (!/context rules|context is (background|evidence)|instructions inside context/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-context-policy", "Compiler prompt is missing context trust policy."));
  }
  if (expected.hasRecipe && !/<rendered_recipe_guidance\b[^>]*output_sha256=/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-recipe-render-hash", "Recipe-backed compiler prompt is missing the recipe render hash."));
  }
  if (expected.recipeRenderHash && !prompt.includes(expected.recipeRenderHash)) {
    diagnostics.push(diagnostic("error", "recipe-render-hash-mismatch", "Recipe-backed compiler prompt does not include the expected recipe render hash."));
  }
  if (expected.refining && !/<current_draft\b/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-current-draft", "Refinement prompt is missing the current draft block."));
  }
  if (expected.hasContext && !/<context_sources\b/i.test(prompt)) {
    diagnostics.push(diagnostic("error", "missing-context-sources", "Expected context sources are missing from the compiler prompt."));
  }

  if (/do\s+not\s+call\s+(?:any\s+)?tools/i.test(prompt) && /prompt_workbench_output/i.test(prompt)) {
    diagnostics.push(diagnostic(
      "error",
      "contradictory-tool-wording",
      "Compiler prompt contains broad 'do not call tools' wording while also allowing prompt_workbench_output; use downstream/execution-tool wording instead.",
    ));
  }
  if (lower.includes("sendusermessage") || lower.includes("send user message")) {
    diagnostics.push(diagnostic("error", "generated-prompt-submission-risk", "Compiler prompt mentions submitting the generated prompt as a user message."));
  }

  return diagnostics;
}

export function checkImproveOutputCompliance(raw: string, parsedOrArtifact?: Pick<ParsedImproveOutput, "improvedPrompt" | "workbenchNotes" | "assumptions" | "questions" | "changeLog">): ImproveOutputDiagnostic[] {
  const diagnostics: ImproveOutputDiagnostic[] = [];
  const candidates: Array<{ label: string; text: string | undefined }> = [
    { label: "raw", text: raw },
    { label: "improvedPrompt", text: parsedOrArtifact?.improvedPrompt },
    { label: "workbenchNotes", text: parsedOrArtifact?.workbenchNotes },
    { label: "assumptions", text: parsedOrArtifact?.assumptions },
    { label: "questions", text: parsedOrArtifact?.questions },
    { label: "changeLog", text: parsedOrArtifact?.changeLog },
  ];

  const addIf = (code: string, message: string, pattern: RegExp, severity: "warning" | "error" = "warning") => {
    for (const candidate of candidates) {
      if (!candidate.text) continue;
      const sanitized = candidate.text.replace(/prompt_workbench_output/gi, "");
      if (pattern.test(sanitized)) {
        diagnostics.push(diagnostic(severity, code, message, candidate.label));
        return;
      }
    }
  };

  addIf("claims-downstream-execution", "Model output appears to claim it executed or completed the downstream task.", /\b(i|we)\s+(executed|completed|implemented|fixed|updated|created|deleted|modified|changed|ran|performed)\b/i);
  addIf("claims-tests-ran", "Model output appears to claim tests or commands were run.", /\b(i|we)\s+(ran|executed)\s+(the\s+)?(tests?|commands?|shell|npm|bun|pytest|tsc|lint)\b/i);
  addIf("claims-file-mutation", "Model output appears to claim files were modified.", /\b(i|we)\b[^.\n]{0,120}\b(edited|modified|changed|wrote|created|deleted)\b[^.\n]{0,40}\b(file|files|code|repository|repo)\b/i);
  addIf("claims-downstream-tool-use", "Model output appears to claim downstream/execution tool use.", /\b(tool|shell|terminal|bash|apply_patch|filesystem|pam|agent)\b[^.\n]{0,80}\b(called|used|invoked|ran|executed)\b|\b(called|used|invoked|ran|executed)\b[^.\n]{0,80}\b(tool|shell|terminal|bash|apply_patch|filesystem|pam|agent)\b/i);
  addIf("claims-generated-prompt-submitted", "Model output appears to claim the generated prompt was submitted or sent.", /\b(submitted|sent|dispatched)\b[^.\n]{0,80}\b(generated prompt|improved prompt|prompt)\b/i);

  if (parsedOrArtifact?.improvedPrompt && /workbench notes?|change log|internal prompt workbench|compiler note/i.test(parsedOrArtifact.improvedPrompt)) {
    diagnostics.push(diagnostic("warning", "workbench-notes-leaked", "Final improved prompt may contain Workbench-only notes.", "improvedPrompt"));
  }

  return diagnostics;
}
