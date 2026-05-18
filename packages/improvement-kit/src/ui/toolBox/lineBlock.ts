import { truncateToWidth, visibleWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import type { ToolBoxLineBlockOptions } from "./types";

export function defaultSplitNarrowLine(line: string, width: number): string[] {
  if (width >= 100 || visibleWidth(line) <= width) return [line];
  const indent = line.match(/^\s*/)?.[0] ?? "";
  if (line.includes(" · ")) {
    return line.split(" · ").map((part, index) => `${index === 0 ? indent : `${indent}  `}${part.trim()}`);
  }
  const cells = line.trim().split(/\s{2,}/).filter(Boolean);
  if (indent && cells.length >= 3) return cells.map((cell, index) => `${indent}${index === 0 ? "" : "  "}${cell}`);
  return [line];
}

function fitLine(line: string, width: number): string[] {
  if (width <= 0) return [""];
  if (visibleWidth(line) <= width) return [line];
  const wrapped = wrapTextWithAnsi(line, width);
  const lines = wrapped.length ? wrapped : [line];
  return lines.map(part => truncateToWidth(part, width));
}

export function createLineBlock(lines: string[] | string, options: ToolBoxLineBlockOptions = {}): Component {
  const source = Array.isArray(lines) ? lines : lines.split("\n");
  return {
    render(width: number): string[] {
      return source.flatMap(line => {
        const split = options.splitNarrowLine?.(line, width) ?? defaultSplitNarrowLine(line, width);
        return split.flatMap(part => fitLine(options.styleLine ? options.styleLine(part, options.theme) : part, width));
      });
    },
    invalidate() {}
  };
}
