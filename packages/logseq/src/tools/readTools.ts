import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { findPageFile } from "../filename";
import { resolveGraph } from "../graph";
import { listDirectJournals, listDirectPages, readDirectGraphConfig } from "../directGraphDiscovery";
import { getDirectPageBlocks, searchDirectBlocks } from "../directGraphIndex";
import { journalPath } from "../journal";
import { searchGraph } from "../search";
import {
  BlockSearchSchema,
  GraphRefSchema,
  JournalRefSchema,
  PageBlocksSchema,
  PageRefSchema,
  SearchSchema,
  type BlockSearchInput,
  type GraphRefInput,
  type JournalRefInput,
  type PageBlocksInput,
  type PageRefInput,
  type SearchInput,
} from "../schemas";
import { formatList, textContent, truncateText } from "./format";

export function registerReadTools(pi: ExtensionAPI) {
  pi.registerTool({
    name: "logseq_graph_info",
    label: "Logseq Graph Info",
    description: "Resolve and describe a local Logseq graph root.",
    promptSnippet: "Resolve and describe a local Logseq graph root.",
    promptGuidelines: ["Use logseq_graph_info before Logseq file operations when graphRoot is ambiguous."],
    parameters: GraphRefSchema,
    async execute(_id, params) {
      const graph = await resolveGraph(params as GraphRefInput);
      const config = await readDirectGraphConfig(graph);
      const [pages, journals] = await Promise.all([listDirectPages(graph, config), listDirectJournals(graph, config)]);
      return {
        content: textContent(`Logseq graph: ${graph.root}\nPages: ${graph.pagesDir} (${pages.length})\nJournals: ${graph.journalsDir} (${journals.length})\nFile naming: ${config.fileNameFormat}`),
        details: { graph, config, counts: { pages: pages.length, journals: journals.length } },
      };
    },
  });

  pi.registerTool({
    name: "logseq_list_pages",
    label: "Logseq Pages",
    description: "List pages in a local Logseq graph.",
    promptSnippet: "List pages in a local Logseq graph.",
    parameters: GraphRefSchema,
    async execute(_id, params) {
      const graph = await resolveGraph(params as GraphRefInput);
      const pages = await listDirectPages(graph);
      return { content: textContent(formatList(pages.map((page) => page.title), "No Logseq pages found.")), details: { graphRoot: graph.root, pages } };
    },
  });

  pi.registerTool({
    name: "logseq_list_journals",
    label: "Logseq Journals",
    description: "List journal pages in a local Logseq graph.",
    promptSnippet: "List journal pages in a local Logseq graph.",
    parameters: GraphRefSchema,
    async execute(_id, params) {
      const graph = await resolveGraph(params as GraphRefInput);
      const journals = await listDirectJournals(graph);
      const lines = journals.map((journal) => `${journal.title}${journal.journalDay ? ` (${journal.journalDay})` : ""}`);
      return { content: textContent(formatList(lines, "No Logseq journals found.")), details: { graphRoot: graph.root, journals } };
    },
  });

  pi.registerTool({
    name: "logseq_read_page",
    label: "Logseq Read Page",
    description: "Read a Logseq page by title from graph Markdown/Org files.",
    promptSnippet: "Read a Logseq page by title from graph Markdown/Org files.",
    parameters: PageRefSchema,
    async execute(_id, params) {
      const input = params as PageRefInput;
      const graph = await resolveGraph(input);
      const page = await findPageFile(graph, input.page);
      if (!page) throw new Error(`Logseq page not found: ${input.page}`);
      const raw = await readFile(page.path, "utf8");
      const truncated = truncateText(raw);
      return { content: textContent(`# ${page.title}\n\n${truncated.text}`), details: { graphRoot: graph.root, page, truncated: truncated.truncated, omittedChars: truncated.omittedChars } };
    },
  });

  pi.registerTool({
    name: "logseq_get_page_blocks",
    label: "Logseq Page Blocks",
    description: "Parse a Logseq page into a direct block tree.",
    promptSnippet: "Parse a Logseq page into a direct block tree.",
    parameters: PageBlocksSchema,
    async execute(_id, params) {
      const input = params as PageBlocksInput;
      const graph = await resolveGraph(input);
      const pageBlocks = await getDirectPageBlocks(graph, input.page);
      if (!pageBlocks) throw new Error(`Logseq page not found: ${input.page}`);
      const bounded = truncateText(JSON.stringify(pageBlocks.blocks, null, 2));
      return { content: textContent(`# Blocks for ${pageBlocks.page}\n\n${bounded.text}`), details: { graphRoot: graph.root, ...pageBlocks, truncated: bounded.truncated, omittedChars: bounded.omittedChars } };
    },
  });

  pi.registerTool({
    name: "logseq_search_blocks",
    label: "Logseq Block Search",
    description: "Search parsed Logseq blocks with bounded output.",
    promptSnippet: "Search parsed Logseq blocks with bounded output.",
    parameters: BlockSearchSchema,
    async execute(_id, params) {
      const input = params as BlockSearchInput;
      const graph = await resolveGraph(input);
      const result = await searchDirectBlocks(graph, input.query, input.limit ?? 25);
      const lines = result.matches.map((match) => `${match.filePath}:${match.lineStart}: [${match.page}] ${match.content.split(/\r?\n/u)[0]}`);
      const suffix = result.truncated ? "\n… [match limit reached]" : "";
      return { content: textContent(lines.length ? `${lines.join("\n")}${suffix}` : `No Logseq block matches for: ${result.query}`), details: { graphRoot: graph.root, ...result } };
    },
  });

  pi.registerTool({
    name: "logseq_read_journal",
    label: "Logseq Read Journal",
    description: "Read a Logseq journal file by date from graph Markdown files.",
    promptSnippet: "Read a Logseq journal file by date from graph Markdown files.",
    parameters: JournalRefSchema,
    async execute(_id, params) {
      const input = params as JournalRefInput;
      const graph = await resolveGraph(input);
      const path = journalPath(graph, input.date);
      const raw = await readFile(path, "utf8").catch(() => {
        throw new Error(`Logseq journal not found: ${input.date ?? "today"}`);
      });
      const truncated = truncateText(raw);
      return { content: textContent(`# Journal ${input.date ?? "today"}\n\n${truncated.text}`), details: { graphRoot: graph.root, path, truncated: truncated.truncated, omittedChars: truncated.omittedChars } };
    },
  });

  pi.registerTool({
    name: "logseq_search",
    label: "Logseq Search",
    description: "Search Logseq page and journal Markdown/Org files with bounded output.",
    promptSnippet: "Search Logseq page and journal Markdown/Org files with bounded output.",
    parameters: SearchSchema,
    async execute(_id, params) {
      const input = params as SearchInput;
      const graph = await resolveGraph(input);
      const result = await searchGraph(graph, input.query, input.limit ?? 25);
      const lines = result.matches.map((match) => `${match.path}:${match.line}: ${match.preview}`);
      const suffix = result.truncated ? "\n… [match limit reached]" : "";
      return { content: textContent(lines.length ? `${lines.join("\n")}${suffix}` : `No Logseq matches for: ${result.query}`), details: { graphRoot: graph.root, ...result } };
    },
  });
}
