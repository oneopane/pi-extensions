import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

type ResourceKey = "packages" | "extensions" | "skills" | "prompts" | "themes";
type SettingsScope = "global" | "project";
type ApplyMode = "session" | SettingsScope;
type CommandMode = ApplyMode | "clear-session";
type SettingsJson = Record<string, unknown> & Partial<Record<ResourceKey, unknown>> & { enableSkillCommands?: unknown };
type SessionResourceState = Pick<SettingsJson, ResourceKey> & { enableSkillCommands?: unknown };
type AutocompleteItem = { value: string; label: string; description?: string };

const RESOURCE_KEYS: ResourceKey[] = ["packages", "extensions", "skills", "prompts", "themes"];
let sessionResources: SessionResourceState | undefined;

export default function registerPiResourceControl(pi: ExtensionAPI) {
  (pi.on as (event: string, handler: () => unknown) => void)("resources_discover", () => {
    if (!sessionResources) return undefined;
    return buildSessionResourceDiscovery(sessionResources);
  });

  pi.registerCommand("pi-resources", {
    description: "Toggle Pi packages/extensions/skills/prompts/themes for this session, project, or global settings",
    getArgumentCompletions: getPiResourcesArgumentCompletions,
    handler: async (args, ctx) => runPiResourcesCommand(args, ctx),
  });
}

export function getPiResourcesArgumentCompletions(prefix: string): AutocompleteItem[] | null {
  const options: AutocompleteItem[] = [
    { value: "session", label: "session", description: "Change resources only for this Pi process" },
    { value: "project", label: "project", description: "Edit .pi/settings.json" },
    { value: "global", label: "global", description: "Edit ~/.pi/agent/settings.json" },
    { value: "clear-session", label: "clear-session", description: "Clear in-memory session-only overrides" },
    { value: "--help", label: "--help", description: "Show usage" },
  ];
  const trimmed = prefix.trimStart();
  if (trimmed.includes(" ")) return null;
  return options.filter((item) => item.value.startsWith(trimmed));
}

export function parsePiResourcesArgs(args: string): { help?: boolean; mode?: CommandMode; error?: string } {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return {};
  if (tokens.length > 1) return { error: "Usage: /pi-resources [session|project|global|clear-session]" };
  const token = tokens[0];
  if (token === "--help" || token === "-h" || token === "help") return { help: true };
  if (token === "session" || token === "project" || token === "global" || token === "clear-session") return { mode: token };
  return { error: `Unknown /pi-resources argument: ${token}` };
}

async function selectApplyMode(ctx: ExtensionCommandContext): Promise<CommandMode | undefined> {
  const modeChoice = await ctx.ui.select("Apply Pi resource changes where?", [
    "this session only (in-memory until process exit)",
    "project settings (.pi/settings.json)",
    "global settings (~/.pi/agent/settings.json)",
    sessionResources ? "clear this-session overrides" : "cancel",
  ]);
  if (!modeChoice || modeChoice === "cancel") return undefined;
  if (modeChoice === "clear this-session overrides") return "clear-session";
  return modeChoice.startsWith("this session") ? "session" : modeChoice.startsWith("project") ? "project" : modeChoice.startsWith("global") ? "global" : undefined;
}

async function runPiResourcesCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
  const parsed = parsePiResourcesArgs(args);
  if (parsed.help) {
    ctx.ui.notify(
      "Usage: /pi-resources [session|project|global|clear-session]\nInteractive toggles for this session or global/project Pi settings resources. Session changes are in-memory only; persisted changes write a .bak-* backup and can reload after saving.",
      "info",
    );
    return;
  }
  if (parsed.error) {
    ctx.ui.notify(parsed.error, "error");
    return;
  }

  if (!ctx.hasUI) {
    ctx.ui.notify("/pi-resources requires an interactive UI.", "error");
    return;
  }

  const mode = parsed.mode ?? await selectApplyMode(ctx);
  if (!mode) return;
  if (mode === "clear-session") {
    sessionResources = undefined;
    const reload = await ctx.ui.confirm("Reload Pi now?", "Session-only resource overrides were cleared. Reload to apply discovery changes.");
    if (reload) await ctx.reload();
    return;
  }

  const settingsPath = mode === "session" ? undefined : resolveSettingsPath(mode, ctx.cwd);
  const load = settingsPath ? await loadSettings(settingsPath) : { ok: true as const, settings: sessionResources ?? {} };
  if (!load.ok) {
    ctx.ui.notify(load.error, "error");
    return;
  }

  let settings = load.settings;
  let changed = false;

  while (true) {
    const action = await ctx.ui.select("Pi resource settings", [
      ...RESOURCE_KEYS.map((key) => `${key} (${getStringArray(settings, key).length})`),
      `enableSkillCommands (${settings.enableSkillCommands === false ? "off" : "on/default"})`,
      changed ? "save changes" : "close",
    ]);
    if (!action || action === "close") return;
    if (action === "save changes") break;

    if (action.startsWith("enableSkillCommands")) {
      settings = { ...settings, enableSkillCommands: settings.enableSkillCommands === false };
      changed = true;
      continue;
    }

    const key = RESOURCE_KEYS.find((candidate) => action.startsWith(candidate));
    if (!key) continue;
    const next = await editResourceList(key, settings, ctx);
    if (next) {
      settings = next;
      changed = true;
    }
  }

  if (mode === "session") {
    sessionResources = pickSessionResources(settings);
    const reload = await ctx.ui.confirm("Reload Pi now?", "Saved session-only resource overrides in memory. They affect only this Pi process after reload and will not change settings files.");
    if (reload) {
      await ctx.reload();
      return;
    }
    ctx.ui.notify("Session-only resource overrides saved in memory. Run /reload to apply resource discovery changes. Other Pi processes are unaffected.", "info");
    return;
  }

  const writeResult = await writeSettingsWithBackup(settingsPath!, settings);
  if (!writeResult.ok) {
    ctx.ui.notify(writeResult.error, "error");
    return;
  }

  const reload = await ctx.ui.confirm("Reload Pi now?", `Saved ${settingsPath}\nBackup: ${writeResult.backupPath}`);
  if (reload) {
    await ctx.reload();
    return;
  }
  ctx.ui.notify(`Saved ${settingsPath}. Run /reload to apply resource changes. Backup: ${writeResult.backupPath}`, "info");
}

async function editResourceList(key: ResourceKey, settings: SettingsJson, ctx: ExtensionCommandContext): Promise<SettingsJson | undefined> {
  const current = getStringArray(settings, key);
  const choices = [
    "add entry",
    ...current.map((entry) => `remove ${entry}`),
    "back",
  ];
  const action = await ctx.ui.select(`${key}: add or remove an exact settings entry`, choices);
  if (!action || action === "back") return undefined;
  if (action === "add entry") {
    const value = (await ctx.ui.input(`Add ${key} entry`, "Enter the exact package/path/glob string"))?.trim();
    if (!value) return undefined;
    return setStringArray(settings, key, addUnique(current, value));
  }
  const value = action.slice("remove ".length);
  const ok = await ctx.ui.confirm(`Remove ${key} entry?`, value);
  if (!ok) return undefined;
  return setStringArray(settings, key, current.filter((entry) => entry !== value));
}

export function resolveSettingsPath(scope: SettingsScope, cwd: string, home = os.homedir()): string {
  return scope === "global" ? path.join(home, ".pi", "agent", "settings.json") : path.join(cwd, ".pi", "settings.json");
}

export function getStringArray(settings: SettingsJson, key: ResourceKey): string[] {
  const value = settings[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function setStringArray(settings: SettingsJson, key: ResourceKey, values: string[]): SettingsJson {
  const existing = settings[key];
  const preserved = Array.isArray(existing) ? existing.filter((item) => typeof item !== "string") : [];
  return { ...settings, [key]: [...values, ...preserved] };
}

export function addUnique(values: string[], value: string): string[] {
  return values.includes(value) ? values : [...values, value];
}

export function pickSessionResources(settings: SettingsJson): SessionResourceState {
  const state: SessionResourceState = {};
  for (const key of RESOURCE_KEYS) {
    const values = getStringArray(settings, key);
    if (values.length) state[key] = values;
  }
  if (typeof settings.enableSkillCommands === "boolean") state.enableSkillCommands = settings.enableSkillCommands;
  return state;
}

export function buildSessionResourceDiscovery(settings: SessionResourceState): Partial<Record<"packagePaths" | "extensionPaths" | "skillPaths" | "promptPaths" | "themePaths" | "enableSkillCommands", unknown>> {
  return {
    packagePaths: getStringArray(settings, "packages"),
    extensionPaths: getStringArray(settings, "extensions"),
    skillPaths: getStringArray(settings, "skills"),
    promptPaths: getStringArray(settings, "prompts"),
    themePaths: getStringArray(settings, "themes"),
    ...(typeof settings.enableSkillCommands === "boolean" ? { enableSkillCommands: settings.enableSkillCommands } : {}),
  };
}

export function parseSettingsJson(text: string): { ok: true; settings: SettingsJson } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, settings: {} };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, error: "settings.json must contain a JSON object" };
    return { ok: true, settings: parsed as SettingsJson };
  } catch (error) {
    return { ok: false, error: `Invalid settings JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function loadSettings(settingsPath: string): Promise<{ ok: true; settings: SettingsJson } | { ok: false; error: string }> {
  try {
    return parseSettingsJson(await readFile(settingsPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, settings: {} };
    return { ok: false, error: `Unable to read ${settingsPath}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function writeSettingsWithBackup(settingsPath: string, settings: SettingsJson): Promise<{ ok: true; backupPath: string } | { ok: false; error: string }> {
  try {
    await mkdir(path.dirname(settingsPath), { recursive: true });
    const backupPath = `${settingsPath}.bak-${backupStamp()}`;
    try {
      await copyFile(settingsPath, backupPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await writeFile(backupPath, "{}\n", "utf8");
    }
    await writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    return { ok: true, backupPath };
  } catch (error) {
    return { ok: false, error: `Unable to save ${settingsPath}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function backupStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
