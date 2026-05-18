import { isAbsolute, join, resolve } from "node:path";
import { DEFAULT_GLOBAL_STORE_DIR, DEFAULT_PROJECT_STORE_DIR } from "../improvement/constants";

export type StoreScope = "global" | "project";

export function resolveStoreDir(options: { cwd?: string; storeDir?: string; scope?: StoreScope } = {}): string {
  const cwd = options.cwd ?? process.cwd();
  const envDir = process.env.IMPROVEMENT_KIT_STORE_DIR;
  const rawScope = process.env.IMPROVEMENT_KIT_STORE_SCOPE;
  const scope = options.scope ?? (rawScope === "project" || rawScope === "global" ? rawScope : "global");
  const selected = options.storeDir ?? envDir ?? (scope === "project" ? DEFAULT_PROJECT_STORE_DIR : DEFAULT_GLOBAL_STORE_DIR);
  return isAbsolute(selected) ? selected : resolve(cwd, selected);
}

export function eventsPath(storeDir: string): string {
  return join(storeDir, "events.jsonl");
}

export function statePath(storeDir: string): string {
  return join(storeDir, "state.json");
}
