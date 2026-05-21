export interface LogseqBlockInput {
  text: string;
  children?: LogseqBlockInput[];
}

export function formatLogseqBlocks(blocks: Array<string | LogseqBlockInput>): string {
  if (blocks.length === 0) throw new Error("At least one block is required.");
  return `${blocks.map((block) => formatBlock(block, 0)).join("\n")}\n`;
}

export function appendBlockToContent(content: string, blocks: Array<string | LogseqBlockInput>): string {
  const formatted = formatLogseqBlocks(blocks);
  if (!content) return formatted;
  return `${content.replace(/\s*$/u, "\n")}${formatted}`;
}

function formatBlock(block: string | LogseqBlockInput, depth: number): string {
  const input = typeof block === "string" ? { text: block } : block;
  const text = input.text.trimEnd();
  if (!text.trim()) throw new Error("Block text must be non-empty.");
  const indent = "\t".repeat(depth);
  const lines = text.split(/\r?\n/u);
  const first = `${indent}- ${lines[0]}`;
  const continuations = lines.slice(1).map((line) => `${indent}  ${line}`);
  const children = (input.children ?? []).map((child) => formatBlock(child, depth + 1));
  return [first, ...continuations, ...children].join("\n");
}
