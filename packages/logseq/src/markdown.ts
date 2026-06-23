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


export function markdownDocumentToLogseqBlocks(markdown: string): LogseqBlockInput[] {
  const normalized = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const root: LogseqBlockInput[] = [];
  const stack: Array<{ level: number; block: LogseqBlockInput }> = [];
  let paragraph: string[] = [];
  let fence: string[] | undefined;

  const addBlock = (text: string, level: number) => {
    const trimmed = text.trimEnd();
    if (!trimmed.trim()) return;
    const block: LogseqBlockInput = { text: trimmed };
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack[stack.length - 1]?.block;
    if (parent) {
      parent.children ??= [];
      parent.children.push(block);
    } else {
      root.push(block);
    }
    stack.push({ level, block });
  };

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    addBlock(paragraph.join("\n"), stack.length ? stack[stack.length - 1].level + 1 : 1);
    paragraph = [];
  };

  for (const line of lines) {
    if (fence) {
      fence.push(line);
      if (/^\s*```/.test(line)) {
        addBlock(fence.join("\n"), stack.length ? stack[stack.length - 1].level + 1 : 1);
        fence = undefined;
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushParagraph();
      fence = [line];
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/u.exec(line);
    if (heading) {
      flushParagraph();
      addBlock(line.trimEnd(), heading[1].length);
      continue;
    }
    const list = /^(\s*)([-*+] |\d+\. |[-*+] \[[ xX]\] )(.+)$/u.exec(line);
    if (list) {
      flushParagraph();
      const level = stack.length ? stack[stack.length - 1].level + 1 + Math.floor(list[1].replace(/\t/g, "  ").length / 2) : 1;
      addBlock(line.trim(), level);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();
  if (fence) addBlock(fence.join("\n"), stack.length ? stack[stack.length - 1].level + 1 : 1);
  return root;
}
