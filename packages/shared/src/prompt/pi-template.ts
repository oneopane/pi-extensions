import { promptDiagnostic, type PromptRenderDiagnostic } from "./diagnostics";

export interface PiPromptTemplateRuntimeArgumentsOptions {
  enabled?: boolean;
  heading?: string;
  description?: string;
  placeholder?: "$ARGUMENTS";
}

export interface PiPromptTemplateMarkdownInput {
  commandName?: string;
  description: string;
  argumentHint?: string;
  bodyMarkdown: string;
  escapeExistingPlaceholders?: boolean;
  metadataComment?: Record<string, string | number | boolean | undefined>;
  runtimeArguments?: PiPromptTemplateRuntimeArgumentsOptions;
}

export interface PiPromptTemplateMarkdownResult {
  commandName?: string;
  fileName?: string;
  markdown: string;
  diagnostics: PromptRenderDiagnostic[];
}

const DEFAULT_COMMAND_NAME = "prompt-template";
const FULLWIDTH_DOLLAR = "＄";

export function sanitizePiPromptTemplateName(input: string): string {
  const slug = input
    .trim()
    .replace(/^\/+/, "")
    .replace(/:/g, "-")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  return slug || DEFAULT_COMMAND_NAME;
}

export function escapePiPromptTemplatePlaceholders(markdown: string): string {
  return markdown.replace(/\$(ARGUMENTS|@|\d+|\{[^}\n]+\})/g, `${FULLWIDTH_DOLLAR}$1`);
}

export function renderPiPromptTemplateMarkdown(input: PiPromptTemplateMarkdownInput): PiPromptTemplateMarkdownResult {
  const diagnostics: PromptRenderDiagnostic[] = [];
  const rawCommandName = input.commandName;
  const sanitizedCommandName = rawCommandName === undefined ? undefined : sanitizePiPromptTemplateName(rawCommandName);

  if (rawCommandName !== undefined) {
    if (!rawCommandName.trim()) {
      diagnostics.push(promptDiagnostic("warning", "pi-prompt-template-empty-name", `Prompt template command name was empty; using '${sanitizedCommandName}'.`));
    } else if (rawCommandName !== sanitizedCommandName) {
      diagnostics.push(promptDiagnostic("info", "pi-prompt-template-normalized-name", `Prompt template command name normalized from '${rawCommandName}' to '${sanitizedCommandName}'.`));
    }
  }

  const bodyMarkdown = input.escapeExistingPlaceholders === false
    ? input.bodyMarkdown.trimEnd()
    : escapePiPromptTemplatePlaceholders(input.bodyMarkdown.trimEnd());

  const lines: string[] = [
    "---",
    `description: ${yamlString(input.description)}`,
    ...(input.argumentHint ? [`argument-hint: ${yamlString(input.argumentHint)}`] : []),
    "---",
    "",
    ...metadataCommentLines(input.metadataComment),
    bodyMarkdown,
    ...runtimeArgumentLines(input.runtimeArguments),
  ];

  return {
    ...(sanitizedCommandName ? { commandName: sanitizedCommandName, fileName: `${sanitizedCommandName}.md` } : {}),
    markdown: `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`,
    diagnostics,
  };
}

function metadataCommentLines(metadata: PiPromptTemplateMarkdownInput["metadataComment"]): string[] {
  if (!metadata) return [];
  const entries = Object.entries(metadata).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined);
  if (entries.length === 0) return [];
  const content = entries.map(([key, value]) => `${sanitizeCommentKey(key)}=${sanitizeCommentValue(String(value))}`).join(" ");
  return [`<!-- ${content} -->`, ""];
}

function runtimeArgumentLines(options: PiPromptTemplateRuntimeArgumentsOptions | undefined): string[] {
  if (!options?.enabled) return [];
  const heading = options.heading?.trim() || "Runtime arguments";
  const description = options.description?.trim();
  const placeholder = options.placeholder ?? "$ARGUMENTS";
  return [
    "",
    `## ${heading}`,
    "",
    ...(description ? [description, ""] : []),
    placeholder,
  ];
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function sanitizeCommentKey(key: string): string {
  return key.trim().replace(/[^A-Za-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "") || "metadata";
}

function sanitizeCommentValue(value: string): string {
  return value.replace(/-->/g, "--＞").replace(/[\r\n]+/g, " ").trim();
}
