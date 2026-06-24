import { resolve } from "node:path";

export function isSafeRelativePath(path: string | undefined): boolean {
  if (!path) return true;
  if (path.startsWith("/") || path.startsWith("~") || path.includes("\0")) return false;
  if (/^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\")) return false;
  return !path.split(/[\\/]+/).some((part) => part === "..");
}

export function assertSafeRelativePath(path: string | undefined, label = "path"): void {
  if (!isSafeRelativePath(path)) throw new Error(`${label} must be safe and relative (no absolute paths, ~, or .. segments).`);
}

export function resolveScopedRoot(root: string, path?: string): { root: string; scopeAbs: string; scopeRel: string } {
  const rootAbs = resolve(root);
  assertSafeRelativePath(path, "path");
  const scopeAbs = resolve(rootAbs, path ?? ".");
  if (scopeAbs !== rootAbs && !scopeAbs.startsWith(rootAbs + "/")) throw new Error("Scoped path escapes root.");
  return { root: rootAbs, scopeAbs, scopeRel: path || "." };
}
