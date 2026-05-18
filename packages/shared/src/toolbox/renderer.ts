import type { Component } from "@earendil-works/pi-tui";
import { createLineBlock } from "./lineBlock";
import { defaultStatusGlyph, defaultStatusThemeToken, normalizeToolBoxStatus } from "./status";
import { renderSections, sortSections } from "./sections";
import { asRecord, collectFields, findArray, findObject, findScalar, firstContentText } from "./extract";
import { bold, compactArgValue, compactValue, entriesByPriority, expandedArgLines, formatDuration, oneLine, previewLines, safeJson, style, tableCell, valueSize } from "./formatting";
import type { ToolBoxHelpers, ToolBoxRenderConfig, ToolBoxRenderContext, ToolBoxRendererContext, ToolBoxRenderers, ToolBoxResultOptions, ToolBoxSection, ToolBoxSectionProvider, ToolBoxStatusInfo, ToolBoxProfile } from "./types";

const DEFAULT_ARG_PRIORITY = ["action", "kind", "mode", "target", "cwd", "id", "name", "timeoutMs"];

export const toolBoxHelpers: ToolBoxHelpers = {
  asRecord,
  firstContentText,
  findScalar,
  findObject,
  findArray,
  collectFields,
  safeJson,
  oneLine,
  compactValue,
  valueSize,
  previewLines,
  compactArgValue,
  expandedArgLines,
  tableCell,
  entriesByPriority,
  formatDuration,
  style,
  bold
};

function familyBadge(profile: ToolBoxProfile): string {
  return profile.family ? `[${profile.family}]` : "";
}

function callState(context?: ToolBoxRendererContext): string | undefined {
  if (!context) return undefined;
  if (context.isError) return "error";
  if (context.executionStarted && !context.isPartial) return "completed";
  if (context.executionStarted) return "running";
  return "queued";
}

function defaultGetDetails(result: unknown): Record<string, unknown> {
  return asRecord((result as { details?: unknown } | undefined)?.details);
}

function defaultText(result: unknown): string | undefined {
  return firstContentText(result);
}

function defaultSummary(result: unknown, details: Record<string, unknown>, getText: (result: unknown) => string | undefined): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (parts.length >= 6) break;
    if (["string", "number", "boolean"].includes(typeof value)) parts.push(`${key}=${value}`);
    else if (Array.isArray(value)) parts.push(`${key}=${value.length}`);
  }
  if (parts.length) return parts.join(" · ");
  const text = getText(result)?.replace(/\s+/g, " ").trim();
  return text ? compactValue(text, 180) : "completed";
}

function normalizeProviderStatus(status: string | ToolBoxStatusInfo | undefined): ToolBoxStatusInfo | undefined {
  return typeof status === "string" ? { status } : status;
}

function collectProviderSections(providers: readonly ToolBoxSectionProvider<any>[] | undefined, ctx: ToolBoxRenderContext<any>): ToolBoxSection[] {
  const sections: ToolBoxSection[] = [];
  for (const provider of providers ?? []) {
    const provided = provider(ctx);
    if (provided?.length) sections.push(...provided);
  }
  return sections;
}

export function createDefaultDebugSectionProvider(options: {
  activityItems?: (details: Record<string, unknown>) => unknown[] | undefined;
  activityType?: (item: unknown) => string;
  activityTypeLimit?: number;
} = {}): ToolBoxSectionProvider {
  return (ctx: ToolBoxRenderContext) => {
    const activities = options.activityItems?.(ctx.details);
    const activityCounts = new Map<string, number>();
    for (const item of activities ?? []) {
      const type = options.activityType?.(item) ?? "event";
      activityCounts.set(type, (activityCounts.get(type) ?? 0) + 1);
    }
    const activityLines = [...activityCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, options.activityTypeLimit ?? 6)
      .map(([type, count]) => `activity type ${type}: ${count}`);
    return [{
      title: "Debug:",
      lines: [
        ctx.context?.toolCallId ? `toolCallId: ${ctx.context.toolCallId}` : undefined,
        ctx.context?.argsComplete !== undefined ? `argsComplete: ${Boolean(ctx.context.argsComplete)}` : undefined,
        ctx.context?.executionStarted !== undefined ? `executionStarted: ${Boolean(ctx.context.executionStarted)}` : undefined,
        `expanded: ${Boolean(ctx.options.expanded)}`,
        `isPartial: ${Boolean(ctx.options.isPartial)}`,
        `result keys: ${Object.keys(asRecord(ctx.result)).join(",") || "none"}`,
        `details keys: ${Object.keys(ctx.details).slice(0, 12).join(",") || "none"}`,
        activities ? `activity events: ${activities.length}` : undefined,
        ...activityLines
      ].filter((line): line is string => Boolean(line))
    }];
  };
}

export const defaultDebugSectionProvider = createDefaultDebugSectionProvider();

function resultContext(profile: ToolBoxProfile, result: unknown, details: Record<string, unknown>, mode: string, status: string, options: ToolBoxResultOptions, theme: unknown, context: ToolBoxRendererContext | undefined): ToolBoxRenderContext {
  return {
    result,
    details,
    profile,
    mode,
    status,
    options: { expanded: options.expanded, isPartial: options.isPartial },
    theme,
    context,
    helpers: toolBoxHelpers
  };
}

export function createRenderers<TProfile extends ToolBoxProfile = ToolBoxProfile>(config: ToolBoxRenderConfig<TProfile>): ToolBoxRenderers {
  const getDetails = config.getDetails ?? defaultGetDetails;
  const getText = config.getText ?? defaultText;
  const glyphFor = config.statusGlyph ?? defaultStatusGlyph;
  const tokenFor = config.statusThemeToken ?? defaultStatusThemeToken;
  const genericDebugProvider = createDefaultDebugSectionProvider({ activityItems: config.activityItems, activityType: config.activityType });

  function lineBlock(lines: string[] | string, profile: ToolBoxProfile, theme?: unknown): Component {
    return createLineBlock(lines, { styleLine: profile.lineStyle, splitNarrowLine: profile.splitNarrowLine, theme });
  }

  function renderCall(args: unknown, theme?: unknown, context?: ToolBoxRendererContext): Component {
    const profile = config.profile;
    const mode = config.modeStore.get();
    const argRecord = asRecord(args);
    const priority = profile.argPriority ?? config.defaultArgPriority ?? DEFAULT_ARG_PRIORITY;
    const entries = entriesByPriority(argRecord, priority);
    const badge = style(theme, "muted", familyBadge(profile));
    const label = style(theme, "toolTitle", bold(theme, `${badge ? `${badge} ` : ""}${profile.label}`));
    const shown = entries.slice(0, 4).map(([key, value]) => `${key}=${compactArgValue(value, 70)}`).join(" ");
    if (!context?.expanded || mode === "compact") {
      return lineBlock(`${label}${shown ? ` ${style(theme, "muted", shown)}` : ""}`, profile, theme);
    }

    const state = callState(context);
    const callId = context.toolCallId ? ` ${style(theme, "muted", `(expanded · ${context.toolCallId})`)}` : "";
    const lines = [`${label}${callId}`];
    lines.push(`Status: ${[state, context.argsComplete ? "args complete" : "args streaming"].filter(Boolean).join(" · ")}`);
    if (entries.length) {
      lines.push("Arguments:");
      for (const [key, value] of entries.slice(0, 10)) lines.push(...expandedArgLines(key, value, 8));
      if (entries.length > 10) lines.push(`  … ${entries.length - 10} more argument(s)`);
    } else {
      lines.push("No arguments.");
    }
    return lineBlock(lines, profile, theme);
  }

  function renderResult(result: unknown, options: ToolBoxResultOptions = {}, theme?: unknown, context?: ToolBoxRendererContext): Component {
    const profile = (options.profile ?? config.profile) as ToolBoxProfile;
    const mode = config.modeStore.get();
    const details = getDetails(result);
    const preStatusCtx = resultContext(profile, result, details, mode, "completed", options, theme, context);
    const suppliedStatus = normalizeProviderStatus(profile.status?.(preStatusCtx));
    const status = suppliedStatus?.status ?? normalizeToolBoxStatus(details, context, options.isPartial);
    const ctx = resultContext(profile, result, details, mode, status, options, theme, context);
    const summary = suppliedStatus?.summary ?? profile.summarize?.(ctx) ?? defaultSummary(result, details, getText);

    if (mode === "answer-only" && profile.answerOnly) {
      const text = getText(result);
      if (text) return lineBlock(previewLines(text), profile, theme);
    }

    if (mode === "copy-friendly") {
      const copyLines = profile.copyLines?.(ctx) ?? [
        "Tool Invocation Summary",
        `- Tool: ${profile.label}`,
        profile.family ? `- Family: ${profile.family}` : undefined,
        `- Status: ${status}`,
        summary ? `- Summary: ${summary}` : undefined
      ].filter((line): line is string => Boolean(line));
      return lineBlock(copyLines, profile, theme);
    }

    const prefix = style(theme, suppliedStatus?.themeToken ?? tokenFor(status), `${suppliedStatus?.glyph ?? glyphFor(status)}${profile.family ? ` ${familyBadge(profile)}` : ""}`);
    const lines = [`${prefix} ${status}${summary ? ` · ${summary}` : ""}`];
    const forceExpanded = mode === "expanded" || mode === "debug" || mode === "audit";
    if (mode !== "compact" && !options.isPartial && (options.expanded || forceExpanded)) {
      const sections = sortSections([
        ...collectProviderSections(profile.sections, ctx),
        ...collectProviderSections(config.defaultSections, ctx)
      ]);
      lines.push(...renderSections(sections));
    }
    if (mode === "debug" && !options.isPartial) {
      lines.push(...renderSections([
        ...collectProviderSections([genericDebugProvider], ctx),
        ...collectProviderSections(profile.debugSections, ctx),
        ...collectProviderSections(config.defaultDebugSections, ctx)
      ]));
    }
    if (mode === "audit" && !options.isPartial) {
      lines.push(...renderSections([
        ...collectProviderSections(profile.auditSections, ctx),
        ...collectProviderSections(config.defaultAuditSections, ctx)
      ]));
    }
    return lineBlock(lines, profile, theme);
  }

  return { renderCall, renderResult };
}
