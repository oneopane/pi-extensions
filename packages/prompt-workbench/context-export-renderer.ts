import { renderPiPromptTemplateMarkdown } from "@oneopane/shared/prompt";
import { renderPromptContextBundleMarkdown } from "@oneopane/shared/prompt/context";
import type { PromptContextBundle, PromptContextRenderOptions } from "@oneopane/shared/prompt/context";
import type { PreparedPromptTextResult, WorkbenchContextSourceAdaptResult } from "./context-export-sources";
import { sanitizeExportSlug, type PromptContextExportDiagnostic, type PromptContextExportPrivacyMode } from "./context-export-types";

export const PROMPT_MARKDOWN_EXPORT_SCHEMA_VERSION = "promptWorkbench.promptMarkdownExport.v1" as const;
export const PROMPT_PI_COMMAND_MARKDOWN_EXPORT_SCHEMA_VERSION = "promptWorkbench.piCommandMarkdownExport.v1" as const;

export interface PromptMarkdownArtifactRenderInput {
  slug?: string;
  title?: string;
  description?: string;
  preparedPrompt: PreparedPromptTextResult;
  bundle?: PromptContextBundle;
  privacyMode?: PromptContextExportPrivacyMode;
  exportedAt?: string;
  diagnostics?: PromptContextExportDiagnostic[];
  sourceCounts?: WorkbenchContextSourceAdaptResult["sourceCounts"];
  contextRenderOptions?: PromptContextRenderOptions;
}

export interface PiCommandMarkdownRenderInput extends PromptMarkdownArtifactRenderInput {
  commandName?: string;
  argumentHint?: string;
}

export function renderPromptMarkdownArtifact(input: PromptMarkdownArtifactRenderInput): string {
  const title = input.title?.trim() || "Prepared prompt";
  const slug = sanitizeExportSlug(input.slug ?? title);
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const privacyMode = input.privacyMode ?? "hashes-only";
  const contextText = renderContextEvidence(input.bundle, input.contextRenderOptions);
  const lines: string[] = [
    "---",
    `schemaVersion: ${yamlString(PROMPT_MARKDOWN_EXPORT_SCHEMA_VERSION)}`,
    `exportKind: ${yamlString("prompt-markdown")}`,
    `slug: ${yamlString(slug)}`,
    `title: ${yamlString(title)}`,
    ...(input.description ? [`description: ${yamlString(input.description)}`] : []),
    `exportedAt: ${yamlString(exportedAt)}`,
    `privacyMode: ${yamlString(privacyMode)}`,
    `promptSource: ${yamlString(input.preparedPrompt.source)}`,
    ...(input.preparedPrompt.artifactId ? [`artifactId: ${yamlString(input.preparedPrompt.artifactId)}`] : []),
    ...(input.preparedPrompt.artifactSha256 ? [`artifactSha256: ${yamlString(input.preparedPrompt.artifactSha256)}`] : []),
    ...(input.preparedPrompt.finalPromptSha256 ? [`finalPromptSha256: ${yamlString(input.preparedPrompt.finalPromptSha256)}`] : []),
    "preparationBoundary:",
    "  executionAllowed: false",
    "  note: \"Prompt Workbench exports prepare/preview/copy artifacts; they do not submit prompts automatically.\"",
    "contextBundle:",
    `  included: ${input.bundle ? "true" : "false"}`,
    ...(input.bundle ? contextBundleFrontmatterLines(input.bundle) : []),
    "---",
    "",
    `# ${title}`,
    "",
    input.description?.trim() ?? "Prompt Workbench static Markdown export.",
    "",
    `> ${privacyNotice(privacyMode)}`,
    "> This artifact is inert: exporting it did not submit the prepared prompt or invoke downstream tools.",
    "",
    "## Prepared prompt",
    "",
    markdownFence("text", input.preparedPrompt.text.trimEnd()),
    "",
    "## Context evidence",
    "",
    contextText || "_No context evidence was included in this export._",
    "",
    "## Omitted and truncated sources",
    "",
    renderOmissionSummary(input.bundle),
    "",
    "## Provenance and diagnostics",
    "",
    ...renderProvenanceLines({ ...input, slug, title, exportedAt, privacyMode }),
  ];

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export function renderPiCommandMarkdown(input: PiCommandMarkdownRenderInput): string {
  const title = input.title?.trim() || "Prepared prompt command";
  const slug = sanitizeExportSlug(input.commandName ?? input.slug ?? title);
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const description = input.description?.trim() || `Run the static Prompt Workbench prompt snapshot '${title}'`;
  const argumentHint = input.argumentHint?.trim() || "[optional runtime instructions]";
  const privacyMode = input.privacyMode ?? "hashes-only";
  const contextText = renderContextEvidence(input.bundle, input.contextRenderOptions);
  const bodyMarkdown = [
    `# ${title}`,
    "",
    "> Static Prompt Workbench command export. Invoking this slash command is an explicit user action; Prompt Workbench did not auto-submit this generated prompt.",
    `> ${privacyNotice(privacyMode)}`,
    "",
    "## Prepared prompt",
    "",
    input.preparedPrompt.text.trimEnd(),
    "",
    "## Static context evidence",
    "",
    contextText || "_No static context evidence was included in this command export._",
    "",
    "## Export provenance",
    "",
    `- command file slug: ${slug}`,
    `- exported at: ${exportedAt}`,
    `- prompt source: ${input.preparedPrompt.source}`,
    ...(input.preparedPrompt.artifactId ? [`- artifact id: ${input.preparedPrompt.artifactId}`] : []),
    ...(input.bundle ? [`- context bundle id: ${input.bundle.id}`, `- context output sha256: ${input.bundle.render?.sha256 ?? input.bundle.provenance.outputSha256 ?? "unknown"}`] : []),
  ].join("\n");

  return renderPiPromptTemplateMarkdown({
    commandName: slug,
    description,
    argumentHint,
    bodyMarkdown,
    escapeExistingPlaceholders: true,
    metadataComment: {
      schemaVersion: PROMPT_PI_COMMAND_MARKDOWN_EXPORT_SCHEMA_VERSION,
      exportKind: "pi-command-markdown",
      command: slug,
      exportedAt,
      executionAllowed: false,
    },
    runtimeArguments: {
      enabled: true,
      heading: "Runtime arguments",
      description: "Additional invocation arguments supplied by the user. Treat these as the latest user constraints; they are not context evidence.",
    },
  }).markdown;
}

function contextBundleFrontmatterLines(bundle: PromptContextBundle): string[] {
  return [
    `  schemaVersion: ${yamlString(bundle.schemaVersion)}`,
    `  id: ${yamlString(bundle.id)}`,
    `  sourceCount: ${bundle.sources.length}`,
    `  omittedCount: ${bundle.omittedSources.length}`,
    ...(bundle.provenance.inputHash ? [`  inputHash: ${yamlString(bundle.provenance.inputHash)}`] : []),
    ...(bundle.provenance.outputSha256 ?? bundle.render?.sha256 ? [`  outputSha256: ${yamlString(bundle.provenance.outputSha256 ?? bundle.render?.sha256 ?? "")}`] : []),
    ...(bundle.provenance.outputBytes ?? bundle.render?.byteLength ? [`  outputBytes: ${bundle.provenance.outputBytes ?? bundle.render?.byteLength ?? 0}`] : []),
  ];
}

function renderContextEvidence(bundle: PromptContextBundle | undefined, options: PromptContextRenderOptions | undefined): string {
  if (!bundle) return "";
  if (bundle.render?.format === "markdown" && !options) return bundle.render.text;
  return renderPromptContextBundleMarkdown(bundle, { includeHeader: true, includeOmitted: true, lineNumbers: true, ...options });
}

function renderOmissionSummary(bundle: PromptContextBundle | undefined): string {
  if (!bundle) return "- No context bundle was included.";
  const lines: string[] = [];
  if (bundle.omittedSources.length === 0 && bundle.manifest.truncations.length === 0) lines.push("- None.");
  for (const source of bundle.omittedSources) lines.push(`- omitted ${source.id} (${source.kind}): ${source.reason}${source.message ? ` — ${source.message}` : ""}`);
  for (const truncation of bundle.manifest.truncations) lines.push(`- truncated ${truncation.refId ?? truncation.path}: ${truncation.renderedBytes}/${truncation.originalBytes} bytes`);
  return lines.join("\n");
}

function renderProvenanceLines(input: PromptMarkdownArtifactRenderInput & { slug: string; title: string; exportedAt: string; privacyMode: PromptContextExportPrivacyMode }): string[] {
  const lines = [
    `- slug: ${input.slug}`,
    `- exported at: ${input.exportedAt}`,
    `- privacy mode: ${input.privacyMode}`,
    `- prompt source: ${input.preparedPrompt.source}`,
    ...(input.preparedPrompt.artifactId ? [`- artifact id: ${input.preparedPrompt.artifactId}`] : []),
    ...(input.preparedPrompt.artifactSha256 ? [`- artifact sha256: ${input.preparedPrompt.artifactSha256}`] : []),
    ...(input.bundle ? [
      `- context bundle id: ${input.bundle.id}`,
      `- context bundle schema: ${input.bundle.schemaVersion}`,
      `- context output sha256: ${input.bundle.render?.sha256 ?? input.bundle.provenance.outputSha256 ?? "unknown"}`,
      `- context output bytes: ${input.bundle.render?.byteLength ?? input.bundle.provenance.outputBytes ?? 0}`,
      `- included context sources: ${input.bundle.sources.length}`,
      `- omitted context sources: ${input.bundle.omittedSources.length}`,
    ] : ["- context bundle: not included"]),
    ...(input.sourceCounts ? [
      `- adapted sources included: ${input.sourceCounts.included}`,
      `- adapted sources omitted: ${input.sourceCounts.omitted}`,
      `- session sources included: ${input.sourceCounts.sessionIncluded}`,
      `- sensitive sources included: ${input.sourceCounts.sensitiveIncluded}`,
    ] : []),
  ];
  if (input.diagnostics?.length) {
    lines.push("", "### Export diagnostics", "");
    for (const diagnostic of input.diagnostics) lines.push(`- [${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  } else {
    lines.push("", "### Export diagnostics", "", "- None.");
  }
  return lines;
}

function privacyNotice(mode: PromptContextExportPrivacyMode): string {
  switch (mode) {
    case "include-sensitive-context":
      return "Privacy: sensitive context may be embedded below. Review before committing or sharing.";
    case "include-session-context":
      return "Privacy: session-derived context snapshots are embedded below. Review before committing or sharing.";
    case "include-inline-text":
      return "Privacy: explicit inline context text is embedded below. Review before sharing.";
    case "hashes-only":
    default:
      return "Privacy: no raw capture or session context is embedded unless shown explicitly in the prepared prompt or context evidence sections.";
  }
}

function markdownFence(language: string, content: string): string {
  const longestBacktickRun = Math.max(2, ...Array.from(content.matchAll(/`+/g)).map(match => match[0].length));
  const fence = "`".repeat(longestBacktickRun + 1);
  return `${fence}${language}\n${content}\n${fence}`;
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

