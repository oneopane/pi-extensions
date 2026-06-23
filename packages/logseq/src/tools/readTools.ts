import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { findPageFile, suggestPageFiles, type PageFile } from "../filename";
import { resolveGraph } from "../graph";
import { journalDayFromTitle, listDirectJournals, listDirectPages, readDirectGraphConfig } from "../directGraphDiscovery";
import { getDirectPageBlocks, queryDirectAgenda, queryDirectBacklinks, queryDirectBlockBacklinks, queryDirectNamespaces, queryDirectPageRefs, queryDirectProperties, queryDirectTasks, searchDirectBlocks } from "../directGraphIndex";
import { journalFileName } from "../journal";
import { readLogseqMutations } from "../mutationAudit";
import { normalizeOptionalPageArg, normalizePageArg } from "../pageArgs";
import { searchGraph } from "../search";
import {
  AgendaQuerySchema,
  BlockBacklinksSchema,
  BlockSearchSchema,
  GraphRefSchema,
  JournalRefSchema,
  MutationQuerySchema,
  NamespaceQuerySchema,
  PageBlocksSchema,
  PageRefQuerySchema,
  PageRefSchema,
  PropertyQuerySchema,
  QueryLimitSchema,
  SearchSchema,
  type AgendaQueryInput,
  type BlockBacklinksInput,
  type BlockSearchInput,
  type GraphRefInput,
  type JournalRefInput,
  type MutationQueryInput,
  type NamespaceQueryInput,
  type PageBlocksInput,
  type PageRefInput,
  type PageRefQueryInput,
  type PropertyQueryInput,
  type QueryLimitInput,
  type SearchInput,
} from "../schemas";
import { formatList, textContent, truncateText } from "./format";

function blockQueryResponse(graphRoot: string, result: { query: string; matches: Array<{ filePath: string; lineStart: number; page: string; content: string }>; truncated: boolean }, extraDetails: Record<string, unknown> = {}) {
  const lines = result.matches.map((match) => `${match.filePath}:${match.lineStart}: [${match.page}] ${match.content.split(/\r?\n/u)[0]}`);
  const suffix = result.truncated ? "\n… [match limit reached]" : "";
  return { content: textContent(lines.length ? `${lines.join("\n")}${suffix}` : `No Logseq matches for: ${result.query}`), details: { graphRoot, ...extraDetails, ...result } };
}

type GenericToolResult = { content: ReturnType<typeof textContent>; details: Record<string, unknown> };

function pageNotFoundResponse(graphRoot: string, page: string, suggestions: PageFile[], extraDetails: Record<string, unknown> = {}): GenericToolResult {
  const suggestionText = suggestions.length > 0
    ? `Closest page matches:\n${suggestions.map((suggestion) => `- ${suggestion.title} (${suggestion.relativePath})`).join("\n")}`
    : "No close page-title matches found.";
  return {
    content: textContent(`Logseq page not found: ${page}\n${suggestionText}\nTry logseq_list_pages, logseq_query_namespaces, or logseq_search before retrying a guessed title.`),
    details: { graphRoot, page, found: false, suggestions, ...extraDetails },
  };
}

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
      const pageArg = normalizePageArg(input.page);
      const page = await findPageFile(graph, pageArg.page);
      if (!page) return pageNotFoundResponse(graph.root, pageArg.page, await suggestPageFiles(graph, pageArg.page), { input: pageArg, bounds: { maxChars: input.maxChars ?? null } });
      const raw = await readFile(page.path, "utf8");
      const maxChars = input.maxChars;
      const truncated = truncateText(raw, maxChars);
      return { content: textContent(`# ${page.title}\n\n${truncated.text}`), details: { graphRoot: graph.root, input: pageArg, page, bounds: { maxChars: maxChars ?? null }, truncated: truncated.truncated, omittedChars: truncated.omittedChars } };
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
      const pageArg = normalizePageArg(input.page);
      const pageBlocks = await getDirectPageBlocks(graph, pageArg.page);
      if (!pageBlocks) return pageNotFoundResponse(graph.root, pageArg.page, await suggestPageFiles(graph, pageArg.page), { input: pageArg, bounds: { maxChars: input.maxChars ?? null } });
      const maxChars = input.maxChars;
      const bounded = truncateText(JSON.stringify(pageBlocks.blocks, null, 2), maxChars);
      return { content: textContent(`# Blocks for ${pageBlocks.page}\n\n${bounded.text}`), details: { graphRoot: graph.root, input: pageArg, ...pageBlocks, bounds: { maxChars: maxChars ?? null }, truncated: bounded.truncated, omittedChars: bounded.omittedChars } };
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
    name: "logseq_query_tasks",
    label: "Logseq Task Query",
    description: "Query open Logseq task blocks.",
    promptSnippet: "Query open Logseq task blocks.",
    parameters: QueryLimitSchema,
    async execute(_id, params) {
      const input = params as QueryLimitInput;
      const graph = await resolveGraph(input);
      return blockQueryResponse(graph.root, await queryDirectTasks(graph, input.limit ?? 25));
    },
  });

  pi.registerTool({
    name: "logseq_query_agenda",
    label: "Logseq Agenda Query",
    description: "Query scheduled/deadline Logseq blocks.",
    promptSnippet: "Query scheduled/deadline Logseq blocks.",
    parameters: AgendaQuerySchema,
    async execute(_id, params) {
      const input = params as AgendaQueryInput;
      const graph = await resolveGraph(input);
      return blockQueryResponse(graph.root, await queryDirectAgenda(graph, input.date, input.limit ?? 25));
    },
  });

  pi.registerTool({
    name: "logseq_query_page_refs",
    label: "Logseq Page References",
    description: "Query blocks that reference a Logseq page.",
    promptSnippet: "Query blocks that reference a Logseq page.",
    parameters: PageRefQuerySchema,
    async execute(_id, params) {
      const input = params as PageRefQueryInput;
      const graph = await resolveGraph(input);
      const pageArg = normalizePageArg(input.page);
      return blockQueryResponse(graph.root, await queryDirectPageRefs(graph, pageArg.page, input.limit ?? 25), { input: pageArg });
    },
  });

  pi.registerTool({
    name: "logseq_query_backlinks",
    label: "Logseq Backlinks",
    description: "Query page backlinks in direct graph files.",
    promptSnippet: "Query page backlinks in direct graph files.",
    parameters: PageRefQuerySchema,
    async execute(_id, params) {
      const input = params as PageRefQueryInput;
      const graph = await resolveGraph(input);
      const pageArg = normalizePageArg(input.page);
      return blockQueryResponse(graph.root, await queryDirectBacklinks(graph, pageArg.page, input.limit ?? 25), { input: pageArg });
    },
  });

  pi.registerTool({
    name: "logseq_query_block_backlinks",
    label: "Logseq Block Backlinks",
    description: "Query blocks that reference a block UUID.",
    promptSnippet: "Query blocks that reference a block UUID.",
    parameters: BlockBacklinksSchema,
    async execute(_id, params) {
      const input = params as BlockBacklinksInput;
      const graph = await resolveGraph(input);
      return blockQueryResponse(graph.root, await queryDirectBlockBacklinks(graph, input.uuid, input.limit ?? 25));
    },
  });

  pi.registerTool({
    name: "logseq_query_properties",
    label: "Logseq Property Query",
    description: "Query blocks by Logseq property key and optional value.",
    promptSnippet: "Query blocks by Logseq property key and optional value.",
    parameters: PropertyQuerySchema,
    async execute(_id, params) {
      const input = params as PropertyQueryInput;
      const graph = await resolveGraph(input);
      return blockQueryResponse(graph.root, await queryDirectProperties(graph, input.key, input.value, input.limit ?? 25));
    },
  });

  pi.registerTool({
    name: "logseq_query_namespaces",
    label: "Logseq Namespaces",
    description: "List/query namespaced Logseq pages.",
    promptSnippet: "List/query namespaced Logseq pages.",
    parameters: NamespaceQuerySchema,
    async execute(_id, params) {
      const input = params as NamespaceQueryInput;
      const graph = await resolveGraph(input);
      const namespaceArg = normalizeOptionalPageArg(input.namespace, "namespace");
      const result = await queryDirectNamespaces(graph, namespaceArg?.page, input.limit ?? 100);
      return { content: textContent(formatList(result.matches, "No Logseq namespaces found.")), details: { graphRoot: graph.root, input: namespaceArg, ...result } };
    },
  });

  pi.registerTool({
    name: "logseq_query_mutations",
    label: "Logseq Mutation Audit",
    description: "Query Pi session provenance records for Logseq graph mutations.",
    promptSnippet: "Query Pi session provenance records for Logseq graph mutations.",
    parameters: MutationQuerySchema,
    async execute(_id, params) {
      const input = params as MutationQueryInput;
      const graph = await resolveGraph(input);
      const result = await readLogseqMutations(graph, { sessionFile: input.sessionFile, limit: input.limit ?? 25 });
      const lines = result.records.map((record) => `${record.timestamp} ${record.toolName} ${record.paths.join(", ")}${record.sessionFile ? ` (${record.sessionFile})` : ""}`);
      return { content: textContent(formatList(lines, "No Logseq mutation records found.")), details: { graphRoot: graph.root, ...result } };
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
      const requestedTitle = journalFileName(input.date).replace(/\.md$/u, "");
      const requestedDay = journalDayFromTitle(requestedTitle);
      const journal = (await listDirectJournals(graph)).find((entry) => entry.journalDay === requestedDay);
      if (!journal) throw new Error(`Logseq journal not found: ${input.date ?? "today"}`);
      const raw = await readFile(journal.absolutePath, "utf8");
      const truncated = truncateText(raw);
      return { content: textContent(`# Journal ${input.date ?? "today"}\n\n${truncated.text}`), details: { graphRoot: graph.root, journal, path: journal.absolutePath, truncated: truncated.truncated, omittedChars: truncated.omittedChars } };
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
