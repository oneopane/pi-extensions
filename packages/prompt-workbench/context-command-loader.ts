import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { PromptAssetSource } from "@oneopane/shared/prompt";
import { validatePromptContextCommandExportSpec, type PromptContextCommandExportSpec, type PromptContextExportDiagnostic } from "./context-export-types";
import { getContextCommandSearchDirs, type ContextCommandPathResolverOptions, type ContextCommandSearchDir } from "./context-command-paths";

export type ContextCommandLoadSeverity = "info" | "warning" | "error";

export type ContextCommandLoadDiagnosticCode =
  | "context-command-directory-unreadable"
  | "context-command-file-unreadable"
  | "invalid-context-command-json"
  | "invalid-context-command"
  | "context-command-validation-warning"
  | "context-command-overridden"
  | string;

export interface ContextCommandLoadDiagnostic {
  severity: ContextCommandLoadSeverity;
  code: ContextCommandLoadDiagnosticCode;
  message: string;
  path?: string;
  fieldPath?: string;
  specId?: string;
  commandName?: string;
}

export interface LoadedContextCommandSpec {
  spec: PromptContextCommandExportSpec;
  source: PromptAssetSource;
  validationDiagnostics: PromptContextExportDiagnostic[];
}

export interface ContextCommandLoadResult {
  specs: Map<string, LoadedContextCommandSpec>;
  /** All valid loaded specs in load order, including specs later overridden in the final map. */
  loaded: LoadedContextCommandSpec[];
  diagnostics: ContextCommandLoadDiagnostic[];
  searchDirs: ContextCommandSearchDir[];
}

export interface LoadContextCommandSpecsOptions extends ContextCommandPathResolverOptions {
  searchDirs?: ContextCommandSearchDir[];
}

export function isContextCommandSpecFileName(name: string): boolean {
  return name.endsWith(".context-command.json");
}

export async function loadContextCommandSpecs(cwd: string, options: LoadContextCommandSpecsOptions = {}): Promise<ContextCommandLoadResult> {
  const searchDirs = options.searchDirs ?? getContextCommandSearchDirs(cwd, options);
  const specs = new Map<string, LoadedContextCommandSpec>();
  const loaded: LoadedContextCommandSpec[] = [];
  const diagnostics: ContextCommandLoadDiagnostic[] = [];

  for (const searchDir of searchDirs) {
    const files = await listContextCommandFiles(searchDir, diagnostics);
    for (const file of files) {
      const loadedSpec = await loadContextCommandSpecFile(file, searchDir, diagnostics);
      if (!loadedSpec) continue;

      const previous = specs.get(loadedSpec.spec.id);
      if (previous) {
        diagnostics.push({
          severity: "info",
          code: "context-command-overridden",
          message: `Context command spec '${loadedSpec.spec.id}' from ${loadedSpec.source.path} overrides spec from ${previous.source.path ?? "unknown source"}`,
          path: loadedSpec.source.path,
          specId: loadedSpec.spec.id,
          commandName: loadedSpec.spec.command.name,
        });
      }

      specs.set(loadedSpec.spec.id, loadedSpec);
      loaded.push(loadedSpec);
    }
  }

  return { specs, loaded, diagnostics, searchDirs };
}

export function renderContextCommandSpecsDoctor(loadResult: ContextCommandLoadResult): string {
  const lines: string[] = [];
  lines.push("# Prompt Workbench context commands");
  lines.push("");
  lines.push("## Search directories");
  if (loadResult.searchDirs.length === 0) lines.push("- none");
  for (const dir of loadResult.searchDirs) lines.push(`- ${dir.dir}\n  - source: ${dir.source}\n  - scope: ${dir.scope}\n  - precedence: ${dir.precedence}`);
  lines.push("");
  lines.push("## Loaded context command specs");
  if (loadResult.loaded.length === 0) lines.push("- none");
  for (const loaded of loadResult.loaded) {
    const final = loadResult.specs.get(loaded.spec.id) === loaded ? "active" : "overridden";
    lines.push(`- ${loaded.spec.id} (${final}) — ${loaded.spec.title}\n  - command: ${loaded.spec.command.enabled === false ? "disabled" : loaded.spec.command.name}\n  - mode: ${loaded.spec.context.mode}\n  - sources: ${loaded.spec.context.sources.length}\n  - source: ${loaded.source.scope}:${loaded.source.path ?? loaded.source.uri ?? "unknown"}\n  - sha256: ${loaded.source.sha256 ?? "unknown"}`);
  }
  lines.push("");
  lines.push("## Diagnostics");
  if (loadResult.diagnostics.length === 0) lines.push("- none");
  for (const diagnostic of loadResult.diagnostics) lines.push(`- ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.path ? ` (${diagnostic.path})` : ""}`);
  lines.push("");
  lines.push("Context command specs are data-only. Loading/doctor flows do not submit prompts or execute downstream work.");
  return lines.join("\n");
}

async function listContextCommandFiles(searchDir: ContextCommandSearchDir, diagnostics: ContextCommandLoadDiagnostic[]): Promise<string[]> {
  if (!existsSync(searchDir.dir)) return [];
  try {
    const entries = await readdir(searchDir.dir, { withFileTypes: true });
    return entries
      .filter(entry => entry.isFile() && isContextCommandSpecFileName(entry.name))
      .map(entry => join(searchDir.dir, entry.name))
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "context-command-directory-unreadable",
      message: `Context command directory could not be read: ${error instanceof Error ? error.message : String(error)}`,
      path: searchDir.dir,
    });
    return [];
  }
}

async function loadContextCommandSpecFile(file: string, searchDir: ContextCommandSearchDir, diagnostics: ContextCommandLoadDiagnostic[]): Promise<LoadedContextCommandSpec | undefined> {
  let content: string;
  try {
    content = await readFile(file, "utf8");
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "context-command-file-unreadable",
      message: `Context command spec file could not be read: ${error instanceof Error ? error.message : String(error)}`,
      path: file,
    });
    return undefined;
  }

  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "invalid-context-command-json",
      message: `Context command spec JSON could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
      path: file,
    });
    return undefined;
  }

  const validation = validatePromptContextCommandExportSpec(value);
  diagnostics.push(...validation.diagnostics.map(diagnostic => validationDiagnosticToLoadDiagnostic(diagnostic, file)));
  if (!validation.ok) return undefined;

  const source: PromptAssetSource = {
    scope: searchDir.scope,
    path: resolve(file),
    uri: pathToFileURL(resolve(file)).href,
    sha256: sha256(content),
  };

  return {
    spec: {
      ...validation.spec,
      provenance: {
        ...validation.spec.provenance,
        source,
      },
    },
    source,
    validationDiagnostics: validation.diagnostics,
  };
}

function validationDiagnosticToLoadDiagnostic(diagnostic: PromptContextExportDiagnostic, file: string): ContextCommandLoadDiagnostic {
  return {
    severity: diagnostic.severity === "error" ? "error" : diagnostic.severity,
    code: diagnostic.severity === "error" ? "invalid-context-command" : "context-command-validation-warning",
    message: `${diagnostic.code}: ${diagnostic.message}`,
    path: file,
    fieldPath: diagnostic.path,
    specId: diagnostic.specId,
    commandName: diagnostic.commandName,
  };
}

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}
