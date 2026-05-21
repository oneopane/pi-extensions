import { Key, Markdown, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Component, MarkdownTheme, TUI } from "@earendil-works/pi-tui";
import type { ContextSource, ImproveOptions, PromptTemplate, WorkbenchState } from "../types";
import { describeContextSources, estimateContextChars } from "../context";
import { replaceCorrectionNotes, updateContextSources, updateOptions, updateRawCapture, updateTemplate } from "../state";
import { summarizeText } from "./common";
import { applyContextPreset, CONTEXT_PRESETS, contextPresetLabel, deriveContextPreset, type ContextPresetId } from "./context-presets";

export type PreviewOverlayAction = "accept" | "edit" | "regenerate" | "correction" | "template" | "options" | "copy" | "sections" | "cancel";
export type PreviewOverlayResult = PreviewOverlayAction | { action: "correction"; note: string };
export type WorkbenchOverlayAction = "generate" | "raw" | "template" | "options" | "context" | "corrections" | "cancel";
export type WorkbenchOverlayConfig = {
  title?: string;
  intro?: string;
  generateLabel?: string;
};

type ThemeLike = {
  fg?: (color: string, text: string) => string;
  bg?: (color: string, text: string) => string;
  bold?: (text: string) => string;
};

type TuiLike = TUI & { terminal?: { rows?: number }; requestRender?: () => void };

type CustomUiContext = { ui?: { custom?: Function } };

type InlineEditorTarget = "raw" | "corrections" | "preview-correction" | "context-number" | "manual-title" | "manual-text";

type InlineEditorState = {
  target: InlineEditorTarget;
  title: string;
  help: string;
  text: string;
};

function fg(theme: ThemeLike, color: string, text: string): string {
  try {
    return theme.fg ? theme.fg(color, text) : text;
  } catch {
    return text;
  }
}

function bold(theme: ThemeLike, text: string): string {
  try {
    return theme.bold ? theme.bold(text) : text;
  } catch {
    return text;
  }
}

function line(width: number, ch = "─"): string {
  return ch.repeat(Math.max(0, Math.floor(width)));
}

function safeVisibleWidth(text: string): number {
  try {
    return visibleWidth(text);
  } catch {
    return [...text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")].length;
  }
}

function fitToWidth(text: string, width: number): string {
  const safeWidth = Math.max(0, Math.floor(width));
  let clipped: string;
  try {
    clipped = truncateToWidth(String(text ?? ""), safeWidth);
  } catch {
    clipped = String(text ?? "").slice(0, safeWidth);
  }
  return `${clipped}${" ".repeat(Math.max(0, safeWidth - safeVisibleWidth(clipped)))}`;
}

function wrapPlain(text: string, width: number): string[] {
  const safeWidth = Math.max(1, Math.floor(width));
  try {
    return String(text ?? "")
      .split(/\r?\n/)
      .flatMap((raw) => wrapTextWithAnsi(raw || " ", safeWidth));
  } catch {
    const plain = String(text ?? "").replace(/\s+/g, " ").trim() || " ";
    const chunks: string[] = [];
    for (let index = 0; index < plain.length; index += safeWidth) chunks.push(plain.slice(index, index + safeWidth));
    return chunks.length ? chunks : [""];
  }
}

function constrainLines(lines: string[], width: number): string[] {
  const safeWidth = Math.max(1, Math.floor(width));
  const wrapped = lines.flatMap((raw) => wrapPlain(raw, safeWidth));
  return wrapped.length ? wrapped : [""];
}

function renderInlineEditorLines(theme: ThemeLike, editor: InlineEditorState, width: number): string[] {
  const bodyWidth = Math.max(1, width - 4);
  const logicalLines = (editor.text || "").split(/\r?\n/);
  if (logicalLines.length === 0) logicalLines.push("");
  logicalLines[logicalLines.length - 1] = `${logicalLines[logicalLines.length - 1]}${fg(theme, "accent", "▌")}`;
  const renderedText = logicalLines
    .flatMap((item) => wrapPlain(item || " ", bodyWidth))
    .map((item) => `  ${item}`);
  return [
    fg(theme, "accent", bold(theme, editor.title)),
    fg(theme, "dim", editor.help),
    fg(theme, "dim", "Enter inserts a newline. Ctrl+G saves. Esc discards and returns to the overlay."),
    "",
    ...renderedText,
    "",
    fg(theme, "dim", `${editor.text.length} chars`),
  ];
}

function handleInlineEditorInput(editor: InlineEditorState, data: string, save: () => void, discard: () => void, rerender: () => void): boolean {
  if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c")) || data === Key.ctrl("c")) {
    discard();
    return true;
  }
  if (matchesKey(data, Key.ctrl("g")) || data === Key.ctrl("g")) {
    save();
    return true;
  }
  if (matchesKey(data, Key.enter)) editor.text += "\n";
  else if (matchesKey(data, Key.tab)) editor.text += "  ";
  else if (matchesKey(data, Key.backspace) || matchesKey(data, Key.delete)) editor.text = editor.text.slice(0, -1);
  else if (!data.startsWith("\x1b") && /[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data)) editor.text += data.replace(/\r\n?/g, "\n");
  else return true;
  rerender();
  return true;
}

function markdownTheme(theme: ThemeLike): MarkdownTheme {
  return {
    heading: (s) => fg(theme, "mdHeading", bold(theme, s)),
    link: (s) => fg(theme, "mdLink", s),
    linkUrl: (s) => fg(theme, "mdLinkUrl", s),
    code: (s) => fg(theme, "mdCode", s),
    codeBlock: (s) => fg(theme, "mdCodeBlock", s),
    codeBlockBorder: (s) => fg(theme, "mdCodeBlockBorder", s),
    quote: (s) => fg(theme, "mdQuote", s),
    quoteBorder: (s) => fg(theme, "mdQuoteBorder", s),
    hr: (s) => fg(theme, "mdHr", s),
    listBullet: (s) => fg(theme, "mdListBullet", s),
    bold: (s) => bold(theme, s),
    italic: (s) => s,
    strikethrough: (s) => s,
    underline: (s) => s,
  };
}

function isMouseWheel(data: string): "up" | "down" | undefined {
  const match = data.match(/^\x1b\[<(\d+);\d+;\d+[mM]$/);
  if (!match) return undefined;
  const button = Number(match[1]);
  if (!Number.isFinite(button) || (button & 64) !== 64) return undefined;
  const baseButton = button & ~(4 | 8 | 16); // strip Shift/Alt/Ctrl modifiers, keep wheel direction.
  if (baseButton === 64) return "up";
  if (baseButton === 65) return "down";
  return undefined;
}

abstract class OverlayBase<Result> implements Component {
  protected scroll = 0;
  private cachedBodyLength = 0;
  private lastBodyHeight = 8;

  constructor(
    protected readonly tui: TuiLike,
    protected readonly theme: ThemeLike,
    protected readonly done: (result: Result) => void,
  ) {}

  abstract bodyLines(width: number): string[];
  abstract title(): string;
  abstract footerLines(width: number): string[];
  abstract handleActionInput(data: string): boolean;

  protected key(text: string): string {
    return fg(this.theme, "accent", bold(this.theme, `[${text}]`));
  }

  protected viewportHeight(): number {
    const rows = this.tui.terminal?.rows ?? 32;
    return Math.max(12, Math.min(rows - 4, 36));
  }

  private bodyHeightFor(footerLineCount: number): number {
    // top/title/separator/body/separator/footer/bottom = body + 5 + footerLineCount
    return Math.max(4, this.viewportHeight() - 5 - footerLineCount);
  }

  protected setScroll(next: number): void {
    const max = Math.max(0, this.cachedBodyLength - this.lastBodyHeight);
    this.scroll = Math.max(0, Math.min(max, next));
    this.tui.requestRender?.();
  }

  handleInput(data: string): void {
    const wheel = isMouseWheel(data);
    if (wheel === "up") return this.setScroll(this.scroll - 3);
    if (wheel === "down") return this.setScroll(this.scroll + 3);
    if (matchesKey(data, Key.up)) return this.setScroll(this.scroll - 1);
    if (matchesKey(data, Key.down)) return this.setScroll(this.scroll + 1);
    if (matchesKey(data, Key.pageUp)) return this.setScroll(this.scroll - this.lastBodyHeight);
    if (matchesKey(data, Key.pageDown)) return this.setScroll(this.scroll + this.lastBodyHeight);
    if (matchesKey(data, Key.home)) return this.setScroll(0);
    if (matchesKey(data, Key.end)) return this.setScroll(Number.MAX_SAFE_INTEGER);
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) return this.done("cancel" as Result);
    if (this.handleActionInput(data)) return;
  }

  render(width: number): string[] {
    try {
      return this.renderFrame(width);
    } catch (err) {
      return this.renderFallback(width, err);
    }
  }

  private renderFrame(width: number): string[] {
    const frameWidth = Math.max(4, Math.floor(width));
    const innerWidth = Math.max(2, frameWidth - 2);
    const footer = constrainLines(this.footerLines(innerWidth), innerWidth).slice(0, 4);
    const bodyHeight = this.bodyHeightFor(footer.length);
    this.lastBodyHeight = bodyHeight;

    let rawBody: string[];
    try {
      rawBody = this.bodyLines(innerWidth);
    } catch (err) {
      rawBody = [fg(this.theme, "error", "Could not render overlay body."), fg(this.theme, "dim", err instanceof Error ? err.message : String(err))];
    }
    rawBody = constrainLines(rawBody, innerWidth);
    this.cachedBodyLength = rawBody.length;

    const maxScroll = Math.max(0, rawBody.length - bodyHeight);
    this.scroll = Math.max(0, Math.min(maxScroll, this.scroll));
    const visible = rawBody.slice(this.scroll, this.scroll + bodyHeight);
    while (visible.length < bodyHeight) visible.push("");

    const scrollInfo = maxScroll > 0
      ? fg(this.theme, "dim", `  ${this.scroll > 0 ? "↑" : "·"}${this.scroll < maxScroll ? "↓" : "·"} ${this.scroll + 1}-${Math.min(rawBody.length, this.scroll + bodyHeight)}/${rawBody.length}`)
      : fg(this.theme, "dim", "  all");
    const title = `${this.title()}${scrollInfo}`;

    return [
      fg(this.theme, "borderAccent", `┌${line(frameWidth - 2)}┐`),
      `│${fitToWidth(` ${fg(this.theme, "accent", bold(this.theme, title))}`, innerWidth)}│`,
      fg(this.theme, "borderMuted", `├${line(frameWidth - 2)}┤`),
      ...visible.map((bodyLine) => `│${fitToWidth(bodyLine, innerWidth)}│`),
      fg(this.theme, "borderMuted", `├${line(frameWidth - 2)}┤`),
      ...footer.map((footerLine) => `│${fitToWidth(footerLine, innerWidth)}│`),
      fg(this.theme, "borderAccent", `└${line(frameWidth - 2)}┘`),
    ];
  }

  private renderFallback(width: number, err: unknown): string[] {
    const frameWidth = Math.max(4, Math.floor(width));
    const innerWidth = Math.max(2, frameWidth - 2);
    const message = `Overlay render failed: ${err instanceof Error ? err.message : String(err)}`;
    return [
      `┌${line(frameWidth - 2)}┐`,
      `│${fitToWidth(" Prompt Workbench", innerWidth)}│`,
      `├${line(frameWidth - 2)}┤`,
      ...wrapPlain(message, innerWidth).slice(0, Math.max(1, this.viewportHeight() - 5)).map((bodyLine) => `│${fitToWidth(bodyLine, innerWidth)}│`),
      `├${line(frameWidth - 2)}┤`,
      `│${fitToWidth(" Esc cancel", innerWidth)}│`,
      `└${line(frameWidth - 2)}┘`,
    ];
  }

  invalidate(): void {
    // Rendering is recomputed each frame so scroll, terminal width, and theme changes
    // cannot leave stale colored/padded lines in the overlay.
  }
}

type Resolvable<T> = T | (() => T);

export type PreviewOverlayInspector = {
  artifactPresent?: boolean;
  artifactId?: string;
  finalPromptChars?: number;
  lintStatus?: string;
  lintDiagnosticCount?: number;
  targetStatus?: string;
  targetProfileId?: string;
  targetDiagnosticCount?: number;
  objective?: string;
  hasObjective?: boolean;
  assumptionCount?: number;
  ambiguityCount?: number;
  blockingAmbiguityCount?: number;
  openQuestionCount?: number;
  blockingOpenQuestionCount?: number;
  acceptanceCriteriaCount?: number;
  verificationCount?: number;
  contextUsedCount?: number;
  contextOmittedCount?: number;
  contextClaimCount?: number;
  complianceWarningCount?: number;
  complianceErrorCount?: number;
  generationStopReason?: string;
};

export type PreviewOverlayConfig = {
  promptText: Resolvable<string>;
  detailsText?: Resolvable<string>;
  inspector?: Resolvable<PreviewOverlayInspector>;
  templateLabel: Resolvable<string>;
  finalActionLabel?: Resolvable<string>;
};

function resolveConfigValue<T>(value: Resolvable<T> | undefined, fallback: T): T {
  if (typeof value === "function") return (value as () => T)();
  return value ?? fallback;
}

class PreviewOverlay extends OverlayBase<PreviewOverlayResult> {
  private editor?: InlineEditorState;
  private detailsMode = false;

  constructor(
    tui: TuiLike,
    theme: ThemeLike,
    done: (result: PreviewOverlayResult) => void,
    protected readonly config: PreviewOverlayConfig,
  ) {
    super(tui, theme, done);
  }

  protected draftText(): string {
    return resolveConfigValue(this.config.promptText, "");
  }

  protected detailsText(): string {
    return resolveConfigValue(this.config.detailsText, "");
  }

  protected templateLabelText(): string {
    return resolveConfigValue(this.config.templateLabel, "Prompt Workbench");
  }

  protected finalActionLabelText(): string {
    return resolveConfigValue(this.config.finalActionLabel, "Insert");
  }

  private inspectorSummary(): PreviewOverlayInspector {
    return resolveConfigValue(this.config.inspector, {});
  }

  title(): string {
    const mode = this.detailsMode ? "Artifact details" : "Review final prompt";
    return `${mode} · ${this.templateLabelText()}`;
  }

  footerLines(width: number): string[] {
    if (this.editor) return wrapPlain(`${this.key("Ctrl+G")} save note • ${this.key("Enter")} newline • ${this.key("Backspace")} delete • ${this.key("Esc")} discard`, width);
    const detailsToggle = this.detailsMode ? "prompt" : "details";
    return wrapPlain([
      `${this.key("Enter")} ${this.finalActionLabelText()} • ${this.key("e")} edit • ${this.key("r")} regenerate • ${this.key("a")} revision note • ${this.key("p")} template`,
      `${this.key("o")} options • ${this.key("c")} copy • ${this.key("s")} sections • ${this.key("d")} ${detailsToggle} • ${this.key("↑↓ Pg Home End")} scroll • ${this.key("Esc")} ${this.detailsMode ? "back" : "cancel"}`,
    ].join("  "), width);
  }

  private renderMarkdownText(text: string, width: number): string[] {
    const contentWidth = Math.max(1, Math.floor(width));
    const md = new Markdown(text || "_No generated prompt yet._", 1, 0, markdownTheme(this.theme), { color: (s) => fg(this.theme, "text", s) });
    return constrainLines(md.render(contentWidth), contentWidth);
  }

  private statusLine(label: string, status: string | undefined, diagnosticCount = 0): string {
    const value = status ?? "none";
    const color = /fail|error/i.test(value) ? "error" : /warn|blocking/i.test(value) ? "warning" : value === "pass" ? "success" : "dim";
    return `${label}: ${fg(this.theme, color, value)}${diagnosticCount ? fg(this.theme, "dim", ` (${diagnosticCount} diagnostics)`) : ""}`;
  }

  private renderInspectorLines(width: number): string[] {
    const inspector = this.inspectorSummary();
    const objective = inspector.hasObjective ? summarizeText(inspector.objective ?? "present", Math.max(20, width - 12)) : "missing";
    const artifact = inspector.artifactPresent ? summarizeText(inspector.artifactId ?? "present", Math.max(12, width - 10)) : "none yet";
    const target = [inspector.targetStatus ?? "none", inspector.targetProfileId].filter(Boolean).join(" · ");
    const compliance = `${inspector.complianceErrorCount ?? 0} errors / ${inspector.complianceWarningCount ?? 0} warnings`;
    const rows = [
      fg(this.theme, "accent", bold(this.theme, "INSPECTOR")),
      `Final: ${this.finalActionLabelText()} · ${inspector.finalPromptChars ?? this.draftText().length} chars`,
      this.statusLine("Lint", inspector.lintStatus, inspector.lintDiagnosticCount),
      this.statusLine("Target", target, inspector.targetDiagnosticCount),
      `Objective: ${objective}`,
      `Ambiguities: ${inspector.ambiguityCount ?? 0} (${inspector.blockingAmbiguityCount ?? 0} blocking)`,
      `Questions: ${inspector.openQuestionCount ?? 0} (${inspector.blockingOpenQuestionCount ?? 0} blocking)`,
      `Acceptance criteria: ${inspector.acceptanceCriteriaCount ?? 0}`,
      `Verification: ${inspector.verificationCount ?? 0}`,
      `Context: ${inspector.contextUsedCount ?? 0} used / ${inspector.contextOmittedCount ?? 0} omitted`,
      `Context claims: ${inspector.contextClaimCount ?? 0}`,
      `Compliance: ${compliance}`,
      `Artifact: ${artifact}`,
      ...(inspector.generationStopReason ? [`Stop reason: ${inspector.generationStopReason}`] : []),
      "",
      `${this.key("d")} Details`,
    ];
    return rows.flatMap((row) => wrapPlain(row, width));
  }

  private renderTwoPanelReview(width: number): string[] {
    const inspectorWidth = Math.max(28, Math.min(42, Math.floor(width * 0.34)));
    const promptWidth = Math.max(24, width - inspectorWidth - 3);
    const promptLines = [
      fg(this.theme, "accent", bold(this.theme, "FINAL PROMPT")),
      "",
      ...this.renderMarkdownText(this.draftText() || "_No generated prompt yet._", promptWidth),
    ];
    const inspectorLines = this.renderInspectorLines(inspectorWidth);
    const rows = Math.max(promptLines.length, inspectorLines.length);
    const separator = fg(this.theme, "borderMuted", " │ ");
    return Array.from({ length: rows }, (_value, index) => `${fitToWidth(promptLines[index] ?? "", promptWidth)}${separator}${fitToWidth(inspectorLines[index] ?? "", inspectorWidth)}`);
  }

  bodyLines(width: number): string[] {
    if (this.editor) return renderInlineEditorLines(this.theme, this.editor, width);
    if (this.detailsMode) {
      const details = this.detailsText().trim() || "_No artifact details available yet._";
      const contentWidth = Math.max(1, Math.min(width, 110));
      const leftPad = width > contentWidth + 8 ? Math.floor((width - contentWidth) / 2) : 0;
      const prefix = " ".repeat(leftPad);
      return [fg(this.theme, "accent", bold(this.theme, "ARTIFACT DETAILS")), "", ...this.renderMarkdownText(details, contentWidth)].map((item) => `${prefix}${item}`);
    }
    if (width >= 96) return this.renderTwoPanelReview(width);
    return [
      fg(this.theme, "accent", bold(this.theme, "FINAL PROMPT")),
      "",
      ...this.renderMarkdownText(this.draftText() || "_No generated prompt yet._", width),
      "",
      ...this.renderInspectorLines(width),
    ];
  }

  override handleInput(data: string): void {
    if (this.editor) {
      handleInlineEditorInput(
        this.editor,
        data,
        () => {
          const note = this.editor?.text.trim() ?? "";
          this.editor = undefined;
          if (note) this.done({ action: "correction", note });
          else this.tui.requestRender?.();
        },
        () => {
          this.editor = undefined;
          this.tui.requestRender?.();
        },
        () => {
          this.scroll = Number.MAX_SAFE_INTEGER;
          this.tui.requestRender?.();
        },
      );
      return;
    }
    if (this.detailsMode && matchesKey(data, Key.escape)) {
      this.detailsMode = false;
      this.scroll = 0;
      this.tui.requestRender?.();
      return;
    }
    super.handleInput(data);
  }

  handleActionInput(data: string): boolean {
    if (matchesKey(data, Key.enter)) return this.done("accept"), true;
    const key = data.toLowerCase();
    if (key === "d") {
      this.detailsMode = !this.detailsMode;
      this.scroll = 0;
      this.tui.requestRender?.();
      return true;
    }
    if (key === "e") return this.done("edit"), true;
    if (key === "r") return this.done("regenerate"), true;
    if (key === "a") {
      this.editor = {
        target: "preview-correction",
        title: "Add revision note",
        help: "Describe what should change. Saving will close this screen and regenerate with the note.",
        text: "",
      };
      this.scroll = 0;
      this.tui.requestRender?.();
      return true;
    }
    if (key === "p") return this.done("template"), true;
    if (key === "o") return this.done("options"), true;
    if (key === "c") return this.done("copy"), true;
    if (key === "s") return this.done("sections"), true;
    return false;
  }
}

type WorkbenchMode = "main" | "templates" | "options" | "context";
type WorkbenchPanelId = "source" | "settings" | "context" | "notes";

const WORKBENCH_PANEL_ORDER: readonly WorkbenchPanelId[] = ["source", "settings", "context", "notes"];

type PanelRow = {
  label: string;
  value?: string;
  detail?: string;
  shortcut?: string;
  action?: () => void;
  muted?: boolean;
};

type SelectableRow = {
  label: string;
  detail?: string;
  action: () => void;
};

type OptionRow =
  | { label: string; key: keyof ImproveOptions; kind: "boolean" }
  | { label: string; key: keyof ImproveOptions; kind: "enum"; values: readonly string[] };

type EnumOptionRow = Extract<OptionRow, { kind: "enum" }>;

type OptionPickerState = {
  row: EnumOptionRow;
  selected: number;
};

const OPTION_ROWS: readonly OptionRow[] = [
  { label: "Output structure", key: "outputStructure", kind: "enum", values: ["structured-sections", "concise-paragraph", "checklist", "questions-only"] },
  { label: "Verbosity", key: "verbosity", kind: "enum", values: ["concise", "balanced", "detailed"] },
  { label: "Tone", key: "tone", kind: "enum", values: ["direct", "collaborative", "strict", "neutral"] },
  { label: "Assumptions", key: "assumptionsPolicy", kind: "enum", values: ["include", "omit", "only-if-needed"] },
  { label: "Questions", key: "questionsPolicy", kind: "enum", values: ["include-in-output", "omit", "max-3", "max-5"] },
  { label: "Acceptance criteria", key: "acceptanceCriteria", kind: "enum", values: ["none", "add-if-useful", "required"] },
  { label: "Context policy", key: "contextPolicy", kind: "enum", values: ["raw-only", "raw-plus-session-tail", "custom"] },
  { label: "Final behavior", key: "finalPromptBehavior", kind: "enum", values: ["replace-editor", "copy-only"] },
  { label: "Preserve user voice", key: "preserveUserVoice", kind: "boolean" },
  { label: "Resolve contradictions", key: "resolveContradictions", kind: "boolean" },
  { label: "Latest note wins", key: "latestNoteWins", kind: "boolean" },
];

type StreamingGenerate = (onStreamUpdate?: () => void) => Promise<void>;

class GeneratingPreviewOverlay extends PreviewOverlay {
  private status: "generating" | "ready" | "error" = "generating";
  private errorMessage = "";

  constructor(
    tui: TuiLike,
    theme: ThemeLike,
    done: (result: PreviewOverlayResult) => void,
    config: PreviewOverlayConfig,
    private readonly generate: StreamingGenerate,
  ) {
    super(tui, theme, done, config);
    void this.runGenerate();
  }

  private async runGenerate(): Promise<void> {
    this.status = "generating";
    this.errorMessage = "";
    this.scroll = 0;
    this.tui.requestRender?.();
    try {
      await this.generate(() => this.tui.requestRender?.());
      this.status = "ready";
    } catch (err) {
      this.status = "error";
      this.errorMessage = err instanceof Error ? err.message : String(err);
    }
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  override title(): string {
    if (this.status === "generating") return `Generating improved prompt · ${this.templateLabelText()}`;
    if (this.status === "error") return `Generation failed · ${this.templateLabelText()}`;
    return super.title();
  }

  override footerLines(width: number): string[] {
    if (this.status === "generating") return wrapPlain(`${this.key("Esc")} close • generating in progress…`, width);
    if (this.status === "error") return wrapPlain(`${this.key("r")} retry • ${this.key("Esc")} cancel`, width);
    return super.footerLines(width);
  }

  override bodyLines(width: number): string[] {
    if (this.status === "generating") {
      const draft = this.draftText().trim();
      if (draft) {
        return [
          fg(this.theme, "accent", bold(this.theme, "Generating your improved prompt…")),
          fg(this.theme, "dim", `Streaming model output. You can ${this.finalActionLabelText().toLowerCase()}, edit, or regenerate when generation finishes.`),
          "",
          ...super.bodyLines(width),
        ];
      }
      return [
        fg(this.theme, "accent", bold(this.theme, "Generating your improved prompt…")),
        "",
        fg(this.theme, "dim", "The workbench stays open while the model runs. The streamed result will appear here automatically."),
        "",
        `Template: ${this.templateLabelText()}`,
      ];
    }
    if (this.status === "error") {
      return [
        fg(this.theme, "error", "Generation failed."),
        "",
        ...wrapPlain(this.errorMessage || "Unknown error", width),
        "",
        fg(this.theme, "dim", "Press r to retry, or Esc to cancel."),
      ];
    }
    return super.bodyLines(width);
  }

  override handleActionInput(data: string): boolean {
    if (this.status === "generating") return true;
    if (this.status === "error") {
      if (data.toLowerCase() === "r") {
        void this.runGenerate();
        return true;
      }
      return false;
    }
    return super.handleActionInput(data);
  }
}

class WorkbenchOverlay extends OverlayBase<WorkbenchOverlayAction> {
  private editor?: InlineEditorState;
  private mode: WorkbenchMode = "main";
  private selected = 0;
  private activePanel: WorkbenchPanelId = "source";
  private selectedRows: Record<WorkbenchPanelId, number> = { source: 0, settings: 0, context: 0, notes: 0 };
  private picker?: OptionPickerState;
  private numberCommit?: (text: string) => void;
  private pendingManualTitle = "";

  constructor(
    tui: TuiLike,
    theme: ThemeLike,
    done: (result: WorkbenchOverlayAction) => void,
    private readonly state: WorkbenchState,
    private readonly templates: Map<string, PromptTemplate> | undefined,
    private readonly config: WorkbenchOverlayConfig = {},
  ) {
    super(tui, theme, done);
  }

  title(): string {
    if (this.editor) return this.editor.title;
    if (this.picker) return `Choose ${this.picker.row.label}`;
    if (this.mode === "templates") return "Choose prompt shape";
    if (this.mode === "options") return "Output settings";
    if (this.mode === "context") return "Context sources";
    return this.config.title ?? "Prompt workbench";
  }

  footerLines(width: number): string[] {
    if (this.editor) return wrapPlain(`${this.key("Ctrl+G")} save • ${this.key("Enter")} newline • ${this.key("Backspace")} delete • ${this.key("Esc")} discard`, width);
    if (this.picker) return wrapPlain(`${this.key("↑↓ Home End")} choose • ${this.key("Enter")} select • ${this.key("Esc")} cancel`, width);
    if (this.mode !== "main") return wrapPlain(`${this.key("↑↓")} choose • ${this.key("Enter")} select/toggle • ${this.key("Esc")} back • ${this.key("g")} generate`, width);
    return wrapPlain(
      `${this.key("g")} ${this.config.generateLabel ?? "generate"} • ${this.key("Tab/Shift+Tab")} panel • ${this.key("↑↓ Home End")} row • ${this.key("Enter")} edit/select • ${this.key("r")} raw${this.templates?.size ? ` • ${this.key("p/t")} prompt shape` : ""} • ${this.key("o")} options • ${this.key("c/x")} context • ${this.key("a/n")} notes • ${this.key("PgUp/PgDn")} scroll • ${this.key("Esc")} cancel`,
      width,
    );
  }

  private compactOptionsSummary(): string {
    const options = this.state.options;
    const toggles = [
      options.preserveUserVoice ? "preserve voice" : undefined,
      options.resolveContradictions ? "resolve contradictions" : undefined,
      options.latestNoteWins ? "latest note wins" : undefined,
    ].filter(Boolean).join("; ");
    return [
      `structure ${options.outputStructure}`,
      `verbosity ${options.verbosity}`,
      `tone ${options.tone}`,
      `questions ${options.questionsPolicy}`,
      `assumptions ${options.assumptionsPolicy}`,
      `context ${options.contextPolicy}`,
      `final ${options.finalPromptBehavior}`,
      toggles,
    ].filter(Boolean).join(" • ");
  }

  private panelLabel(panel: WorkbenchPanelId): string {
    if (panel === "source") return "Source";
    if (panel === "settings") return "Output settings";
    if (panel === "context") return "Context";
    return "Revision notes";
  }

  private panelRows(panel: WorkbenchPanelId): PanelRow[] {
    if (panel === "source") return this.sourcePanelRows();
    if (panel === "settings") return this.settingsPanelRows();
    if (panel === "context") return this.contextPanelRows();
    return this.notesPanelRows();
  }

  private selectedRow(panel: WorkbenchPanelId): number {
    const rows = this.panelRows(panel);
    const max = Math.max(0, rows.length - 1);
    const next = Math.max(0, Math.min(max, this.selectedRows[panel] ?? 0));
    this.selectedRows[panel] = next;
    return next;
  }

  private cycleActivePanel(direction: 1 | -1): void {
    const index = WORKBENCH_PANEL_ORDER.indexOf(this.activePanel);
    this.activePanel = WORKBENCH_PANEL_ORDER[(index + direction + WORKBENCH_PANEL_ORDER.length) % WORKBENCH_PANEL_ORDER.length]!;
    this.selectedRow(this.activePanel);
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  private moveActiveRow(direction: 1 | -1): void {
    const rows = this.panelRows(this.activePanel);
    const max = Math.max(0, rows.length - 1);
    this.selectedRows[this.activePanel] = Math.max(0, Math.min(max, this.selectedRows[this.activePanel] + direction));
    this.tui.requestRender?.();
  }

  private setActiveRow(index: number): void {
    const rows = this.panelRows(this.activePanel);
    this.selectedRows[this.activePanel] = Math.max(0, Math.min(Math.max(0, rows.length - 1), index));
    this.tui.requestRender?.();
  }

  private activateActiveRow(): void {
    const rows = this.panelRows(this.activePanel);
    rows[this.selectedRow(this.activePanel)]?.action?.();
    this.tui.requestRender?.();
  }

  private applyOptionRow(row: OptionRow): void {
    const value = this.state.options[row.key];
    if (row.kind === "boolean") updateOptions(this.state, { [row.key]: !value } as Partial<ImproveOptions>);
    else this.openOptionPicker(row);
    this.tui.requestRender?.();
  }

  private openOptionPicker(row: EnumOptionRow): void {
    const currentIndex = row.values.indexOf(String(this.state.options[row.key]));
    this.picker = { row, selected: Math.max(0, currentIndex) };
    this.scroll = 0;
  }

  private applyOptionPicker(): void {
    if (!this.picker) return;
    updateOptions(this.state, { [this.picker.row.key]: this.picker.row.values[this.picker.selected] } as Partial<ImproveOptions>);
    this.picker = undefined;
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  private sourcePanelRows(): PanelRow[] {
    return [
      {
        label: "Edit source",
        value: `${this.state.rawCapture.length} chars`,
        detail: summarizeText(this.state.rawCapture, 220) || "Empty source capture.",
        shortcut: "r",
        action: () => this.beginInlineEdit("raw"),
      },
      {
        label: "Capture source",
        value: this.state.captureSource,
        detail: "Read-only metadata describing where the rough prompt came from.",
        muted: true,
      },
      {
        label: "Recipe/template",
        value: `${this.state.template.label} (${this.state.template.id})`,
        detail: this.templates?.size ? "Press Enter to choose a different prompt shape." : this.state.template.description,
        shortcut: this.templates?.size ? "p/t" : undefined,
        action: this.templates?.size ? () => this.enterMode("templates") : undefined,
      },
    ];
  }

  private settingsPanelRows(): PanelRow[] {
    return OPTION_ROWS.map((row) => {
      const value = this.state.options[row.key];
      return {
        label: row.label,
        value: row.kind === "boolean" ? (value ? "yes" : "no") : String(value),
        detail: row.kind === "boolean" ? "Enter toggles this setting." : `Enter opens picker: ${row.values.join(" / ")}`,
        shortcut: row.key === "finalPromptBehavior" ? "final" : undefined,
        action: () => this.applyOptionRow(row),
      };
    });
  }

  private applyContextPresetChoice(preset: ContextPresetId): void {
    const result = applyContextPreset(this.state.options, this.state.contextSources, preset);
    updateOptions(this.state, result.options);
    updateContextSources(this.state, result.contextSources);
    this.tui.requestRender?.();
  }

  private contextPanelRows(): PanelRow[] {
    const activePreset = deriveContextPreset(this.state.options, this.state.contextSources);
    return [
      {
        label: "Context mode",
        value: contextPresetLabel(activePreset),
        detail: "Choose intent first; advanced source controls remain below.",
        muted: true,
      },
      ...CONTEXT_PRESETS.map((preset): PanelRow => ({
        label: `${preset.id === activePreset ? "✓" : " "} ${preset.label}`,
        detail: preset.detail,
        action: () => this.applyContextPresetChoice(preset.id),
      })),
      {
        label: "Advanced summary",
        value: `${estimateContextChars(this.state.contextSources)} chars max`,
        detail: describeContextSources(this.state.contextSources),
        muted: true,
      },
      ...this.contextRows().map((row): PanelRow => ({ label: row.label, detail: row.detail, action: row.action })),
    ];
  }

  private notesPanelRows(): PanelRow[] {
    const notes = this.state.correctionNotes;
    return [
      {
        label: notes.length ? "Edit revision notes" : "Add revision notes",
        value: `${notes.length} note${notes.length === 1 ? "" : "s"}`,
        detail: "Latest notes steer regeneration; separate multiple notes with a line containing only ---.",
        shortcut: "a/n",
        action: () => this.beginInlineEdit("corrections"),
      },
      ...notes.map((note, index): PanelRow => ({
        label: `Note ${index + 1}`,
        value: new Date(note.createdAt).toLocaleTimeString(),
        detail: summarizeText(note.text, 220),
        action: () => this.beginInlineEdit("corrections"),
      })),
    ];
  }

  private prepareLayoutMode(width: number): "wide" | "medium" | "single" {
    if (width >= 112) return "wide";
    if (width >= 84) return "medium";
    return "single";
  }

  private splitColumnWidths(width: number, count: number, gutter = 2): number[] {
    const available = Math.max(count * 8, Math.floor(width) - gutter * (count - 1));
    const base = Math.floor(available / count);
    let remainder = available - base * count;
    return Array.from({ length: count }, () => base + (remainder-- > 0 ? 1 : 0));
  }

  private combineColumns(columns: string[][], widths: number[], gutterText = "  "): string[] {
    const rowCount = Math.max(0, ...columns.map((column) => column.length));
    return Array.from({ length: rowCount }, (_unused, index) => columns
      .map((column, columnIndex) => fitToWidth(column[index] ?? "", widths[columnIndex] ?? 1))
      .join(gutterText));
  }

  private renderPanelTabs(width: number): string[] {
    const labels = WORKBENCH_PANEL_ORDER.map((panel) => {
      const label = this.panelLabel(panel);
      return panel === this.activePanel ? fg(this.theme, "accent", bold(this.theme, `[${label}]`)) : label;
    });
    return wrapPlain(`Panels: ${labels.join("  ")}`, width);
  }

  private renderPanelBox(panel: WorkbenchPanelId, width: number, maxBodyLines?: number): string[] {
    const frameWidth = Math.max(16, Math.floor(width));
    const innerWidth = Math.max(4, frameWidth - 2);
    const rows = this.panelRows(panel);
    const selected = this.selectedRow(panel);
    const isActive = panel === this.activePanel;
    const title = `${isActive ? "▶ " : ""}${this.panelLabel(panel)}${isActive ? "  active" : ""}`;
    const titleColor = isActive ? "accent" : "dim";
    let body = rows.flatMap((row, index) => {
      const marker = isActive && index === selected ? fg(this.theme, "accent", "›") : " ";
      const shortcut = row.shortcut ? fg(this.theme, "dim", ` [${row.shortcut}]`) : "";
      const value = row.value ? fg(this.theme, row.muted ? "dim" : "text", ` ${row.value}`) : "";
      const label = row.action ? row.label : fg(this.theme, "dim", row.label);
      const firstLine = `${marker} ${label}${value}${shortcut}`;
      const detail = row.detail ? wrapPlain(fg(this.theme, "dim", `    ${row.detail}`), Math.max(1, innerWidth - 2)) : [];
      return [firstLine, ...detail];
    });
    if (maxBodyLines && body.length > maxBodyLines) {
      const remaining = body.length - maxBodyLines + 1;
      body = [...body.slice(0, Math.max(0, maxBodyLines - 1)), fg(this.theme, "dim", `… ${remaining} more rows` )];
    }
    if (body.length === 0) body = [fg(this.theme, "dim", "No rows")];
    return [
      fg(this.theme, isActive ? "borderAccent" : "borderMuted", `┌${line(frameWidth - 2)}┐`),
      `│${fitToWidth(` ${fg(this.theme, titleColor, bold(this.theme, title))}`, innerWidth)}│`,
      fg(this.theme, "borderMuted", `├${line(frameWidth - 2)}┤`),
      ...body.map((item) => `│${fitToWidth(item, innerWidth)}│`),
      fg(this.theme, isActive ? "borderAccent" : "borderMuted", `└${line(frameWidth - 2)}┘`),
    ];
  }

  private renderPrepareHeader(width: number): string[] {
    return [
      fg(this.theme, "dim", this.config.intro ?? "Review the capture and settings, then generate. Use Tab to move between panels, arrows to choose rows, and Enter to edit/select."),
      fg(this.theme, "dim", `Recipe: ${this.state.template.label} • ${this.compactOptionsSummary()}`),
      ...this.renderPanelTabs(width),
      "",
    ];
  }

  private renderPrepareBody(width: number): string[] {
    const mode = this.prepareLayoutMode(width);
    if (mode === "wide") {
      const widths = this.splitColumnWidths(width, 3);
      return [
        ...this.renderPrepareHeader(width),
        ...this.combineColumns([
          this.renderPanelBox("source", widths[0]!, this.activePanel === "source" ? 24 : 16),
          this.renderPanelBox("settings", widths[1]!, this.activePanel === "settings" ? 24 : 16),
          this.renderPanelBox("context", widths[2]!, this.activePanel === "context" ? 24 : 16),
        ], widths),
        "",
        ...this.renderPanelBox("notes", width, 8),
      ];
    }
    if (mode === "medium") {
      const widths = this.splitColumnWidths(width, 2);
      return [
        ...this.renderPrepareHeader(width),
        ...this.combineColumns([
          this.renderPanelBox("source", widths[0]!, this.activePanel === "source" ? 22 : 14),
          this.renderPanelBox("settings", widths[1]!, this.activePanel === "settings" ? 22 : 14),
        ], widths),
        "",
        ...this.combineColumns([
          this.renderPanelBox("context", widths[0]!, this.activePanel === "context" ? 22 : 14),
          this.renderPanelBox("notes", widths[1]!, this.activePanel === "notes" ? 22 : 14),
        ], widths),
      ];
    }
    return [
      ...this.renderPrepareHeader(width),
      fg(this.theme, "dim", "Single-column focus: use Tab/Shift+Tab to switch the visible panel."),
      "",
      ...this.renderPanelBox(this.activePanel, width),
    ];
  }

  private renderOptionPickerLines(width: number): string[] {
    const picker = this.picker;
    if (!picker) return [];
    const currentValue = String(this.state.options[picker.row.key]);
    return [
      fg(this.theme, "accent", bold(this.theme, picker.row.label)),
      fg(this.theme, "dim", `Current value: ${currentValue}. Choose a value directly; Esc leaves it unchanged.`),
      "",
      ...picker.row.values.flatMap((value, index) => {
        const selected = index === picker.selected;
        const isCurrent = value === currentValue;
        const marker = selected ? fg(this.theme, "accent", "▶") : " ";
        const check = isCurrent ? fg(this.theme, "success", "✓") : " ";
        const rendered = `${marker} ${check} ${value}`;
        return wrapPlain(rendered, width);
      }),
    ];
  }

  private renderRows(rows: SelectableRow[], width: number, intro: string): string[] {
    this.selected = Math.max(0, Math.min(Math.max(0, rows.length - 1), this.selected));
    return [
      fg(this.theme, "dim", intro),
      "",
      ...rows.flatMap((row, index) => {
        const marker = index === this.selected ? fg(this.theme, "accent", "▶") : " ";
        const line = `${marker} ${row.label}`;
        const detail = row.detail ? fg(this.theme, "dim", `    ${row.detail}`) : undefined;
        return detail ? [line, ...wrapPlain(detail, Math.max(1, width - 4))] : [line];
      }),
    ];
  }

  private templateRows(): SelectableRow[] {
    const sorted = [...(this.templates?.values() ?? [])].sort((a, b) => a.label.localeCompare(b.label));
    return sorted.map((template) => ({
      label: `${template.id === this.state.templateId ? "✓" : " "} ${template.label} [${template.id}]`,
      detail: template.description,
      action: () => {
        updateTemplate(this.state, template);
        this.mode = "main";
        this.selected = 0;
        this.tui.requestRender?.();
      },
    }));
  }

  private optionRows(): SelectableRow[] {
    return OPTION_ROWS.map((row) => {
      const value = this.state.options[row.key];
      const label = row.kind === "boolean" ? `${row.label}: ${value ? "yes" : "no"}` : `${row.label}: ${String(value)}`;
      return {
        label,
        detail: row.kind === "boolean" ? "Enter toggles this setting." : `Enter opens picker: ${row.values.join(" / ")}`,
        action: () => this.applyOptionRow(row),
      };
    });
  }

  private sessionTail(): Extract<ContextSource, { type: "session-tail" }> | undefined {
    return this.state.contextSources.find((source) => source.type === "session-tail") as Extract<ContextSource, { type: "session-tail" }> | undefined;
  }

  private lastAssistant(): Extract<ContextSource, { type: "last-assistant-message" }> | undefined {
    return this.state.contextSources.find((source) => source.type === "last-assistant-message") as Extract<ContextSource, { type: "last-assistant-message" }> | undefined;
  }

  private touchContext(): void {
    updateContextSources(this.state, [...this.state.contextSources]);
    this.tui.requestRender?.();
  }

  private editNumber(title: string, current: number, commit: (value: number) => void): void {
    this.numberCommit = (text) => {
      const parsed = Number(text.trim());
      if (Number.isFinite(parsed) && parsed > 0) commit(Math.floor(parsed));
      this.touchContext();
    };
    this.editor = { target: "context-number", title, help: "Enter a positive number.", text: String(current) };
    this.scroll = 0;
  }

  private contextRows(): SelectableRow[] {
    const rows: SelectableRow[] = [];
    const sessionTail = this.sessionTail();
    const lastAssistant = this.lastAssistant();
    if (sessionTail) {
      rows.push(
        { label: `${sessionTail.enabled ? "✓" : "☐"} Session tail`, detail: `${sessionTail.maxMessages} messages / ${sessionTail.maxChars} chars`, action: () => { sessionTail.enabled = !sessionTail.enabled; this.touchContext(); } },
        { label: `Session max messages: ${sessionTail.maxMessages}`, detail: "Limit how many recent conversation messages are included.", action: () => this.editNumber("Session max messages", sessionTail.maxMessages, (value) => { sessionTail.maxMessages = value; }) },
        { label: `Session max chars: ${sessionTail.maxChars}`, detail: "Limit total session-tail characters.", action: () => this.editNumber("Session max chars", sessionTail.maxChars, (value) => { sessionTail.maxChars = value; }) },
        { label: `${sessionTail.includeToolCalls ? "✓" : "☐"} Include tool-call summaries`, detail: "Include compact tool activity in context.", action: () => { sessionTail.includeToolCalls = !sessionTail.includeToolCalls; this.touchContext(); } },
      );
    }
    rows.push({
      label: `${lastAssistant?.enabled ? "✓" : "☐"} Last assistant message`,
      detail: lastAssistant ? `${lastAssistant.maxChars} chars` : "Add and enable the latest assistant response as context.",
      action: () => {
        if (lastAssistant) lastAssistant.enabled = !lastAssistant.enabled;
        else this.state.contextSources.push({ id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 });
        this.touchContext();
      },
    });
    rows.push({
      label: `Last assistant max chars: ${lastAssistant?.maxChars ?? 8_000}`,
      detail: "Creates the source if it does not exist yet.",
      action: () => {
        let source = this.lastAssistant();
        if (!source) {
          source = { id: "last-assistant-message", type: "last-assistant-message", enabled: true, maxChars: 8_000 };
          this.state.contextSources.push(source);
        }
        this.editNumber("Last assistant max chars", source.maxChars, (value) => { source!.maxChars = value; });
      },
    });
    rows.push({ label: "+ Add manual snippet", detail: "Add custom context without leaving the overlay.", action: () => this.beginManualSnippet() });
    for (const snippet of this.state.contextSources.filter((source) => source.type === "manual-snippet") as Array<Extract<ContextSource, { type: "manual-snippet" }>>) {
      rows.push({
        label: `${snippet.enabled ? "✓" : "☐"} Manual: ${snippet.title}`,
        detail: `${snippet.text.length} chars — Enter toggles enabled/disabled.`,
        action: () => { snippet.enabled = !snippet.enabled; this.touchContext(); },
      });
    }
    return rows;
  }

  private beginManualSnippet(): void {
    this.pendingManualTitle = "";
    this.editor = { target: "manual-title", title: "Manual snippet title", help: "Name this context snippet.", text: "Manual context" };
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  bodyLines(width: number): string[] {
    if (this.editor) return renderInlineEditorLines(this.theme, this.editor, width);
    if (this.picker) return this.renderOptionPickerLines(width);
    if (this.mode === "templates") return this.renderRows(this.templateRows(), width, "Pick the prompt shape to use. Selection updates the workbench and returns here.");
    if (this.mode === "options") return this.renderRows(this.optionRows(), width, "Tune the generated prompt. Changes apply immediately; Esc returns to the workbench.");
    if (this.mode === "context") return this.renderRows(this.contextRows(), width, `${describeContextSources(this.state.contextSources)} • estimated max ${estimateContextChars(this.state.contextSources)} chars`);
    return this.renderPrepareBody(width);
  }

  override handleInput(data: string): void {
    if (this.editor) {
      handleInlineEditorInput(
        this.editor,
        data,
        () => this.saveInlineEditor(),
        () => {
          this.editor = undefined;
          this.numberCommit = undefined;
          this.pendingManualTitle = "";
          this.tui.requestRender?.();
        },
        () => {
          this.scroll = Number.MAX_SAFE_INTEGER;
          this.tui.requestRender?.();
        },
      );
      return;
    }
    if (this.picker) {
      this.handlePickerInput(data);
      return;
    }
    if (this.mode !== "main" && this.handleModeInput(data)) return;
    if (this.mode === "main" && this.handlePanelInput(data)) return;
    super.handleInput(data);
  }

  private handlePickerInput(data: string): void {
    if (!this.picker) return;
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) {
      this.picker = undefined;
      this.scroll = 0;
      this.tui.requestRender?.();
      return;
    }
    if (matchesKey(data, Key.up)) this.picker.selected = Math.max(0, this.picker.selected - 1);
    else if (matchesKey(data, Key.down)) this.picker.selected = Math.min(this.picker.row.values.length - 1, this.picker.selected + 1);
    else if (matchesKey(data, Key.home)) this.picker.selected = 0;
    else if (matchesKey(data, Key.end)) this.picker.selected = this.picker.row.values.length - 1;
    else if (matchesKey(data, Key.enter)) {
      this.applyOptionPicker();
      return;
    } else return;
    this.tui.requestRender?.();
  }

  private handlePanelInput(data: string): boolean {
    if (matchesKey(data, Key.tab)) {
      this.cycleActivePanel(1);
      return true;
    }
    if (matchesKey(data, Key.shift(Key.tab))) {
      this.cycleActivePanel(-1);
      return true;
    }
    if (matchesKey(data, Key.up)) {
      this.moveActiveRow(-1);
      return true;
    }
    if (matchesKey(data, Key.down)) {
      this.moveActiveRow(1);
      return true;
    }
    if (matchesKey(data, Key.home)) {
      this.setActiveRow(0);
      return true;
    }
    if (matchesKey(data, Key.end)) {
      this.setActiveRow(Number.MAX_SAFE_INTEGER);
      return true;
    }
    if (matchesKey(data, Key.enter)) {
      this.activateActiveRow();
      return true;
    }
    return false;
  }

  private saveInlineEditor(): void {
    const editor = this.editor;
    this.editor = undefined;
    if (editor?.target === "raw") updateRawCapture(this.state, editor.text);
    else if (editor?.target === "corrections") replaceCorrectionNotes(this.state, editor.text.split(/^---$/m));
    else if (editor?.target === "context-number") {
      this.numberCommit?.(editor.text);
      this.numberCommit = undefined;
    } else if (editor?.target === "manual-title") {
      const title = editor.text.trim();
      if (title) {
        this.pendingManualTitle = title;
        this.editor = { target: "manual-text", title: `Manual snippet: ${title}`, help: "Paste or type the context snippet.", text: "" };
        this.tui.requestRender?.();
        return;
      }
    } else if (editor?.target === "manual-text") {
      const text = editor.text.trim();
      if (this.pendingManualTitle && text) {
        this.state.contextSources.push({ id: `manual-${Date.now().toString(36)}`, type: "manual-snippet", enabled: true, title: this.pendingManualTitle, text });
        this.pendingManualTitle = "";
        this.touchContext();
      }
    }
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  private handleModeInput(data: string): boolean {
    const rows = this.mode === "templates" ? this.templateRows() : this.mode === "options" ? this.optionRows() : this.contextRows();
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) {
      this.mode = "main";
      this.selected = 0;
      this.scroll = 0;
      this.tui.requestRender?.();
      return true;
    }
    if (data.toLowerCase() === "g") return this.done("generate"), true;
    if (matchesKey(data, Key.up)) this.selected = Math.max(0, this.selected - 1);
    else if (matchesKey(data, Key.down)) this.selected = Math.min(Math.max(0, rows.length - 1), this.selected + 1);
    else if (matchesKey(data, Key.home)) this.selected = 0;
    else if (matchesKey(data, Key.end)) this.selected = Math.max(0, rows.length - 1);
    else if (matchesKey(data, Key.enter)) rows[this.selected]?.action();
    else return false;
    this.tui.requestRender?.();
    return true;
  }

  private beginInlineEdit(target: "raw" | "corrections"): void {
    this.editor = target === "raw"
      ? { target, title: "Edit raw capture", help: "Adjust the rough source notes that will be improved.", text: this.state.rawCapture }
      : { target, title: "Edit revision notes", help: "Separate multiple notes with a line containing only ---.", text: this.state.correctionNotes.map((note) => note.text).join("\n\n---\n\n") };
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  private enterMode(mode: WorkbenchMode): void {
    this.mode = mode;
    this.selected = 0;
    this.scroll = 0;
    this.tui.requestRender?.();
  }

  handleActionInput(data: string): boolean {
    if (matchesKey(data, Key.enter) || data.toLowerCase() === "g") return this.done("generate"), true;
    const key = data.toLowerCase();
    if (key === "r") {
      this.activePanel = "source";
      return this.beginInlineEdit("raw"), true;
    }
    if ((key === "t" || key === "p") && this.templates?.size) {
      this.activePanel = "source";
      return this.enterMode("templates"), true;
    }
    if (key === "o") {
      this.activePanel = "settings";
      return this.enterMode("options"), true;
    }
    if (key === "x" || key === "c") {
      this.activePanel = "context";
      return this.enterMode("context"), true;
    }
    if (key === "n" || key === "a") {
      this.activePanel = "notes";
      return this.beginInlineEdit("corrections"), true;
    }
    return false;
  }
}

export async function showPreviewOverlay(ctx: CustomUiContext, config: PreviewOverlayConfig): Promise<PreviewOverlayResult> {
  if (typeof ctx.ui?.custom !== "function") return "cancel";
  return await ctx.ui.custom((tui: TuiLike, theme: ThemeLike, _keybindings: unknown, done: (result: PreviewOverlayResult) => void) => {
    return new PreviewOverlay(tui, theme, done, config);
  }, {
    overlay: true,
    overlayOptions: { width: "90%", minWidth: 64, maxHeight: "85%", anchor: "center", margin: 1 },
  });
}

export async function showGeneratingPreviewOverlay(
  ctx: CustomUiContext,
  config: PreviewOverlayConfig,
  generate: StreamingGenerate,
): Promise<PreviewOverlayResult> {
  if (typeof ctx.ui?.custom !== "function") return "cancel";
  return await ctx.ui.custom((tui: TuiLike, theme: ThemeLike, _keybindings: unknown, done: (result: PreviewOverlayResult) => void) => {
    return new GeneratingPreviewOverlay(tui, theme, done, config, generate);
  }, {
    overlay: true,
    overlayOptions: { width: "90%", minWidth: 64, maxHeight: "85%", anchor: "center", margin: 1 },
  });
}

export async function showWorkbenchOverlay(ctx: CustomUiContext, state: WorkbenchState, templates?: Map<string, PromptTemplate>, config: WorkbenchOverlayConfig = {}): Promise<WorkbenchOverlayAction> {
  if (typeof ctx.ui?.custom !== "function") return "cancel";
  return await ctx.ui.custom((tui: TuiLike, theme: ThemeLike, _keybindings: unknown, done: (result: WorkbenchOverlayAction) => void) => {
    return new WorkbenchOverlay(tui, theme, done, state, templates, config);
  }, {
    overlay: true,
    overlayOptions: { width: "92%", minWidth: 64, maxHeight: "88%", anchor: "center", margin: 1 },
  });
}

export function estimateContextSourceLabel(source: ContextSource): string {
  if (source.type === "session-tail") return `session-tail (${source.maxMessages} messages, ${source.maxChars} chars)`;
  if (source.type === "last-assistant-message") return `last-assistant-message (${source.maxChars} chars)`;
  return `manual-snippet: ${source.title}`;
}

export function optionSummary(_options: ImproveOptions, template: PromptTemplate): string {
  return template.label;
}
