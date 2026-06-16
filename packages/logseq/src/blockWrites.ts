import { readFile, writeFile } from "node:fs/promises";
import { extname, relative } from "node:path";
import { indexDirectGraphBlocks, type DirectBlock } from "./directGraphIndex";
import type { ResolvedGraph } from "./types";
import { withFileQueue } from "./fileQueue";

export type BlockWritePosition = "before" | "after";

export async function updateBlockByUuid(graph: ResolvedGraph, uuid: string, text: string, dryRun = false) {
  const target = await resolveUniqueMarkdownBlock(graph, uuid);
  const before = await readFile(target.absolutePath, "utf8");
  const after = replaceBlockOwnLines(before, target.block, renderBlock(text, target.block.level, uuid));
  await compareBeforeWrite(target.absolutePath, before, after, dryRun);
  return blockWriteResult(graph, target.absolutePath, before, after, dryRun);
}

export async function insertChildBlock(graph: ResolvedGraph, parentUuid: string, text: string, dryRun = false) {
  const target = await resolveUniqueMarkdownBlock(graph, parentUuid);
  const before = await readFile(target.absolutePath, "utf8");
  const after = insertAtLine(before, subtreeEndLine(before, target.block), renderBlock(text, target.block.level + 1));
  await compareBeforeWrite(target.absolutePath, before, after, dryRun);
  return blockWriteResult(graph, target.absolutePath, before, after, dryRun);
}

export async function insertSiblingBlock(graph: ResolvedGraph, siblingUuid: string, text: string, position: BlockWritePosition = "after", dryRun = false) {
  const target = await resolveUniqueMarkdownBlock(graph, siblingUuid);
  const before = await readFile(target.absolutePath, "utf8");
  const line = position === "before" ? target.block.lineStart - 1 : subtreeEndLine(before, target.block);
  const after = insertAtLine(before, line, renderBlock(text, target.block.level));
  await compareBeforeWrite(target.absolutePath, before, after, dryRun);
  return blockWriteResult(graph, target.absolutePath, before, after, dryRun);
}

async function resolveUniqueMarkdownBlock(graph: ResolvedGraph, uuid: string): Promise<{ block: DirectBlock; absolutePath: string }> {
  const pages = await indexDirectGraphBlocks(graph);
  const matches = pages.flatMap((page) => flatten(page.blocks).filter((block) => block.uuid === uuid).map((block) => ({ page, block })));
  if (matches.length === 0) throw new Error(`Logseq block not found for UUID: ${uuid}`);
  if (matches.length > 1) throw new Error(`Refusing to mutate duplicate Logseq block UUID: ${uuid}`);
  const match = matches[0];
  if (!match) throw new Error(`Logseq block not found for UUID: ${uuid}`);
  if (extname(match.page.filePath).toLowerCase() === ".org") throw new Error("Direct block mutation for Org files is not supported.");
  return { block: match.block, absolutePath: `${graph.root}/${match.page.filePath}` };
}

function replaceBlockOwnLines(raw: string, block: DirectBlock, replacement: string): string {
  const lines = splitLines(raw);
  const start = block.lineStart - 1;
  const end = ownContentEndLine(lines, block) - 1;
  lines.splice(start, end - start + 1, ...trimTrailingNewline(replacement).split("\n"));
  return joinLines(lines, raw.endsWith("\n"));
}

function ownContentEndLine(lines: string[], block: DirectBlock): number {
  let end = block.lineEnd;
  for (let index = block.lineStart; index < lines.length; index += 1) {
    const level = markdownBlockLevel(lines[index] ?? "");
    if (level !== undefined && level > block.level) return Math.max(block.lineStart, index);
    if (level !== undefined && level <= block.level) break;
  }
  return end;
}

function subtreeEndLine(raw: string, block: DirectBlock): number {
  const lines = splitLines(raw);
  let end = block.lineEnd;
  for (let index = block.lineStart; index < lines.length; index += 1) {
    const level = markdownBlockLevel(lines[index] ?? "");
    if (level !== undefined && level <= block.level) break;
    end = index + 1;
  }
  return end;
}

function insertAtLine(raw: string, zeroBasedLine: number, insertion: string): string {
  const lines = splitLines(raw);
  lines.splice(zeroBasedLine, 0, ...trimTrailingNewline(insertion).split("\n"));
  return joinLines(lines, true);
}

function renderBlock(text: string, level: number, uuid?: string): string {
  const indent = "\t".repeat(level);
  const body = text.split(/\r?\n/u);
  const lines = [`${indent}- ${body[0] ?? ""}`, ...body.slice(1).map((line) => `${indent}  ${line}`)];
  if (uuid && !text.includes("id::")) lines.push(`${indent}  id:: ${uuid}`);
  return `${lines.join("\n")}\n`;
}

async function compareBeforeWrite(path: string, before: string, after: string, dryRun: boolean) {
  if (dryRun) return;
  await withFileQueue(path, async () => {
    const current = await readFile(path, "utf8");
    if (current !== before) throw new Error("Refusing to overwrite Logseq file because it changed during mutation.");
    await writeFile(path, after, "utf8");
  });
}

function blockWriteResult(graph: ResolvedGraph, path: string, before: string, after: string, dryRun: boolean) {
  return { graphRoot: graph.root, path, relativePath: relative(graph.root, path), dryRun, changed: before !== after, diff: { before, after } };
}

function markdownBlockLevel(line: string): number | undefined {
  const match = /^(\s*)-\s?/u.exec(line);
  if (!match) return undefined;
  const indent = match[1] ?? "";
  let spaces = 0;
  for (const char of indent) spaces += char === "\t" ? 2 : 1;
  return Math.floor(spaces / 2);
}

function splitLines(raw: string): string[] {
  return raw.replace(/\n$/u, "").split(/\r?\n/u);
}
function joinLines(lines: string[], trailingNewline: boolean): string { return `${lines.join("\n")}${trailingNewline ? "\n" : ""}`; }
function trimTrailingNewline(value: string): string { return value.replace(/\n$/u, ""); }
function flatten(blocks: DirectBlock[]): DirectBlock[] { return blocks.flatMap((block) => [block, ...flatten(block.children)]); }
