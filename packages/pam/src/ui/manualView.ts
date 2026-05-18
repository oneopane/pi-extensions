import * as PiCodingAgent from "@earendil-works/pi-coding-agent";
import { Key, Markdown, matchesKey, truncateToWidth, visibleWidth, type Component, type MarkdownTheme } from "@earendil-works/pi-tui";
import { readFile } from "node:fs/promises";

const getMarkdownTheme = ((PiCodingAgent as any).getMarkdownTheme ?? (() => ({}))) as () => MarkdownTheme;
const MANUAL_URL = new URL("../../docs/pam-user-manual.md", import.meta.url);
const BODY_LINES = 28;

function contextObject(ctx: unknown): Record<string, any> { return ctx && typeof ctx === "object" ? ctx as Record<string, any> : {}; }
function hasUi(ctx: unknown): boolean { const c = contextObject(ctx); return c.hasUI === true && !!c.ui; }
function notify(ctx: unknown, message: string, level: "info" | "success" | "warning" | "error" = "info"): void { const ui = contextObject(ctx).ui; if (hasUi(ctx) && typeof ui?.notify === "function") ui.notify(message, level); }

function fit(text: string, width: number): string {
  const w = Math.max(0, width);
  const truncated = truncateToWidth(text, w, "…", false);
  return truncated + " ".repeat(Math.max(0, w - visibleWidth(truncated)));
}

function safeMarkdownTheme(theme: any): MarkdownTheme {
  const base = getMarkdownTheme();
  const fg = (color: string, text: string) => theme?.fg ? theme.fg(color, text) : text;
  const call = (key: keyof MarkdownTheme, color: string) => (text: string) => {
    try {
      const fn = base[key];
      if (typeof fn === "function") return (fn as any)(text);
    } catch {}
    if (key === "bold" && typeof theme?.bold === "function") return theme.bold(text);
    if (key === "italic" && typeof theme?.italic === "function") return theme.italic(text);
    if (key === "underline" && typeof theme?.underline === "function") return theme.underline(text);
    if (key === "strikethrough" && typeof theme?.strikethrough === "function") return theme.strikethrough(text);
    return fg(color, text);
  };
  return {
    heading: call("heading", "mdHeading"),
    link: call("link", "mdLink"),
    linkUrl: call("linkUrl", "mdLinkUrl"),
    code: call("code", "mdCode"),
    codeBlock: call("codeBlock", "mdCodeBlock"),
    codeBlockBorder: call("codeBlockBorder", "mdCodeBlockBorder"),
    quote: call("quote", "mdQuote"),
    quoteBorder: call("quoteBorder", "mdQuoteBorder"),
    hr: call("hr", "mdHr"),
    listBullet: call("listBullet", "mdListBullet"),
    bold: call("bold", "text"),
    italic: call("italic", "text"),
    strikethrough: call("strikethrough", "text"),
    underline: call("underline", "text"),
    highlightCode: (code: string, lang?: string) => {
      try { return base.highlightCode?.(code, lang) ?? code.split("\n"); } catch { return code.split("\n").map(line => fg("mdCodeBlock", line)); }
    },
    codeBlockIndent: base.codeBlockIndent
  };
}

function borderLine(theme: any, left: string, fill: string, right: string, width: number): string {
  if (width <= 1) return fit(left, width);
  const w = Math.max(0, width - 2);
  const border = (text: string) => theme?.fg ? theme.fg("border", text) : text;
  return border(left + fill.repeat(w) + right);
}

function boxedLine(theme: any, content: string, width: number): string {
  if (width <= 2) return fit(content, width);
  const inner = Math.max(0, width - 2);
  const border = (text: string) => theme?.fg ? theme.fg("border", text) : text;
  return border("│") + fit(content, inner) + border("│");
}

export type PamManualResult = "close" | "back";

export class PamManualModal implements Component {
  private readonly markdown: Markdown;
  private scroll = 0;
  private cachedWidth?: number;
  private cachedLines?: string[];
  private searchMode = false;
  private searchQuery = "";
  private matches: number[] = [];
  private selectedMatch = 0;
  private headings: Array<{ level: number; title: string; line: number }>;
  private headingIndex = 0;

  constructor(
    private readonly manualText: string,
    private readonly tui: { requestRender?: () => void } | undefined,
    private readonly theme: any,
    private readonly done: (result: PamManualResult) => void,
    private readonly backToDashboard = false
  ) {
    this.markdown = new Markdown(manualText, 0, 0, safeMarkdownTheme(theme));
    this.headings = this.parseHeadings(manualText);
  }

  private parseHeadings(text: string): Array<{ level: number; title: string; line: number }> {
    return text.split(/\r?\n/).map((line, index) => ({ line, index }))
      .map(({ line, index }) => ({ match: /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line), index }))
      .filter((item): item is { match: RegExpExecArray; index: number } => !!item.match)
      .map(({ match, index }) => ({ level: match[1]!.length, title: match[2]!.trim(), line: index }));
  }

  private renderedMarkdown(width: number): string[] {
    if (!this.cachedLines || this.cachedWidth !== width) {
      const inner = Math.max(1, width - 4);
      this.cachedLines = this.markdown.render(inner).map(line => fit(line, inner));
      this.cachedWidth = width;
      this.scroll = Math.min(this.scroll, Math.max(0, this.cachedLines.length - BODY_LINES));
      this.recomputeMatches(width, false);
    }
    return this.cachedLines;
  }

  private setScroll(next: number, width: number): void {
    const lines = this.renderedMarkdown(width);
    this.scroll = Math.max(0, Math.min(Math.max(0, lines.length - BODY_LINES), next));
    this.tui?.requestRender?.();
  }

  private recomputeMatches(width: number, jump = true): void {
    const query = this.searchQuery.toLowerCase();
    const lines = this.cachedLines ?? this.renderedMarkdown(width);
    this.matches = query ? lines.map((line, index) => line.toLowerCase().includes(query) ? index : -1).filter(index => index >= 0) : [];
    this.selectedMatch = Math.max(0, Math.min(this.selectedMatch, Math.max(0, this.matches.length - 1)));
    if (jump && this.matches.length) this.setScroll(this.matches[this.selectedMatch]!, width);
  }

  private moveMatch(delta: number, width: number): void {
    this.recomputeMatches(width, false);
    if (!this.matches.length) return this.tui?.requestRender?.();
    this.selectedMatch = (this.selectedMatch + delta + this.matches.length) % this.matches.length;
    this.setScroll(this.matches[this.selectedMatch]!, width);
  }

  private moveHeading(delta: number, width: number): void {
    if (!this.headings.length) return;
    const lines = this.renderedMarkdown(width);
    this.headingIndex = (this.headingIndex + delta + this.headings.length) % this.headings.length;
    const title = this.headings[this.headingIndex]!.title.toLowerCase();
    const line = lines.findIndex(rendered => rendered.toLowerCase().includes(title));
    this.setScroll(line >= 0 ? line : this.headings[this.headingIndex]!.line, width);
  }

  render(width: number): string[] {
    const w = Math.max(1, width);
    const inner = Math.max(1, w - 2);
    const lines = this.renderedMarkdown(w);
    const visible = lines.slice(this.scroll, this.scroll + BODY_LINES);
    const accent = (text: string) => this.theme?.fg ? this.theme.fg("accent", text) : text;
    const dim = (text: string) => this.theme?.fg ? this.theme.fg("dim", text) : text;
    const maxScroll = Math.max(0, lines.length - BODY_LINES);
    const out: string[] = [];

    out.push(borderLine(this.theme, "╭", "─", "╮", w));
    out.push(boxedLine(this.theme, ` ${accent("PAM User Manual")} ${dim(`line ${Math.min(this.scroll + 1, lines.length || 1)}/${lines.length || 1}`)}`, w));
    const matchText = this.searchMode || this.searchQuery ? `search: ${this.searchQuery}${this.searchMode ? "_" : ""} • ${this.matches.length ? this.selectedMatch + 1 : 0}/${this.matches.length} matches` : "";
    const footerBase = this.backToDashboard ? "↑↓ scroll • / search • n/N match • [/ ] heading • q/esc back • b back" : "↑↓ scroll • / search • n/N match • [/ ] heading • q/esc close";
    const footer = matchText || footerBase;
    out.push(boxedLine(this.theme, dim(` ${footer}`), w));
    out.push(borderLine(this.theme, "├", "─", "┤", w));
    for (let i = 0; i < BODY_LINES; i += 1) out.push(boxedLine(this.theme, ` ${visible[i] ?? ""}`, w));
    out.push(borderLine(this.theme, "├", "─", "┤", w));
    out.push(boxedLine(this.theme, dim(` scroll ${this.scroll}/${maxScroll}`), w));
    out.push(borderLine(this.theme, "╰", "─", "╯", w));
    return out.map(line => truncateToWidth(line, w, "", false));
  }

  handleInput(data: string): void {
    const width = this.cachedWidth ?? 80;
    if (this.searchMode) {
      if (matchesKey(data, Key.escape)) { this.searchMode = false; this.tui?.requestRender?.(); return; }
      if (matchesKey(data, Key.enter)) { this.searchMode = false; this.recomputeMatches(width, true); return; }
      if (data === "\u007f" || data === "\b") this.searchQuery = this.searchQuery.slice(0, -1);
      else if (data.length === 1 && data >= " ") this.searchQuery += data;
      this.selectedMatch = 0;
      this.recomputeMatches(width, true);
      return;
    }
    if (matchesKey(data, Key.escape) || data === "q") return this.done(this.backToDashboard ? "back" : "close");
    if (this.backToDashboard && data === "b") return this.done("back");
    if (data === "/") { this.searchMode = true; this.searchQuery = ""; this.recomputeMatches(width, false); return this.tui?.requestRender?.(); }
    if (data === "n") return this.moveMatch(1, width);
    if (data === "N") return this.moveMatch(-1, width);
    if (data === "]") return this.moveHeading(1, width);
    if (data === "[") return this.moveHeading(-1, width);
    if (matchesKey(data, Key.up)) this.setScroll(this.scroll - 1, width);
    else if (matchesKey(data, Key.down)) this.setScroll(this.scroll + 1, width);
    else if (matchesKey(data, Key.pageUp)) this.setScroll(this.scroll - BODY_LINES, width);
    else if (matchesKey(data, Key.pageDown)) this.setScroll(this.scroll + BODY_LINES, width);
    else if (matchesKey(data, Key.home)) this.setScroll(0, width);
    else if (matchesKey(data, Key.end)) this.setScroll(Number.MAX_SAFE_INTEGER, width);
  }

  invalidate(): void {
    this.markdown.invalidate();
    this.cachedWidth = undefined;
    this.cachedLines = undefined;
  }
}

export async function loadPamManualText(): Promise<string> {
  return readFile(MANUAL_URL, "utf8");
}

export async function openPamManualModal(
  ctx: unknown,
  options: { backToDashboard?: boolean; initialHeading?: string } = {}
): Promise<PamManualResult> {
  const manualText = await loadPamManualText();
  const ui = contextObject(ctx).ui;
  if (!hasUi(ctx) || typeof ui?.custom !== "function") {
    notify(ctx, "PAM manual: docs/pam-user-manual.md", "info");
    return options.backToDashboard ? "back" : "close";
  }
  let result: PamManualResult = options.backToDashboard ? "back" : "close";
  const returned = await ui.custom((_tui: any, theme: any, _kb: any, done: (result: PamManualResult) => void) => {
    const finish = (next: PamManualResult) => { result = next; done(next); };
    return new PamManualModal(manualText, _tui, theme, finish, options.backToDashboard === true);
  }, {
    overlay: true,
    overlayOptions: { anchor: "center", width: "90%", minWidth: 72, maxHeight: "85%", margin: 1 }
  });
  return returned ?? result;
}
