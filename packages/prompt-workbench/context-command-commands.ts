import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { CORE_PROMPT_COMMANDS } from "./recipe-commands";
import type { ContextCommandLoadDiagnostic, ContextCommandLoadResult, LoadedContextCommandSpec } from "./context-command-loader";

export type ContextCommandDiagnosticCode =
  | "context-command-reserved"
  | "context-command-occupied"
  | "context-command-duplicate"
  | "context-command-invalid-namespace"
  | string;

export interface ContextCommandDiagnostic {
  severity: "warning" | "error";
  code: ContextCommandDiagnosticCode;
  message: string;
  commandName?: string;
  specId?: string;
  path?: string;
}

export interface ContextCommandEntry {
  commandName: string;
  description: string;
  loaded: LoadedContextCommandSpec;
}

export interface ContextCommandMapResult {
  entries: ContextCommandEntry[];
  diagnostics: ContextCommandDiagnostic[];
}

export interface ContextCommandMapOptions {
  /** Commands that dynamic context commands may never replace. */
  reservedCommands?: Iterable<string>;
  /** Existing/generated commands to preserve, such as recipe commands or prompt templates. */
  occupiedCommands?: Iterable<string>;
  /** Defaults to true so generated dynamic commands remain in the Prompt Workbench namespace. */
  requirePromptNamespace?: boolean;
}

export interface ContextCommandRegistrationResult extends ContextCommandMapResult {
  loadDiagnostics: ContextCommandLoadDiagnostic[];
}

export type ContextCommandHandlerFactory = (entry: ContextCommandEntry) => (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;

export function buildContextCommandMap(loadResult: ContextCommandLoadResult, options: ContextCommandMapOptions = {}): ContextCommandMapResult {
  const reservedCommands = new Set(options.reservedCommands ?? CORE_PROMPT_COMMANDS);
  const occupiedCommands = new Set(options.occupiedCommands ?? []);
  const requirePromptNamespace = options.requirePromptNamespace ?? true;
  const diagnostics: ContextCommandDiagnostic[] = [];
  const byCommand = new Map<string, ContextCommandEntry>();

  for (const loaded of loadResult.loaded) {
    // Ignore lower-precedence copies of spec IDs that were overridden by the loader.
    if (loadResult.specs.get(loaded.spec.id) !== loaded) continue;

    const command = loaded.spec.command;
    if (command.enabled === false) continue;
    const commandName = command.name?.trim() || `prompt:${loaded.spec.id}`;
    if (requirePromptNamespace && !commandName.startsWith("prompt:")) {
      diagnostics.push({
        severity: "warning",
        code: "context-command-invalid-namespace",
        message: `Context command spec '${loaded.spec.id}' command '${commandName}' was skipped because dynamic Prompt Workbench commands must be in the prompt: namespace`,
        commandName,
        specId: loaded.spec.id,
        path: loaded.source.path,
      });
      continue;
    }
    if (reservedCommands.has(commandName)) {
      diagnostics.push({
        severity: "warning",
        code: "context-command-reserved",
        message: `Context command spec '${loaded.spec.id}' command '${commandName}' was skipped because it is a reserved Prompt Workbench command`,
        commandName,
        specId: loaded.spec.id,
        path: loaded.source.path,
      });
      continue;
    }
    if (occupiedCommands.has(commandName)) {
      diagnostics.push({
        severity: "warning",
        code: "context-command-occupied",
        message: `Context command spec '${loaded.spec.id}' command '${commandName}' was skipped because another command already owns that name`,
        commandName,
        specId: loaded.spec.id,
        path: loaded.source.path,
      });
      continue;
    }

    const existing = byCommand.get(commandName);
    if (existing) {
      diagnostics.push({
        severity: "warning",
        code: "context-command-duplicate",
        message: `Context command spec '${loaded.spec.id}' command '${commandName}' overrides spec '${existing.loaded.spec.id}' for the same generated command`,
        commandName,
        specId: loaded.spec.id,
        path: loaded.source.path,
      });
      byCommand.delete(commandName);
    }

    byCommand.set(commandName, {
      commandName,
      description: contextCommandDescription(loaded),
      loaded,
    });
  }

  return { entries: [...byCommand.values()], diagnostics };
}

export function registerContextCommandCommands(
  pi: ExtensionAPI,
  loadResult: ContextCommandLoadResult,
  handlerFactory: ContextCommandHandlerFactory,
  options: ContextCommandMapOptions = {},
): ContextCommandRegistrationResult {
  const commandMap = buildContextCommandMap(loadResult, options);
  for (const entry of commandMap.entries) {
    const handler = handlerFactory(entry);
    pi.registerCommand(entry.commandName, {
      description: entry.description,
      handler: async (args, ctx) => { await handler(args, ctx); },
    });
  }
  return {
    ...commandMap,
    loadDiagnostics: loadResult.diagnostics,
  };
}

function contextCommandDescription(loaded: LoadedContextCommandSpec): string {
  return loaded.spec.command.description?.trim()
    || loaded.spec.description?.trim()
    || `Prepare prompt context command ${loaded.spec.title || loaded.spec.id}`;
}
