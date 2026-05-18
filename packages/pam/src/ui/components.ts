export interface PiComponent {
  render(width: number): string[];
  invalidate(): void;
  handleInput?(data: string): void;
}

export type StyleFn = (text: string) => string;

export function truncateLine(line: string, width: number): string {
  if (width <= 0) return "";
  return line.length > width ? `${line.slice(0, Math.max(0, width - 1))}…` : line;
}

export function textBlock(lines: string[] | string): PiComponent {
  const source = Array.isArray(lines) ? lines : lines.split("\n");
  return {
    render(width: number): string[] { return source.map(line => truncateLine(line, width)); },
    invalidate() {}
  };
}

export function isEscape(data: string): boolean { return data === "\u001b" || data === "escape"; }
export function isEnter(data: string): boolean { return data === "\r" || data === "\n" || data === "return" || data === "enter"; }
export function isTab(data: string): boolean { return data === "\t" || data === "tab"; }
export function isUp(data: string): boolean { return data === "\u001b[A" || data === "up"; }
export function isDown(data: string): boolean { return data === "\u001b[B" || data === "down"; }

export interface SimpleMenuItem<T> {
  label: string;
  description?: string;
  value: T;
  group?: string;
  groupShortcut?: string;
  shortcut?: string;
}

export class SimpleMenu<T> implements PiComponent {
  private selected = 0;

  constructor(
    private readonly title: string,
    private readonly body: string[],
    private readonly items: SimpleMenuItem<T>[],
    private readonly done: (value: T | null) => void,
    private readonly style: { accent?: StyleFn; muted?: StyleFn; selected?: StyleFn } = {}
  ) {}

  private groups(): string[] {
    return [...new Set(this.items.map(item => item.group).filter((group): group is string => Boolean(group)))];
  }

  private focusFirst(predicate: (item: SimpleMenuItem<T>) => boolean): boolean {
    const index = this.items.findIndex(predicate);
    if (index < 0) return false;
    this.selected = index;
    return true;
  }

  private cycleGroup(): void {
    const groups = this.groups();
    if (groups.length < 2) return;
    const currentGroup = this.items[this.selected]?.group;
    const currentIndex = Math.max(0, groups.indexOf(currentGroup ?? ""));
    const nextGroup = groups[(currentIndex + 1) % groups.length];
    this.focusFirst(item => item.group === nextGroup);
  }

  render(width: number): string[] {
    const accent = this.style.accent ?? ((text: string) => text);
    const muted = this.style.muted ?? ((text: string) => text);
    const selected = this.style.selected ?? accent;
    const lines = [accent(this.title), ...this.body, ""];
    if (!this.items.length) lines.push(muted("esc close"));
    let renderedGroup: string | undefined;
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (item.group && item.group !== renderedGroup) {
        renderedGroup = item.group;
        lines.push(accent(`${item.group}${item.groupShortcut ? ` [${item.groupShortcut}]` : ""}`));
      }
      const prefix = i === this.selected ? "› " : "  ";
      const shortcut = item.shortcut ? `[${item.shortcut}] ` : "";
      const label = i === this.selected ? selected(`${shortcut}${item.label}`) : `${shortcut}${item.label}`;
      lines.push(`${prefix}${label}${item.description ? muted(` — ${item.description}`) : ""}`);
    }
    if (this.items.length) lines.push("", muted("↑↓ navigate • tab sections • enter select • shortcuts • esc close"));
    return lines.map(line => truncateLine(line, width));
  }

  invalidate(): void {}

  handleInput(data: string): void {
    if (isEscape(data) || data === "q") return this.done(null);
    if (!this.items.length) return;
    if (isUp(data)) this.selected = (this.selected + this.items.length - 1) % this.items.length;
    else if (isDown(data)) this.selected = (this.selected + 1) % this.items.length;
    else if (isTab(data)) this.cycleGroup();
    else if (isEnter(data)) this.done(this.items[this.selected]?.value ?? null);
    else if (data.length === 1) {
      const lowered = data.toLowerCase();
      const direct = this.items.find(item => item.shortcut?.toLowerCase() === lowered);
      if (direct) return this.done(direct.value);
      this.focusFirst(item => item.groupShortcut?.toLowerCase() === lowered);
    }
  }
}
