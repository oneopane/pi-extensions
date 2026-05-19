import { Key, Markdown, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Component, MarkdownTheme, TUI } from "@earendil-works/pi-tui";
import type { ContextSource, ImproveOptions, PromptTemplate, WorkbenchState } from "../types";
import { describeContextSources, estimateContextChars } from "../context";
import { replaceCorrectionNotes, updateContextSources, updateOptions, updateRawCapture, updateTemplate } from "../state";
import { summarizeText } from "./common";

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

class PreviewOverlay extends OverlayBase<PreviewOverlayResult> {
  private editor?: InlineEditorState;

  constructor(
    tui: TuiLike,
    theme: ThemeLike,
    done: (result: PreviewOverlayResult) => void,
    protected readonly draft: string | (() => string),
    protected readonly templateLabel: string | (() => string),
  ) {
    super(tui, theme, done);
  }

  protected draftText(): string {
    return typeof this.draft === "function" ? this.draft() : this.draft;
  }

  protected templateLabelText(): string {
    return typeof this.templateLabel === "function" ? this.templateLabel() : this.templateLabel;
  }

  title(): string {
    return `Improved prompt preview · ${this.templateLabelText()}`;
  }

  footerLines(width: number): string[] {
    if (this.editor) return wrapPlain(`${this.key("Ctrl+G")} save note • ${this.key("Enter")} newline • ${this.key("Backspace")} delete • ${this.key("Esc")} discard`, width);
    return wrapPlain([
      `${this.key("Enter")} accept • ${this.key("e")} edit • ${this.key("r")} regenerate • ${this.key("a")} correction note • ${this.key("p")} template`,
      `${this.key("o")} options • ${this.key("c")} copy • ${this.key("s")} sections • ${this.key("↑↓ Pg Home End")} scroll • ${this.key("Esc")} cancel`,
    ].join("  "), width);
  }

  bodyLines(width: number): string[] {
    if (this.editor) return renderInlineEditorLines(this.theme, this.editor, width);
    const contentWidth = Math.max(1, Math.min(width, 100));
    const leftPad = width > contentWidth + 8 ? Math.floor((width - contentWidth) / 2) : 0;
    const md = new Markdown(this.draftText() || "_No generated prompt yet._", 1, 0, markdownTheme(this.theme), { color: (s) => fg(this.theme, "text", s) });
    const rendered = md.render(contentWidth);
    const prefix = " ".repeat(leftPad);
    return constrainLines(rendered, contentWidth).map((item) => `${prefix}${item}`);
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
    super.handleInput(data);
  }

  handleActionInput(data: string): boolean {
    if (matchesKey(data, Key.enter)) return this.done("accept"), true;
    const key = data.toLowerCase();
    if (key === "e") return this.done("edit"), true;
    if (key === "r") return this.done("regenerate"), true;
    if (key === "a") {
      this.editor = {
        target: "preview-correction",
        title: "Add correction note",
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

type SelectableRow = {
  label: string;
  detail?: string;
  action: () => void;
};

type OptionRow =
  | { label: string; key: keyof ImproveOptions; kind: "boolean" }
  | { label: string; key: keyof ImproveOptions; kind: "enum"; values: readonly string[] };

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
    draft: () => string,
    templateLabel: () => string,
    private readonly generate: StreamingGenerate,
  ) {
    super(tui, theme, done, draft, templateLabel);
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
          fg(this.theme, "dim", "Streaming model output. You can accept, edit, or regenerate when generation finishes."),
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
    if (this.mode === "templates") return "Choose prompt shape";
    if (this.mode === "options") return "Prompt options";
    if (this.mode === "context") return "Context sources";
    return this.config.title ?? "Prompt workbench";
  }

  footerLines(width: number): string[] {
    if (this.editor) return wrapPlain(`${this.key("Ctrl+G")} save • ${this.key("Enter")} newline • ${this.key("Backspace")} delete • ${this.key("Esc")} discard`, width);
    if (this.mode !== "main") return wrapPlain(`${this.key("↑↓")} choose • ${this.key("Enter")} select/toggle • ${this.key("Esc")} back • ${this.key("g")} generate`, width);
    return wrapPlain(
      `${this.key("Enter/g")} ${this.config.generateLabel ?? "generate"} • ${this.key("r")} raw${this.templates?.size ? ` • ${this.key("p/t")} prompt shape` : ""} • ${this.key("o")} options • ${this.key("c/x")} context • ${this.key("a/n")} notes • ${this.key("↑↓ Pg Home End")} scroll • ${this.key("Esc")} cancel`,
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

  private card(key: string, title: string, hint: string, lines: string[], width: number): string[] {
    const bodyWidth = Math.max(1, width - 4);
    const body = lines.length ? lines : [fg(this.theme, "dim", "None")];
    return [
      `${this.key(key)} ${fg(this.theme, "accent", bold(this.theme, title))} ${fg(this.theme, "dim", `— ${hint}`)}`,
      ...body.flatMap((item) => wrapPlain(item || " ", bodyWidth)).map((item) => `  ${item}`),
      "",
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
        detail: row.kind === "boolean" ? "Enter toggles this setting." : `Enter cycles: ${row.values.join(" → ")}`,
        action: () => {
          if (row.kind === "boolean") updateOptions(this.state, { [row.key]: !value } as Partial<ImproveOptions>);
          else {
            const currentIndex = row.values.indexOf(String(value));
            updateOptions(this.state, { [row.key]: row.values[(currentIndex + 1) % row.values.length] } as Partial<ImproveOptions>);
          }
          this.tui.requestRender?.();
        },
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
    if (this.mode === "templates") return this.renderRows(this.templateRows(), width, "Pick the prompt shape to use. Selection updates the workbench and returns here.");
    if (this.mode === "options") return this.renderRows(this.optionRows(), width, "Tune the generated prompt. Changes apply immediately; Esc returns to the workbench.");
    if (this.mode === "context") return this.renderRows(this.contextRows(), width, `${describeContextSources(this.state.contextSources)} • estimated max ${estimateContextChars(this.state.contextSources)} chars`);
    const notes = this.state.correctionNotes.length === 0
      ? [fg(this.theme, "dim", "No correction notes yet.")]
      : this.state.correctionNotes.map((note, index) => `${index + 1}. ${summarizeText(note.text, 180)}`);
    const contextSummary = describeContextSources(this.state.contextSources);
    return [
      fg(this.theme, "dim", this.config.intro ?? "Review the capture and settings, then generate. Action keys are shown in each group and in the footer."),
      "",
      ...this.card("r", "Raw capture", "edit source text", [summarizeText(this.state.rawCapture, 900) || "Empty"], width),
      ...this.card("p/t", "Prompt shape", this.templates?.size ? "choose prompt shape" : "current recipe", [`${this.state.template.label} (${this.state.template.id})`, this.state.template.description], width),
      ...this.card("o", "Options", "tune output behavior", [this.compactOptionsSummary()], width),
      ...this.card("c/x", "Context", "choose session or manual context", [contextSummary], width),
      ...this.card("a/n", "Correction notes", "latest notes steer regeneration", notes, width),
    ];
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
    if (this.mode !== "main" && this.handleModeInput(data)) return;
    super.handleInput(data);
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
      : { target, title: "Edit correction notes", help: "Separate multiple notes with a line containing only ---.", text: this.state.correctionNotes.map((note) => note.text).join("\n\n---\n\n") };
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
    if (key === "r") return this.beginInlineEdit("raw"), true;
    if ((key === "t" || key === "p") && this.templates?.size) return this.enterMode("templates"), true;
    if (key === "o") return this.enterMode("options"), true;
    if (key === "x" || key === "c") return this.enterMode("context"), true;
    if (key === "n" || key === "a") return this.beginInlineEdit("corrections"), true;
    return false;
  }
}

export async function showPreviewOverlay(ctx: CustomUiContext, draft: string, templateLabel: string): Promise<PreviewOverlayResult> {
  if (typeof ctx.ui?.custom !== "function") return "cancel";
  return await ctx.ui.custom((tui: TuiLike, theme: ThemeLike, _keybindings: unknown, done: (result: PreviewOverlayResult) => void) => {
    return new PreviewOverlay(tui, theme, done, draft, templateLabel);
  }, {
    overlay: true,
    overlayOptions: { width: "90%", minWidth: 64, maxHeight: "85%", anchor: "center", margin: 1 },
  });
}

export async function showGeneratingPreviewOverlay(
  ctx: CustomUiContext,
  draft: () => string,
  templateLabel: () => string,
  generate: StreamingGenerate,
): Promise<PreviewOverlayResult> {
  if (typeof ctx.ui?.custom !== "function") return "cancel";
  return await ctx.ui.custom((tui: TuiLike, theme: ThemeLike, _keybindings: unknown, done: (result: PreviewOverlayResult) => void) => {
    return new GeneratingPreviewOverlay(tui, theme, done, draft, templateLabel, generate);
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
