import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { withFileQueue } from "../fileQueue";
import { readDirectGraphConfig } from "../directGraphDiscovery";
import { findPageFile, titleToPageFileName } from "../filename";
import { resolveGraph } from "../graph";
import { journalFileName } from "../journal";
import { insertChildBlock, insertSiblingBlock, updateBlockByUuid } from "../blockWrites";
import { appendBlockToContent, formatLogseqBlocks, type LogseqBlockInput } from "../markdown";
import { safeJoinForCreate } from "../paths";
import {
  AppendToJournalSchema,
  AppendToPageSchema,
  CreatePageSchema,
  InsertChildBlockSchema,
  InsertSiblingBlockSchema,
  RenamePageSchema,
  UpdateBlockSchema,
  type AppendToJournalInput,
  type AppendToPageInput,
  type BlockInput,
  type CreatePageInput,
  type InsertChildBlockInput,
  type InsertSiblingBlockInput,
  type RenamePageInput,
  type UpdateBlockInput,
} from "../schemas";
import { textContent } from "./format";

export function registerWriteTools(pi: ExtensionAPI) {
  pi.registerTool({
    name: "logseq_create_page",
    label: "Logseq Create Page",
    description: "Create a new Logseq page Markdown file under pages/.",
    promptSnippet: "Create a new Logseq page Markdown file under pages/.",
    promptGuidelines: ["Use logseq_create_page only for new pages; use logseq_append_to_page to add blocks."],
    parameters: CreatePageSchema,
    async execute(_id, params) {
      const input = params as CreatePageInput;
      const graph = await resolveGraph(input);
      const existing = await findPageFile(graph, input.page);
      if (existing) throw new Error(`Logseq page already exists: ${input.page}`);
      const fileName = titleToPageFileName(input.page, ".md", await writeFileNameFormat(graph));
      const path = await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun });
      const content = normalizeInitialContent(input.content ?? "");
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          if (await exists(path)) throw new Error(`Logseq page already exists: ${input.page}`);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, content, "utf8");
        });
      }
      return { content: textContent(`${input.dryRun ? "Would create" : "Created"} Logseq page ${input.page} at ${relative(graph.root, path)}`), details: { graphRoot: graph.root, path, fileName, dryRun: Boolean(input.dryRun) } };
    },
  });

  pi.registerTool({
    name: "logseq_append_to_page",
    label: "Logseq Append Page",
    description: "Append Logseq blocks to an existing page, optionally creating it under pages/.",
    promptSnippet: "Append Logseq blocks to an existing page, optionally creating it under pages/.",
    parameters: AppendToPageSchema,
    async execute(_id, params) {
      const input = params as AppendToPageInput;
      const graph = await resolveGraph(input);
      const existing = await findPageFile(graph, input.page);
      if (!existing && !input.createIfMissing) throw new Error(`Logseq page not found: ${input.page}`);
      const fileName = titleToPageFileName(input.page, ".md", await writeFileNameFormat(graph));
      const path = existing?.path ?? (await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun }));
      const appended = formatLogseqBlocks(toMarkdownBlocks(input.blocks));
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          const before = await readFile(path, "utf8").catch(() => "");
          await writeFile(path, appendBlockToContent(before, toMarkdownBlocks(input.blocks)), "utf8");
        });
      }
      return { content: textContent(`${input.dryRun ? "Would append" : "Appended"} ${input.blocks.length} block(s) to ${relative(graph.root, path)}`), details: { graphRoot: graph.root, path, appended, dryRun: Boolean(input.dryRun) } };
    },
  });

  pi.registerTool({
    name: "logseq_rename_page",
    label: "Logseq Rename Page",
    description: "Rename a Logseq page file under pages/ without updating backlinks.",
    promptSnippet: "Rename a Logseq page file under pages/.",
    promptGuidelines: ["This renames the page file and optional leading title:: property only; it does not rewrite backlinks/references."],
    parameters: RenamePageSchema,
    async execute(_id, params) {
      const input = params as RenamePageInput;
      const graph = await resolveGraph(input);
      if (input.fromPage.trim() === input.toPage.trim()) throw new Error("New page title must differ from existing page title.");
      const source = await findPageFile(graph, input.fromPage);
      if (!source) throw new Error(`Logseq page not found: ${input.fromPage}`);
      const existingTarget = await findPageFile(graph, input.toPage);
      if (existingTarget) throw new Error(`Target Logseq page already exists: ${input.toPage}`);
      const fileName = titleToPageFileName(input.toPage, source.extension, await writeFileNameFormat(graph));
      const targetPath = await safeJoinForCreate(graph, `pages/${fileName}`, { createParent: !input.dryRun });
      if (await exists(targetPath)) throw new Error(`Target Logseq page file already exists: ${relative(graph.root, targetPath)}`);
      const originalContent = await readFile(source.path, "utf8");
      const nextContent = input.updateTitleProperty === false ? originalContent : replaceLeadingTitleProperty(originalContent, input.toPage);
      if (!input.dryRun) {
        await withFileQueue(source.path, async () => {
          await mkdir(dirname(targetPath), { recursive: true });
          await rename(source.path, targetPath);
          if (nextContent !== originalContent) await writeFile(targetPath, nextContent, "utf8");
        });
      }
      return {
        content: textContent(`${input.dryRun ? "Would rename" : "Renamed"} Logseq page ${input.fromPage} to ${input.toPage}`),
        details: { graphRoot: graph.root, fromPath: source.path, toPath: targetPath, fileName, titlePropertyUpdated: nextContent !== originalContent, dryRun: Boolean(input.dryRun) },
      };
    },
  });

  pi.registerTool({
    name: "logseq_update_block",
    label: "Logseq Update Block",
    description: "Update a Markdown Logseq block by UUID with dry-run before/after output.",
    promptSnippet: "Update a Markdown Logseq block by UUID.",
    parameters: UpdateBlockSchema,
    async execute(_id, params) {
      const input = params as UpdateBlockInput;
      const graph = await resolveGraph(input);
      const details = await updateBlockByUuid(graph, input.uuid, input.text, Boolean(input.dryRun));
      return { content: textContent(`${input.dryRun ? "Would update" : "Updated"} Logseq block ${input.uuid} in ${details.relativePath}`), details };
    },
  });

  pi.registerTool({
    name: "logseq_insert_child_block",
    label: "Logseq Insert Child Block",
    description: "Insert a child Markdown Logseq block under a parent UUID with dry-run before/after output.",
    promptSnippet: "Insert a child Markdown Logseq block under a parent UUID.",
    parameters: InsertChildBlockSchema,
    async execute(_id, params) {
      const input = params as InsertChildBlockInput;
      const graph = await resolveGraph(input);
      const details = await insertChildBlock(graph, input.parentUuid, input.text, Boolean(input.dryRun));
      return { content: textContent(`${input.dryRun ? "Would insert" : "Inserted"} child block under ${input.parentUuid} in ${details.relativePath}`), details };
    },
  });

  pi.registerTool({
    name: "logseq_insert_sibling_block",
    label: "Logseq Insert Sibling Block",
    description: "Insert a sibling Markdown Logseq block before or after a UUID with dry-run before/after output.",
    promptSnippet: "Insert a sibling Markdown Logseq block before or after a UUID.",
    parameters: InsertSiblingBlockSchema,
    async execute(_id, params) {
      const input = params as InsertSiblingBlockInput;
      const graph = await resolveGraph(input);
      const details = await insertSiblingBlock(graph, input.siblingUuid, input.text, input.position ?? "after", Boolean(input.dryRun));
      return { content: textContent(`${input.dryRun ? "Would insert" : "Inserted"} sibling block ${input.position ?? "after"} ${input.siblingUuid} in ${details.relativePath}`), details };
    },
  });

  pi.registerTool({
    name: "logseq_append_to_journal",
    label: "Logseq Append Journal",
    description: "Append Logseq blocks to a journal Markdown file under journals/.",
    promptSnippet: "Append Logseq blocks to a journal Markdown file under journals/.",
    parameters: AppendToJournalSchema,
    async execute(_id, params) {
      const input = params as AppendToJournalInput;
      const graph = await resolveGraph(input);
      const fileName = journalFileName(input.date);
      const path = await safeJoinForCreate(graph, `journals/${fileName}`, { createParent: !input.dryRun });
      const appended = formatLogseqBlocks(toMarkdownBlocks(input.blocks));
      if (!input.dryRun) {
        await withFileQueue(path, async () => {
          const before = await readFile(path, "utf8").catch(() => "");
          await writeFile(path, appendBlockToContent(before, toMarkdownBlocks(input.blocks)), "utf8");
        });
      }
      return { content: textContent(`${input.dryRun ? "Would append" : "Appended"} ${input.blocks.length} block(s) to ${relative(graph.root, path)}`), details: { graphRoot: graph.root, path, appended, dryRun: Boolean(input.dryRun) } };
    },
  });
}

async function writeFileNameFormat(graph: Awaited<ReturnType<typeof resolveGraph>>) {
  const config = await readDirectGraphConfig(graph);
  return config.fileNameFormatExplicit ? config.fileNameFormat : "triple-lowbar";
}

function normalizeInitialContent(content: string): string {
  if (!content) return "";
  return content.endsWith("\n") ? content : `${content}\n`;
}

function replaceLeadingTitleProperty(content: string, title: string): string {
  const lines = content.split(/\r?\n/u);
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  for (let index = 0; index < Math.min(lines.length, 20); index += 1) {
    if (!/^\s*title::/iu.test(lines[index])) continue;
    lines[index] = lines[index].replace(/^(\s*title::\s*).*/iu, `$1${title}`);
    return lines.join(newline);
  }
  return content;
}

async function exists(path: string): Promise<boolean> {
  return Boolean(await stat(path).catch(() => undefined));
}

function toMarkdownBlocks(blocks: BlockInput[]): Array<string | LogseqBlockInput> {
  return blocks as Array<string | LogseqBlockInput>;
}
