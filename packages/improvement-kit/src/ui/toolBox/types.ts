import type { Component } from "@earendil-works/pi-tui";

export type ToolBoxMode = string;

export interface ToolBoxModeStore<TMode extends string = string> {
  get(): TMode;
  set(mode: TMode): TMode;
  cycle(): TMode;
  list(): TMode[];
}

export interface ToolBoxResultOptions<TProfile extends ToolBoxProfile = ToolBoxProfile> {
  expanded?: boolean;
  isPartial?: boolean;
  profile?: TProfile;
}

export interface ToolBoxRendererContext {
  args?: unknown;
  state?: Record<string, unknown>;
  lastComponent?: Component;
  invalidate?: () => void;
  toolCallId?: string;
  cwd?: string;
  executionStarted?: boolean;
  argsComplete?: boolean;
  isPartial?: boolean;
  expanded?: boolean;
  showImages?: boolean;
  isError?: boolean;
  [key: string]: unknown;
}

export type ToolBoxTheme = unknown;

export interface ToolBoxStatusInfo {
  status: string;
  glyph?: string;
  themeToken?: string;
  summary?: string;
}

export interface ToolBoxSection {
  title: string;
  lines: string[];
  priority?: number;
}

export interface ToolBoxRenderContext<TProfile extends ToolBoxProfile = ToolBoxProfile> {
  result: unknown;
  details: Record<string, unknown>;
  profile: TProfile;
  mode: string;
  status: string;
  options: {
    expanded?: boolean;
    isPartial?: boolean;
  };
  theme?: ToolBoxTheme;
  context?: ToolBoxRendererContext;
  helpers: ToolBoxHelpers;
}

export interface ToolBoxCallRenderContext<TProfile extends ToolBoxProfile = ToolBoxProfile> {
  args: unknown;
  argRecord: Record<string, unknown>;
  profile: TProfile;
  mode: string;
  theme?: ToolBoxTheme;
  context?: ToolBoxRendererContext;
  helpers: ToolBoxHelpers;
}

export type ToolBoxSummaryProvider<TProfile extends ToolBoxProfile = ToolBoxProfile> =
  (ctx: ToolBoxRenderContext<TProfile>) => string | undefined;

export type ToolBoxStatusProvider<TProfile extends ToolBoxProfile = ToolBoxProfile> =
  (ctx: Omit<ToolBoxRenderContext<TProfile>, "status">) => string | ToolBoxStatusInfo | undefined;

export type ToolBoxSectionProvider<TProfile extends ToolBoxProfile = ToolBoxProfile> =
  (ctx: ToolBoxRenderContext<TProfile>) => ToolBoxSection[] | undefined;

export type ToolBoxLinesProvider<TProfile extends ToolBoxProfile = ToolBoxProfile> =
  (ctx: ToolBoxRenderContext<TProfile>) => string[] | undefined;

export type ToolBoxLineStyleProvider = (line: string, theme?: ToolBoxTheme) => string;

export type ToolBoxNarrowLineProvider = (line: string, width: number) => string[];

export type ToolBoxAppender<TProfile extends ToolBoxProfile = ToolBoxProfile> =
  (builder: ToolBoxSectionBuilder, ctx: ToolBoxRenderContext<TProfile>) => void;

export interface ToolBoxProfile {
  name?: string;
  label: string;
  family?: string;
  argPriority?: string[];
  answerOnly?: boolean;
  summarize?: ToolBoxSummaryProvider;
  status?: ToolBoxStatusProvider;
  sections?: ToolBoxSectionProvider[];
  debugSections?: ToolBoxSectionProvider[];
  auditSections?: ToolBoxSectionProvider[];
  copyLines?: ToolBoxLinesProvider;
  lineStyle?: ToolBoxLineStyleProvider;
  splitNarrowLine?: ToolBoxNarrowLineProvider;
}

export interface ToolBoxSectionBuilder {
  add(section: ToolBoxSection | undefined): void;
  append(title: string, lines: Array<string | undefined>, priority?: number): void;
  list(): ToolBoxSection[];
}

export interface ToolBoxHelpers {
  asRecord(value: unknown): Record<string, unknown>;
  firstContentText(result: unknown): string | undefined;
  findScalar(value: unknown, keys: readonly string[], depth?: number): string | undefined;
  findObject(value: unknown, keys: readonly string[], depth?: number): Record<string, unknown> | undefined;
  findArray(value: unknown, keys: readonly string[], depth?: number): unknown[] | undefined;
  collectFields(value: unknown, keys: readonly string[], options?: ToolBoxCollectFieldsOptions): Record<string, string>;
  safeJson(value: unknown, space?: number): string;
  oneLine(value: unknown): string;
  compactValue(value: unknown, max?: number): string;
  valueSize(value: unknown): string | undefined;
  previewLines(text: string, maxLines?: number, maxChars?: number): string[];
  compactArgValue(value: unknown, max?: number): string;
  expandedArgLines(key: string, value: unknown, maxLines?: number): string[];
  tableCell(value: unknown, max?: number): string;
  entriesByPriority(record: Record<string, unknown>, priority: readonly string[]): [string, unknown][];
  formatDuration(ms: number): string;
  style(theme: unknown, token: string, text: string): string;
  bold(theme: unknown, text: string): string;
}

export interface ToolBoxCollectFieldsOptions {
  maxDepth?: number;
  maxArrayItems?: number;
}

export interface ToolBoxRenderConfig<TProfile extends ToolBoxProfile = ToolBoxProfile> {
  modeStore: ToolBoxModeStore;
  profile: TProfile;
  defaultArgPriority?: string[];
  defaultSections?: ToolBoxSectionProvider<TProfile>[];
  defaultDebugSections?: ToolBoxSectionProvider<TProfile>[];
  defaultAuditSections?: ToolBoxSectionProvider<TProfile>[];
  statusGlyph?: (status: string) => string;
  statusThemeToken?: (status: string) => string;
  getDetails?: (result: unknown) => Record<string, unknown>;
  getText?: (result: unknown) => string | undefined;
  activityItems?: (details: Record<string, unknown>) => unknown[] | undefined;
  activityType?: (item: unknown) => string;
}

export interface ToolBoxRenderers {
  renderCall(args: unknown, theme?: ToolBoxTheme, context?: ToolBoxRendererContext): Component;
  renderResult(result: unknown, options?: ToolBoxResultOptions, theme?: ToolBoxTheme, context?: ToolBoxRendererContext): Component;
}

export interface ToolBoxLineBlockOptions {
  styleLine?: ToolBoxLineStyleProvider;
  splitNarrowLine?: ToolBoxNarrowLineProvider;
  theme?: ToolBoxTheme;
}
