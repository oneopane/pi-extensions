import { mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { sanitizeExportSlug, type PromptContextCommandCollisionPolicy, type PromptContextExportDiagnostic, type PromptContextExportFormat } from "./context-export-types";

export interface ContextExportPathOptions {
  cwd: string;
  format: PromptContextExportFormat;
  slug?: string;
  outputPath?: string;
  commandName?: string;
  collisionPolicy?: PromptContextCommandCollisionPolicy;
  allowAbsoluteOutput?: boolean;
  existingCommands?: Iterable<unknown>;
  pathExists?: (path: string) => boolean | Promise<boolean>;
}

export type ContextExportPathResult =
  | {
      ok: true;
      format: PromptContextExportFormat;
      slug: string;
      outputPath: string;
      relativePath?: string;
      commandName?: string;
      collisionPolicy: PromptContextCommandCollisionPolicy;
      diagnostics: PromptContextExportDiagnostic[];
    }
  | {
      ok: false;
      format: PromptContextExportFormat;
      slug?: string;
      outputPath?: string;
      commandName?: string;
      collisionPolicy: PromptContextCommandCollisionPolicy;
      diagnostics: PromptContextExportDiagnostic[];
    };

export interface ContextExportWriteOptions extends ContextExportPathOptions {
  content: string;
}

export function defaultContextExportRelativePath(format: PromptContextExportFormat, slug: string): string {
  const safeSlug = sanitizeExportSlug(slug);
  switch (format) {
    case "prompt-markdown":
      return join("docs", "prompts", `${safeSlug}.md`);
    case "pi-command-markdown":
      return join("commands", `${safeSlug}.md`);
    case "context-command-spec":
      return join(".pi", "prompt-workbench", "context-commands", `${safeSlug}.context-command.json`);
  }
}

export function defaultContextExportCommandName(format: PromptContextExportFormat, slug: string): string | undefined {
  const safeSlug = sanitizeExportSlug(slug);
  if (format === "pi-command-markdown") return safeSlug;
  if (format === "context-command-spec") return `prompt:${safeSlug}`;
  return undefined;
}

export async function resolveContextExportPath(options: ContextExportPathOptions): Promise<ContextExportPathResult> {
  const root = resolve(options.cwd);
  const policy = options.collisionPolicy ?? "fail";
  const diagnostics: PromptContextExportDiagnostic[] = [];
  const commandNames = new Set([...options.existingCommands ?? []].map(commandNameFromValue).filter((name): name is string => Boolean(name)));
  const initialSlug = sanitizeExportSlug(options.slug ?? options.commandName ?? "prompt-export");
  const basePathResult = await resolveInitialOutputPath(options, root, initialSlug, diagnostics);
  if (!basePathResult.ok) return { ok: false, format: options.format, slug: initialSlug, collisionPolicy: policy, diagnostics };

  const basePath = basePathResult.path;
  const explicitFilePath = Boolean(options.outputPath) && !basePathResult.directoryLike;
  const maxAttempts = 100;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const suffix = attempt === 0 ? undefined : attempt + 1;
    const outputPath = suffix === undefined ? basePath : suffixOutputPath(basePath, suffix, options.format);
    const slug = slugForResolvedPath(options.format, outputPath, suffix === undefined ? initialSlug : `${initialSlug}-${suffix}`, explicitFilePath);
    const commandName = commandNameForResolvedPath(options, outputPath, slug, suffix);
    const pathCollision = await pathExists(outputPath, options.pathExists);
    const commandCollision = commandName ? commandNames.has(commandName) : false;

    if (!pathCollision && !commandCollision) {
      const relativePath = safeRelative(root, outputPath);
      if (attempt > 0) diagnostics.push(diagnostic("info", "context-export-suffixed-output", `Using collision-safe suffix '${suffix}'`, outputPath, commandName));
      return { ok: true, format: options.format, slug, outputPath, ...(relativePath ? { relativePath } : {}), ...(commandName ? { commandName } : {}), collisionPolicy: policy, diagnostics };
    }

    const collisionDiagnostics = collisionDiagnosticsFor(outputPath, commandName, pathCollision, commandCollision);
    if (policy === "suffix") {
      diagnostics.push(...collisionDiagnostics.map(item => ({ ...item, severity: "info" as const })));
      continue;
    }
    diagnostics.push(...collisionDiagnostics);
    if (policy === "overwrite" && !commandCollision) {
      const relativePath = safeRelative(root, outputPath);
      diagnostics.push(diagnostic("warning", "context-export-overwrite", `Existing file will be overwritten: ${outputPath}`, outputPath, commandName));
      return { ok: true, format: options.format, slug, outputPath, ...(relativePath ? { relativePath } : {}), ...(commandName ? { commandName } : {}), collisionPolicy: policy, diagnostics };
    }
    if (policy === "overwrite" && commandCollision) {
      diagnostics.push(diagnostic("error", "context-export-command-collision-not-overwritable", `Command '${commandName}' already exists and cannot be safely overwritten by writing a file`, outputPath, commandName));
    }
    return { ok: false, format: options.format, slug, outputPath, ...(commandName ? { commandName } : {}), collisionPolicy: policy, diagnostics };
  }

  diagnostics.push(diagnostic("error", "context-export-collision-suffix-exhausted", `Could not find a free output path after ${maxAttempts} attempts`, basePath));
  return { ok: false, format: options.format, slug: initialSlug, outputPath: basePath, collisionPolicy: policy, diagnostics };
}

export async function writeContextExportFile(options: ContextExportWriteOptions): Promise<ContextExportPathResult> {
  const result = await resolveContextExportPath(options);
  if (!result.ok) return result;
  await mkdir(dirname(result.outputPath), { recursive: true });
  await writeFile(result.outputPath, options.content, "utf8");
  return result;
}

async function resolveInitialOutputPath(options: ContextExportPathOptions, root: string, slug: string, diagnostics: PromptContextExportDiagnostic[]): Promise<{ ok: true; path: string; directoryLike: boolean } | { ok: false }> {
  const configuredPath = options.outputPath ?? defaultContextExportRelativePath(options.format, slug);
  const absoluteConfiguredPath = isAbsolute(configuredPath);
  const resolvedConfiguredPath = absoluteConfiguredPath ? resolve(configuredPath) : resolve(root, configuredPath);
  const outsideRoot = !isInside(root, resolvedConfiguredPath);
  if (outsideRoot && !(absoluteConfiguredPath && options.allowAbsoluteOutput)) {
    diagnostics.push(diagnostic("error", "context-export-output-outside-root", `Output path '${configuredPath}' resolves outside project root '${root}'`, resolvedConfiguredPath));
    return { ok: false };
  }

  const directoryLike = await destinationIsDirectoryLike(configuredPath, resolvedConfiguredPath);
  const finalPath = directoryLike ? join(resolvedConfiguredPath, defaultFilename(options.format, slug)) : resolvedConfiguredPath;
  if (!isInside(root, finalPath) && !(isAbsolute(finalPath) && options.allowAbsoluteOutput)) {
    diagnostics.push(diagnostic("error", "context-export-output-outside-root", `Output path '${configuredPath}' resolves outside project root '${root}'`, finalPath));
    return { ok: false };
  }
  return { ok: true, path: finalPath, directoryLike };
}

async function destinationIsDirectoryLike(originalPath: string, resolvedPath: string): Promise<boolean> {
  if (originalPath.endsWith("/") || originalPath.endsWith("\\")) return true;
  try {
    return (await stat(resolvedPath)).isDirectory();
  } catch {
    return extname(basename(originalPath)) === "";
  }
}

async function pathExists(path: string, customExists: ContextExportPathOptions["pathExists"]): Promise<boolean> {
  if (customExists) return await customExists(path);
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function defaultFilename(format: PromptContextExportFormat, slug: string): string {
  return basename(defaultContextExportRelativePath(format, slug));
}

function slugForResolvedPath(format: PromptContextExportFormat, outputPath: string, fallbackSlug: string, explicitFilePath: boolean): string {
  if (format !== "pi-command-markdown" || !explicitFilePath) return sanitizeExportSlug(fallbackSlug);
  return sanitizeExportSlug(stripKnownSuffix(basename(outputPath), format));
}

function commandNameForResolvedPath(options: ContextExportPathOptions, outputPath: string, slug: string, suffix: number | undefined): string | undefined {
  if (options.format === "prompt-markdown") return undefined;
  if (options.format === "pi-command-markdown") return sanitizeExportSlug(stripKnownSuffix(basename(outputPath), options.format));
  const explicitCommandName = options.commandName?.trim();
  if (explicitCommandName) return suffix === undefined ? explicitCommandName : suffixCommandName(explicitCommandName, suffix);
  return defaultContextExportCommandName(options.format, slug) || `prompt:${slug}`;
}

function suffixOutputPath(path: string, suffix: number, format: PromptContextExportFormat): string {
  if (format === "context-command-spec" && path.endsWith(".context-command.json")) return `${path.slice(0, -".context-command.json".length)}-${suffix}.context-command.json`;
  const extension = extname(path);
  return extension ? `${path.slice(0, -extension.length)}-${suffix}${extension}` : `${path}-${suffix}`;
}

function suffixCommandName(commandName: string, suffix: number): string {
  const colonIndex = commandName.lastIndexOf(":");
  if (colonIndex < 0) return `${commandName}-${suffix}`;
  return `${commandName.slice(0, colonIndex + 1)}${commandName.slice(colonIndex + 1)}-${suffix}`;
}

function stripKnownSuffix(fileName: string, format: PromptContextExportFormat): string {
  if (format === "context-command-spec" && fileName.endsWith(".context-command.json")) return fileName.slice(0, -".context-command.json".length);
  if (fileName.endsWith(".md")) return fileName.slice(0, -3);
  const extension = extname(fileName);
  return extension ? fileName.slice(0, -extension.length) : fileName;
}

function collisionDiagnosticsFor(path: string, commandName: string | undefined, pathCollision: boolean, commandCollision: boolean): PromptContextExportDiagnostic[] {
  return [
    ...(pathCollision ? [diagnostic("error", "context-export-output-exists", `Output path already exists: ${path}`, path, commandName)] : []),
    ...(commandCollision && commandName ? [diagnostic("error", "context-export-command-name-collision", `Command '${commandName}' already exists`, path, commandName)] : []),
  ];
}

function commandNameFromValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.name === "string" && record.name.trim()) return record.name.trim();
  if (typeof record.commandName === "string" && record.commandName.trim()) return record.commandName.trim();
  if (typeof record.command === "string" && record.command.trim()) return record.command.trim();
  return undefined;
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function safeRelative(root: string, candidate: string): string | undefined {
  return isInside(root, candidate) ? relative(root, candidate) || basename(candidate) : undefined;
}

function diagnostic(severity: PromptContextExportDiagnostic["severity"], code: string, message: string, path?: string, commandName?: string): PromptContextExportDiagnostic {
  return { severity, code, message, ...(path ? { path } : {}), ...(commandName ? { commandName } : {}) };
}
