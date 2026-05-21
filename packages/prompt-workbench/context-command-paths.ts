import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import type { PromptAssetScope } from "@oneopane/shared/prompt";

export const PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS_ENV = "PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS";

export type ContextCommandSearchSource = "xdg" | "pi-global" | "project" | "env" | "explicit";

export interface ContextCommandSearchDir {
  dir: string;
  scope: PromptAssetScope;
  source: ContextCommandSearchSource;
  /** Low-to-high precedence. Later directories override earlier ones. */
  precedence: number;
}

export interface ContextCommandPathResolverOptions {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  /** Explicit configured paths. These are highest precedence and primarily for tests/future config files. */
  contextCommandPaths?: string[];
}

export function getContextCommandSearchDirs(cwd: string, options: ContextCommandPathResolverOptions = {}): ContextCommandSearchDir[] {
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const candidates: Array<Omit<ContextCommandSearchDir, "precedence">> = [
    {
      dir: join(resolveXdgConfigHome(env, home), "pi", "prompt-workbench", "context-commands"),
      scope: "global",
      source: "xdg",
    },
    {
      dir: join(home, ".pi", "agent", "prompt-workbench", "context-commands"),
      scope: "global",
      source: "pi-global",
    },
    {
      dir: resolve(cwd, ".pi", "prompt-workbench", "context-commands"),
      scope: "project",
      source: "project",
    },
    ...splitContextCommandPathList(env[PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS_ENV], cwd).map(dir => ({
      dir,
      scope: "env" as const,
      source: "env" as const,
    })),
    ...(options.contextCommandPaths ?? []).map(dir => ({
      dir: normalizeConfiguredPath(dir, cwd),
      scope: "env" as const,
      source: "explicit" as const,
    })),
  ];

  return dedupeLast(candidates).map((item, index) => ({ ...item, precedence: index }));
}

export function splitContextCommandPathList(value: string | undefined, cwd: string): string[] {
  if (!value) return [];
  return value
    .split(delimiter)
    .map(item => item.trim())
    .filter(Boolean)
    .map(item => normalizeConfiguredPath(item, cwd));
}

function resolveXdgConfigHome(env: NodeJS.ProcessEnv, home: string): string {
  const configured = env.XDG_CONFIG_HOME?.trim();
  return configured ? resolve(configured) : join(home, ".config");
}

function normalizeConfiguredPath(path: string, cwd: string): string {
  return resolve(cwd, path);
}

function dedupeLast<T extends { dir: string }>(items: T[]): T[] {
  const byDir = new Map<string, T>();
  for (const item of items) {
    if (byDir.has(item.dir)) byDir.delete(item.dir);
    byDir.set(item.dir, item);
  }
  return [...byDir.values()];
}
