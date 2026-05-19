import { validatePromptArtifactDraft, type PromptArtifactDraft } from "@oneopane/shared/prompt";
import type { ImproveOutputDiagnostic, ImproveOutputParseResult, MarkdownSection, ParsedImproveOutput, StructuredImproveOutput } from "./types";

function unescapeXml(value: string): string {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type TagExtraction = {
  value?: string;
  diagnostics: ImproveOutputDiagnostic[];
  matchCount: number;
  openCount: number;
  closeCount: number;
};

function diagnostic(severity: "warning" | "error", code: string, message: string, extras: Partial<ImproveOutputDiagnostic> = {}): ImproveOutputDiagnostic {
  return { severity, code, message, ...extras };
}

function artifactDiagnosticToImprove(diagnostic: { severity: string; code: string; message: string; path?: string }): ImproveOutputDiagnostic {
  return {
    severity: diagnostic.severity === "info" ? "warning" : diagnostic.severity === "warning" ? "warning" : "error",
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: diagnostic.path } : {}),
  };
}

function extractTagInfo(raw: string, tag: string, required = false): TagExtraction {
  const escaped = escapeRegExp(tag);
  const pairRe = new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "gi");
  const openRe = new RegExp(`<${escaped}\\b[^>]*>`, "gi");
  const closeRe = new RegExp(`<\\/${escaped}>`, "gi");
  const matches = [...raw.matchAll(pairRe)];
  const openCount = [...raw.matchAll(openRe)].length;
  const closeCount = [...raw.matchAll(closeRe)].length;
  const diagnostics: ImproveOutputDiagnostic[] = [];

  if (matches.length > 1) {
    diagnostics.push(diagnostic("warning", "duplicate-tag", `Model output contained ${matches.length} <${tag}> blocks; using the first one`, { tag }));
  }

  if ((openCount > 0 || closeCount > 0) && (openCount !== closeCount || matches.length !== Math.min(openCount, closeCount))) {
    diagnostics.push(diagnostic(
      required ? "error" : "warning",
      "malformed-tag",
      `Model output has malformed or nested <${tag}> tags (open=${openCount}, close=${closeCount}, parsed=${matches.length})`,
      { tag },
    ));
  }

  const first = matches[0]?.[1]?.trim();
  if (!first) {
    if (required) {
      diagnostics.push(diagnostic("error", "missing-improved-prompt", `Model output did not include a non-empty <${tag}>...</${tag}> block`, { tag }));
    }
    return { diagnostics, matchCount: matches.length, openCount, closeCount };
  }

  return {
    value: unescapeXml(first),
    diagnostics,
    matchCount: matches.length,
    openCount,
    closeCount,
  };
}

function extractTag(raw: string, tag: string): string | undefined {
  return extractTagInfo(raw, tag).value;
}

export function parseMarkdownSections(markdown: string): MarkdownSection[] {
  const lines = markdown.split(/\r?\n/);
  const headings: Array<{ line: number; level: number; heading: string }> = [];
  lines.forEach((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) headings.push({ line: index, level: match[1]!.length, heading: match[2]!.trim() });
  });

  return headings.map((heading, index) => {
    const next = headings[index + 1];
    const endLine = next ? next.line - 1 : lines.length - 1;
    return {
      index,
      heading: heading.heading,
      level: heading.level,
      startLine: heading.line,
      endLine,
      text: lines.slice(heading.line, endLine + 1).join("\n"),
    };
  });
}

export function removeMarkdownSection(markdown: string, section: MarkdownSection): string {
  const lines = markdown.split(/\r?\n/);
  lines.splice(section.startLine, section.endLine - section.startLine + 1);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function replaceMarkdownSection(markdown: string, section: MarkdownSection, replacement: string): string {
  const lines = markdown.split(/\r?\n/);
  lines.splice(section.startLine, section.endLine - section.startLine + 1, ...replacement.split(/\r?\n/));
  return lines.join("\n").trim();
}

export function composeWorkbenchNotesText(parsed: Pick<ParsedImproveOutput, "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return [
    parsed.workbenchNotes?.trim() ? `## Workbench notes\n\n${parsed.workbenchNotes.trim()}` : "",
    parsed.assumptions?.trim() ? `## Assumptions\n\n${parsed.assumptions.trim()}` : "",
    parsed.questions?.trim() ? `## Questions\n\n${parsed.questions.trim()}` : "",
    parsed.changeLog?.trim() ? `## Change log\n\n${parsed.changeLog.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function composePromptPreviewText(parsed: Pick<ParsedImproveOutput, "improvedPrompt" | "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return [parsed.improvedPrompt.trim(), composeWorkbenchNotesText(parsed)]
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function composeParsedOutputText(parsed: Pick<ParsedImproveOutput, "improvedPrompt" | "workbenchNotes" | "assumptions" | "questions" | "changeLog">): string {
  return composePromptPreviewText(parsed);
}

export function extractStreamingImprovedPromptPreview(raw: string): string {
  const strict = parseImproveOutputStrict(raw);
  if (strict.ok) return strict.output.improvedPrompt;

  const openMatch = raw.match(/<improved_prompt\b[^>]*>/i);
  if (!openMatch || openMatch.index === undefined) return raw.trim();

  const bodyStart = openMatch.index + openMatch[0].length;
  let body = raw.slice(bodyStart);
  const closeIndex = body.search(/<\/improved_prompt>/i);
  if (closeIndex >= 0) body = body.slice(0, closeIndex);
  return unescapeXml(body.trimStart());
}

export function parsedImproveOutputFromStructuredOutput(output: StructuredImproveOutput, raw = ""): ParsedImproveOutput {
  const parsed: ParsedImproveOutput = {
    improvedPrompt: output.improvedPrompt.trim(),
    ...(output.artifactDraft ? { artifactDraft: output.artifactDraft } : {}),
    ...(output.workbenchNotes?.trim() ? { workbenchNotes: output.workbenchNotes.trim() } : {}),
    ...(output.assumptions?.trim() ? { assumptions: output.assumptions.trim() } : {}),
    ...(output.questions?.trim() ? { questions: output.questions.trim() } : {}),
    ...(output.changeLog?.trim() ? { changeLog: output.changeLog.trim() } : {}),
    raw,
    sections: [],
  };
  parsed.sections = parseMarkdownSections(composeParsedOutputText(parsed));
  return parsed;
}

export function parsePromptArtifactJsonTag(raw: string): { draft?: PromptArtifactDraft; diagnostics: ImproveOutputDiagnostic[] } {
  const artifact = extractTagInfo(raw, "prompt_artifact_json");
  const diagnostics = [...artifact.diagnostics];
  if (!artifact.value) return { diagnostics };
  let value: unknown;
  try {
    value = JSON.parse(artifact.value);
  } catch (error) {
    diagnostics.push(diagnostic("error", "invalid-prompt-artifact-json", `prompt_artifact_json could not be parsed: ${error instanceof Error ? error.message : String(error)}`, { tag: "prompt_artifact_json" }));
    return { diagnostics };
  }
  const validation = validatePromptArtifactDraft(value);
  diagnostics.push(...validation.diagnostics.map(artifactDiagnosticToImprove));
  if (!validation.ok || !validation.sanitizedDraft) return { diagnostics };
  return { draft: validation.sanitizedDraft, diagnostics };
}

export function parseImproveOutputStrict(raw: string): ImproveOutputParseResult {
  const improved = extractTagInfo(raw, "improved_prompt", true);
  const notes = extractTagInfo(raw, "workbench_notes");
  const assumptions = extractTagInfo(raw, "assumptions");
  const questions = extractTagInfo(raw, "questions");
  const changeLog = extractTagInfo(raw, "change_log");
  const diagnostics = [
    ...improved.diagnostics,
    ...notes.diagnostics,
    ...assumptions.diagnostics,
    ...questions.diagnostics,
    ...changeLog.diagnostics,
  ];

  if (!improved.value || diagnostics.some(item => item.severity === "error" && (item.tag === "improved_prompt" || item.code === "missing-improved-prompt"))) {
    return { ok: false, raw, diagnostics };
  }

  return {
    ok: true,
    output: parsedImproveOutputFromStructuredOutput({
      improvedPrompt: improved.value,
      ...(notes.value ? { workbenchNotes: notes.value } : {}),
      ...(assumptions.value ? { assumptions: assumptions.value } : {}),
      ...(questions.value ? { questions: questions.value } : {}),
      ...(changeLog.value ? { changeLog: changeLog.value } : {}),
    }, raw),
    diagnostics,
  };
}

export function parseImproveOutput(raw: string): ParsedImproveOutput {
  const improvedPrompt = extractTag(raw, "improved_prompt") ?? raw.trim();
  return parsedImproveOutputFromStructuredOutput({
    improvedPrompt,
    ...(extractTag(raw, "workbench_notes") ? { workbenchNotes: extractTag(raw, "workbench_notes") } : {}),
    ...(extractTag(raw, "assumptions") ? { assumptions: extractTag(raw, "assumptions") } : {}),
    ...(extractTag(raw, "questions") ? { questions: extractTag(raw, "questions") } : {}),
    ...(extractTag(raw, "change_log") ? { changeLog: extractTag(raw, "change_log") } : {}),
  }, raw);
}
