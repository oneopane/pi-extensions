import type { ToolBoxAppender, ToolBoxRenderContext, ToolBoxSection, ToolBoxSectionBuilder, ToolBoxSectionProvider } from "./types";

export function section(title: string, lines: Array<string | undefined>, priority?: number): ToolBoxSection | undefined {
  const filtered = lines.filter((line): line is string => Boolean(line));
  return filtered.length ? { title, lines: filtered, priority } : undefined;
}

export function createSectionBuilder(): ToolBoxSectionBuilder {
  const sections: ToolBoxSection[] = [];
  return {
    add(item: ToolBoxSection | undefined): void {
      if (!item || !item.lines.length) return;
      sections.push(item);
    },
    append(title: string, lines: Array<string | undefined>, priority?: number): void {
      const item = section(title, lines, priority);
      if (item) sections.push(item);
    },
    list(): ToolBoxSection[] {
      return sortSections(sections);
    }
  };
}

export function appendSection(builder: ToolBoxSectionBuilder, title: string, lines: Array<string | undefined>, priority?: number): void {
  builder.append(title, lines, priority);
}

export function appendLineSection(out: string[], title: string, items: Array<string | undefined>): void {
  const filtered = items.filter((item): item is string => Boolean(item));
  if (filtered.length) out.push(title, ...filtered.map(item => `  ${item}`));
}

export function sortSections(sections: readonly ToolBoxSection[]): ToolBoxSection[] {
  return sections
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.lines.length)
    .sort((a, b) => (a.item.priority ?? 0) - (b.item.priority ?? 0) || a.index - b.index)
    .map(({ item }) => ({ ...item, lines: [...item.lines] }));
}

export function renderSections(sections: readonly ToolBoxSection[]): string[] {
  const lines: string[] = [];
  for (const item of sortSections(sections)) {
    lines.push(item.title, ...item.lines.map(line => `  ${line}`));
  }
  return lines;
}

export function fromAppender<TProfile>(appender: ToolBoxAppender<any>): ToolBoxSectionProvider<any> {
  return (ctx: ToolBoxRenderContext<any>) => {
    const builder = createSectionBuilder();
    appender(builder, ctx);
    return builder.list();
  };
}
