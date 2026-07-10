import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  createEnvLiteratureConfig,
  downloadLiteratureSource,
  formatLiteratureBibResult,
  formatLiteraturePaperResult,
  formatLiteratureReadResult,
  formatLiteratureSearchResult,
  formatLiteratureSourceResult,
  generateLiteratureBib,
  literatureReadNextSteps,
  literatureSearchNextSteps,
  literatureSourceNextSteps,
  lookupLiteraturePaper,
  readLiteraturePaper,
  searchLiterature,
} from "@oneopane/shared/literature-axi";
import { Type } from "typebox";

const SourceParam = Type.Union([
  Type.Literal("arxiv"),
  Type.Literal("semantic_scholar"),
  Type.Literal("openalex"),
  Type.Literal("crossref"),
]);
const SortParam = Type.Union([Type.Literal("relevance"), Type.Literal("date"), Type.Literal("citations")]);
const FieldParam = Type.Union([Type.Literal("title"), Type.Literal("abstract"), Type.Literal("authors")]);
const IdTypeParam = Type.Union([
  Type.Literal("doi"),
  Type.Literal("arxiv"),
  Type.Literal("semantic_scholar"),
  Type.Literal("openalex"),
  Type.Literal("crossref"),
]);
const ReadModeParam = Type.Union([
  Type.Literal("outline"),
  Type.Literal("sections"),
  Type.Literal("section"),
  Type.Literal("search"),
  Type.Literal("full"),
]);

const SourcesParam = Type.Optional(Type.Array(SourceParam, { description: "Metadata APIs to search. Default: arxiv, semantic_scholar, openalex, crossref." }));
const LimitParam = Type.Optional(Type.Number({ description: "Maximum de-duplicated papers to return. Clamped to 1-25; default 10." }));
const YearParam = Type.Optional(Type.Number({ description: "Four-digit publication year bound." }));
const FullParam = Type.Optional(Type.Boolean({ description: "Increase abstract preview/detail budget. Output remains bounded." }));
const MaxAbstractCharsParam = Type.Optional(Type.Number({ description: "Maximum abstract characters in formatted output." }));

type LiteratureSearchToolParams = {
  query: string;
  sources?: Array<"arxiv" | "semantic_scholar" | "openalex" | "crossref">;
  yearFrom?: number;
  yearTo?: number;
  fields?: Array<"title" | "abstract" | "authors">;
  limit?: number;
  sort?: "relevance" | "date" | "citations";
  full?: boolean;
  maxAbstractChars?: number;
  timeoutMs?: number;
};

type LiteraturePaperToolParams = {
  id: string;
  idType?: "doi" | "arxiv" | "semantic_scholar" | "openalex" | "crossref";
  full?: boolean;
  maxAbstractChars?: number;
  timeoutMs?: number;
};

type LiteratureReadToolParams = {
  id: string;
  idType?: "doi" | "arxiv" | "semantic_scholar" | "openalex" | "crossref";
  mode?: "outline" | "sections" | "section" | "search" | "full";
  heading?: string;
  query?: string;
  maxChars?: number;
  timeoutMs?: number;
};

type LiteratureSourceToolParams = {
  id: string;
  idType?: "doi" | "arxiv" | "semantic_scholar" | "openalex" | "crossref";
  extract?: boolean;
  maxBytes?: number;
  maxFiles?: number;
  timeoutMs?: number;
};

type LiteratureBibToolParams = {
  id?: string;
  ids?: string[];
  idType?: "doi" | "arxiv" | "semantic_scholar" | "openalex" | "crossref";
  timeoutMs?: number;
  write?: boolean;
  refPath?: string;
  configPath?: string;
};

function ok(text: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text }], details };
}

export default function registerLiteratureAxi(pi: ExtensionAPI) {
  pi.registerTool({
    name: "literature_search",
    label: "Literature AXI: Search",
    description: "Search scholarly metadata across arXiv, Semantic Scholar, OpenAlex, and Crossref with bounded, de-duplicated results.",
    promptSnippet: "Use literature_search for scholarly paper discovery before falling back to generic web search. Google Scholar is not scraped directly.",
    promptGuidelines: [
      "Read-only scholarly metadata search across arXiv, Semantic Scholar, OpenAlex, and Crossref.",
      "Use sources, yearFrom/yearTo, fields, sort, and limit to narrow results; output is compact and bounded by default.",
      "Semantic Scholar API keys and OpenAlex/Crossref mailto can be configured with PI_LITERATURE_AXI_* environment variables for better etiquette/rate limits.",
      "Do not use this for Google Scholar scraping; add only compliant configured providers if needed later.",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "Scholarly search query." }),
      sources: SourcesParam,
      yearFrom: YearParam,
      yearTo: YearParam,
      fields: Type.Optional(Type.Array(FieldParam, { description: "Fields to target when a provider supports it. Default searches broad bibliographic metadata." })),
      limit: LimitParam,
      sort: Type.Optional(SortParam),
      full: FullParam,
      maxAbstractChars: MaxAbstractCharsParam,
      timeoutMs: Type.Optional(Type.Number({ description: "Per-request timeout in milliseconds." })),
    }),
    execute: async (_id: string, p: LiteratureSearchToolParams, signal?: AbortSignal) => {
      const result = await searchLiterature({ ...createEnvLiteratureConfig(), ...p, signal });
      return ok(formatLiteratureSearchResult(result, literatureSearchNextSteps(result), { full: p.full, maxAbstractChars: p.maxAbstractChars }), { ...result });
    },
  });

  pi.registerTool({
    name: "literature_paper",
    label: "Literature AXI: Paper",
    description: "Fetch and merge scholarly paper metadata by DOI, arXiv ID, Semantic Scholar paperId, OpenAlex work ID, or Crossref DOI.",
    promptSnippet: "Use literature_paper after literature_search when you need a fuller abstract, identifiers, or merged metadata for one paper.",
    promptGuidelines: [
      "Read-only single-paper metadata lookup; supported idType values are doi, arxiv, semantic_scholar, openalex, and crossref.",
      "For DOI lookups, metadata is merged from Semantic Scholar, OpenAlex, and Crossref when available.",
      "Use full=true or maxAbstractChars when a longer abstract is needed; output remains bounded.",
    ],
    parameters: Type.Object({
      id: Type.String({ description: "DOI, arXiv ID, Semantic Scholar paperId, OpenAlex work ID, or Crossref DOI." }),
      idType: Type.Optional(IdTypeParam),
      full: FullParam,
      maxAbstractChars: MaxAbstractCharsParam,
      timeoutMs: Type.Optional(Type.Number({ description: "Per-request timeout in milliseconds." })),
    }),
    execute: async (_id: string, p: LiteraturePaperToolParams, signal?: AbortSignal) => {
      const result = await lookupLiteraturePaper({ ...createEnvLiteratureConfig(), ...p, signal });
      return ok(formatLiteraturePaperResult(result, [], { full: p.full, maxAbstractChars: p.maxAbstractChars }), { ...result });
    },
  });

  pi.registerTool({
    name: "literature_read",
    label: "Literature AXI: Read",
    description: "Read arXiv papers through official arXiv HTML with ar5iv fallback, returning bounded outlines, sections, full text, or search matches.",
    promptSnippet: "Use literature_read for arXiv paper reading. Start with mode=sections, then fetch a specific section or search within the paper.",
    promptGuidelines: [
      "HTML-first arXiv reader: tries arxiv.org/html/{id}, then ar5iv.labs.arxiv.org/html/{id}.",
      "Supported modes: outline, sections, section, search, and full. Prefer sections before section/full reads.",
      "This is arXiv-only for now; pass idType:'arxiv'. Output is bounded with maxChars for section/full modes.",
      "Math, tables, and figures are converted to best-effort text; use literature_source if exact TeX is needed.",
    ],
    parameters: Type.Object({
      id: Type.String({ description: "arXiv ID, such as 1706.03762 or math/0309136." }),
      idType: Type.Optional(IdTypeParam),
      mode: Type.Optional(ReadModeParam),
      heading: Type.Optional(Type.String({ description: "Required for mode=section. Matches section headings fuzzily." })),
      query: Type.Optional(Type.String({ description: "Required for mode=search." })),
      maxChars: Type.Optional(Type.Number({ description: "Maximum content characters for section/full modes. Clamped to bounded limits." })),
      timeoutMs: Type.Optional(Type.Number({ description: "Per-request timeout in milliseconds." })),
    }),
    execute: async (_id: string, p: LiteratureReadToolParams, signal?: AbortSignal) => {
      const result = await readLiteraturePaper({ ...createEnvLiteratureConfig(), ...p, signal });
      return ok(formatLiteratureReadResult(result, literatureReadNextSteps(result)), { ...result });
    },
  });

  pi.registerTool({
    name: "literature_bib",
    label: "Literature AXI: BibTeX",
    description: "Generate bounded BibTeX entries from literature metadata and optionally insert non-duplicates into a project refs.bib sorted by first-author surname.",
    promptSnippet: "Use literature_bib when the user needs BibTeX for refs.bib. Set write:true only after explicit user intent to mutate refs.bib.",
    promptGuidelines: [
      "Generates BibTeX from metadata fetched through literature_paper providers.",
      "Use id for one paper or ids for a small batch. arXiv entries use @misc when no DOI is available; DOI-backed entries use @article.",
      "By default this is read-only. write:true may mutate only an existing root refs.bib or a project-local path configured in .literature-axi.json as { refsBibPath } / explicitly passed as refPath.",
      "Before writing, the tool checks for likely duplicate key, DOI, eprint, or title collisions and skips colliding entries; resulting entries are sorted by first author surname.",
    ],
    parameters: Type.Object({
      id: Type.Optional(Type.String({ description: "Single DOI, arXiv ID, Semantic Scholar paperId, OpenAlex work ID, or Crossref DOI." })),
      ids: Type.Optional(Type.Array(Type.String(), { description: "Multiple paper identifiers." })),
      idType: Type.Optional(IdTypeParam),
      timeoutMs: Type.Optional(Type.Number({ description: "Per-request timeout in milliseconds." })),
      write: Type.Optional(Type.Boolean({ description: "Append/insert generated entries into the configured refs.bib. Defaults to false." })),
      refPath: Type.Optional(Type.String({ description: "Safe project-relative refs.bib path. If omitted, uses root refs.bib or .literature-axi.json refsBibPath." })),
      configPath: Type.Optional(Type.String({ description: "Safe project-relative config path. Defaults to .literature-axi.json." })),
    }),
    execute: async (_id: string, p: LiteratureBibToolParams, signal?: AbortSignal) => {
      const result = await generateLiteratureBib({ ...createEnvLiteratureConfig(), ...p, signal });
      return ok(formatLiteratureBibResult(result), { ...result });
    },
  });

  pi.registerTool({
    name: "literature_source",
    label: "Literature AXI: Source",
    description: "Download arXiv source into a fresh /tmp/pi-literature-axi directory and safely extract it when possible for direct file inspection.",
    promptSnippet: "Use literature_source when arXiv HTML is insufficient and the agent needs TeX/BibTeX source files. It writes only to a fresh /tmp directory.",
    promptGuidelines: [
      "arXiv-only source downloader. It fetches https://arxiv.org/e-print/{id} and writes to a fresh /tmp/pi-literature-axi directory.",
      "Extraction is guarded: path traversal and link entries are rejected before extraction; no TeX or scripts are executed.",
      "Use maxBytes and maxFiles for tighter bounds. The result lists absolute paths suitable for read().",
      "Prefer literature_read first; use source files for exact equations, references, appendices, or conversion failures.",
    ],
    parameters: Type.Object({
      id: Type.String({ description: "arXiv ID, such as 1706.03762 or math/0309136." }),
      idType: Type.Optional(IdTypeParam),
      extract: Type.Optional(Type.Boolean({ description: "Extract source archive after download. Defaults to true." })),
      maxBytes: Type.Optional(Type.Number({ description: "Maximum source archive bytes to download. Defaults to 25MB; clamped." })),
      maxFiles: Type.Optional(Type.Number({ description: "Maximum extracted files to list. Defaults to 80; clamped." })),
      timeoutMs: Type.Optional(Type.Number({ description: "Per-request timeout in milliseconds." })),
    }),
    execute: async (_id: string, p: LiteratureSourceToolParams, signal?: AbortSignal) => {
      const result = await downloadLiteratureSource({ ...createEnvLiteratureConfig(), ...p, signal });
      return ok(formatLiteratureSourceResult(result, literatureSourceNextSteps(result)), { ...result });
    },
  });
}
