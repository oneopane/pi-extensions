import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { DomainRegistry } from "@oneopane/shared/improvement";

interface SourceInfo {
  source?: string;
  path?: string;
  scope?: string;
  origin?: string;
}

interface DiscoveredResource {
  name?: string;
  description?: string;
  sourceInfo?: SourceInfo;
  source?: string;
}

export function discoverExtensionDomains(pi: ExtensionAPI, registry: DomainRegistry): void {
  const sources = new Map<string, { commands: string[]; tools: string[]; path?: string }>();
  for (const command of safeList(() => (pi as any).getCommands?.()) as DiscoveredResource[]) {
    const source = plausibleExtensionSource(command.sourceInfo, command.source);
    if (!source) continue;
    const entry = ensureSource(sources, source, command.sourceInfo?.path);
    if (command.name) entry.commands.push(command.name);
  }
  for (const tool of safeList(() => (pi as any).getAllTools?.()) as DiscoveredResource[]) {
    const source = plausibleExtensionSource(tool.sourceInfo, tool.source);
    if (!source) continue;
    const entry = ensureSource(sources, source, tool.sourceInfo?.path);
    if (tool.name) entry.tools.push(tool.name);
  }

  for (const [source, details] of sources) {
    const id = domainIdFromSource(source);
    if (!id) continue;
    const existing = registry.get(id);
    if (existing && existing.autoDiscovered === false) continue;
    registry.registerSync({
      id,
      displayName: displayNameFromSource(source),
      description: `Auto-discovered Pi extension domain from ${details.path ?? source}.`,
      autoDiscovered: true,
      categories: [
        { id: "note", label: "Note", kind: "note" },
        { id: "issue", label: "Issue", kind: "issue" },
        { id: "annotation", label: "Annotation", kind: "annotation" }
      ],
      targetTypes: [
        ...details.commands.slice(0, 50).map(name => ({ type: `command:${name}`, label: `/${name}` })),
        ...details.tools.slice(0, 50).map(name => ({ type: `tool:${name}`, label: name }))
      ]
    });
  }
}

function safeList(read: () => unknown): unknown[] {
  try {
    const value = read();
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function plausibleExtensionSource(sourceInfo?: SourceInfo, fallback?: string): string | undefined {
  if (!sourceInfo && fallback !== "extension") return undefined;
  const source = sourceInfo?.source;
  if (!source || source === "builtin" || source === "sdk") return undefined;
  if (fallback && fallback !== "extension") return undefined;
  return source;
}

function ensureSource(sources: Map<string, { commands: string[]; tools: string[]; path?: string }>, source: string, path?: string) {
  let entry = sources.get(source);
  if (!entry) {
    entry = { commands: [], tools: [], path };
    sources.set(source, entry);
  } else if (!entry.path && path) entry.path = path;
  return entry;
}

export function domainIdFromSource(source: string): string | undefined {
  const base = source
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/\.(ts|js|mjs|cjs)$/i, "")
    .replace(/[^a-zA-Z0-9_.-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return base || undefined;
}

export function displayNameFromSource(source: string): string {
  const id = domainIdFromSource(source) ?? source;
  return id.split(/[-_.]+/).filter(Boolean).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(" ") || source;
}
