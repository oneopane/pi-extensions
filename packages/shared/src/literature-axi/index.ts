import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { clipOneLinePreview, formatNextSteps, quoteCell, truncateText } from "../axi/index.js";

const execFileAsync = promisify(execFile);

export type LiteratureSource = "arxiv" | "semantic_scholar" | "openalex" | "crossref";
export type LiteratureSort = "relevance" | "date" | "citations";
export type LiteratureField = "title" | "abstract" | "authors";
export type LiteratureIdType = "doi" | "arxiv" | "semantic_scholar" | "openalex" | "crossref";
export type LiteratureReadMode = "outline" | "sections" | "section" | "search" | "full";
export type LiteratureHtmlSource = "arxiv_html" | "ar5iv";

export interface LiteratureIds {
  doi?: string;
  arxiv?: string;
  semanticScholar?: string;
  openAlex?: string;
  crossref?: string;
}

export interface LiteraturePaperSummary {
  title: string;
  authors: string[];
  year?: number;
  publishedDate?: string;
  venue?: string;
  url?: string;
  pdfUrl?: string;
  abstract?: string;
  citationCount?: number;
  referenceCount?: number;
  openAccess?: boolean;
  ids: LiteratureIds;
  sources: LiteratureSource[];
}

export type LiteratureFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface LiteratureSourceConfig {
  semanticScholarApiKey?: string;
  openAlexMailto?: string;
  crossrefMailto?: string;
  userAgent?: string;
}

export interface LiteratureSearchParams extends LiteratureSourceConfig {
  query: string;
  sources?: LiteratureSource[];
  yearFrom?: number;
  yearTo?: number;
  fields?: LiteratureField[];
  limit?: number;
  sort?: LiteratureSort;
  full?: boolean;
  maxAbstractChars?: number;
  timeoutMs?: number;
  fetcher?: LiteratureFetch;
  signal?: AbortSignal;
}

export interface LiteraturePaperParams extends LiteratureSourceConfig {
  id: string;
  idType?: LiteratureIdType;
  full?: boolean;
  maxAbstractChars?: number;
  timeoutMs?: number;
  fetcher?: LiteratureFetch;
  signal?: AbortSignal;
}

export interface LiteratureReadParams extends LiteratureSourceConfig {
  id: string;
  idType?: LiteratureIdType;
  mode?: LiteratureReadMode;
  heading?: string;
  query?: string;
  maxChars?: number;
  timeoutMs?: number;
  fetcher?: LiteratureFetch;
  signal?: AbortSignal;
}

export interface LiteratureSourceParams extends LiteratureSourceConfig {
  id: string;
  idType?: LiteratureIdType;
  extract?: boolean;
  maxBytes?: number;
  maxFiles?: number;
  timeoutMs?: number;
  tempRoot?: string;
  fetcher?: LiteratureFetch;
  signal?: AbortSignal;
}

export interface LiteratureBibParams extends LiteratureSourceConfig {
  id?: string;
  ids?: string[];
  idType?: LiteratureIdType;
  timeoutMs?: number;
  write?: boolean;
  refPath?: string;
  configPath?: string;
  cwd?: string;
  fetcher?: LiteratureFetch;
  signal?: AbortSignal;
}

export interface LiteratureSearchResult {
  kind: "literature_search";
  query: string;
  sources: LiteratureSource[];
  total: number;
  sourceTotals: Partial<Record<LiteratureSource, number>>;
  items: LiteraturePaperSummary[];
  truncated: boolean;
  warnings: string[];
}

export interface LiteraturePaperResult {
  kind: "literature_paper";
  id: string;
  idType: LiteratureIdType;
  found: boolean;
  paper?: LiteraturePaperSummary;
  warnings: string[];
}

export interface LiteratureReadSection {
  index: number;
  level: number;
  heading: string;
  chars: number;
  preview: string;
  text?: string;
}

export interface LiteratureReadMatch {
  section: string;
  preview: string;
}

export interface LiteratureReadResult {
  kind: "literature_read";
  id: string;
  idType: LiteratureIdType;
  arxivId: string;
  mode: LiteratureReadMode;
  source: LiteratureHtmlSource;
  url: string;
  title?: string;
  chars: number;
  text?: string;
  sections?: LiteratureReadSection[];
  matches?: LiteratureReadMatch[];
  truncated: boolean;
  warnings: string[];
}

export interface LiteratureSourceFile {
  path: string;
  relativePath: string;
  size: number;
  type: string;
}

export interface LiteratureSourceResult {
  kind: "literature_source";
  id: string;
  idType: LiteratureIdType;
  arxivId: string;
  sourceUrl: string;
  archivePath: string;
  archiveBytes: number;
  byteTruncated: boolean;
  extract: boolean;
  extractedDir?: string;
  files: LiteratureSourceFile[];
  filesTruncated: boolean;
  warnings: string[];
}

export interface LiteratureBibEntry {
  id: string;
  idType: LiteratureIdType;
  key: string;
  bibtex: string;
  found: boolean;
}

export interface LiteratureBibResult {
  kind: "literature_bib";
  entries: LiteratureBibEntry[];
  warnings: string[];
  write?: {
    requested: boolean;
    path?: string;
    written: boolean;
    inserted: number;
    skipped: number;
    reason?: string;
  };
}

interface SourceSearchResult {
  source: LiteratureSource;
  total: number;
  items: LiteraturePaperSummary[];
  truncated: boolean;
  warnings: string[];
}

interface LiteratureRequestContext extends LiteratureSourceConfig {
  fetcher: LiteratureFetch;
  signal?: AbortSignal;
  timeoutMs: number;
}

const DEFAULT_SOURCES: LiteratureSource[] = ["arxiv", "semantic_scholar", "openalex", "crossref"];
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_SEARCH_ABSTRACT_CHARS = 260;
const DEFAULT_PAPER_ABSTRACT_CHARS = 2_000;
const DEFAULT_READ_CHARS = 12_000;
const DEFAULT_SOURCE_MAX_BYTES = 25_000_000;
const MAX_READ_CHARS = 200_000;
const MAX_ABSTRACT_CHARS = 20_000;
const MAX_SOURCE_BYTES = 100_000_000;
const DEFAULT_SOURCE_MAX_FILES = 80;
const MAX_SOURCE_MAX_FILES = 300;
const MAX_TAR_ENTRIES = 2_000;

const SEMANTIC_FIELDS = [
  "paperId",
  "title",
  "abstract",
  "authors",
  "year",
  "venue",
  "url",
  "externalIds",
  "citationCount",
  "referenceCount",
  "publicationDate",
  "publicationTypes",
  "isOpenAccess",
  "openAccessPdf",
].join(",");

function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value ?? fallback)));
}

function normalizeYear(value: number | undefined): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const year = Math.trunc(value ?? 0);
  return year >= 1000 && year <= 9999 ? year : undefined;
}

function normalizeWhitespace(value: string | undefined): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (all, entity: string) => {
    const e = entity.toLowerCase();
    if (e.startsWith("#x")) {
      const code = Number.parseInt(e.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    if (e.startsWith("#")) {
      const code = Number.parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return named[e] ?? all;
  });
}

function stripMarkup(value: string | undefined): string | undefined {
  const cleaned = normalizeWhitespace(decodeEntities(String(value ?? "").replace(/<[^>]+>/g, " ")));
  return cleaned || undefined;
}

function normalizeDoi(raw: string | undefined): string | undefined {
  const value = normalizeWhitespace(raw)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:/i, "")
    .trim()
    .replace(/[).,;]+$/, "")
    .toLowerCase();
  return /^10\.\S+\/\S+/.test(value) ? value : undefined;
}

function normalizeArxivId(raw: string | undefined): string | undefined {
  let value = normalizeWhitespace(raw)
    .replace(/^arxiv:/i, "")
    .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, "")
    .replace(/^https?:\/\/export\.arxiv\.org\/abs\//i, "")
    .replace(/\.pdf$/i, "")
    .replace(/[?#].*$/, "")
    .replace(/[).,;]+$/, "");
  const doiStyle = /arxiv\.([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Z]{2})?\/[0-9]{7}(?:v\d+)?)/i.exec(value);
  if (doiStyle) value = doiStyle[1];
  value = value.replace(/v\d+$/i, "");
  return /^(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})$/i.test(value) ? value : undefined;
}

function normalizeOpenAlexId(raw: string | undefined): string | undefined {
  const value = normalizeWhitespace(raw);
  const match = /(W\d+)/i.exec(value);
  return match ? match[1].toUpperCase() : undefined;
}

function inferIdType(id: string): LiteratureIdType {
  if (normalizeDoi(id)) return "doi";
  if (normalizeArxivId(id)) return "arxiv";
  if (normalizeOpenAlexId(id)) return "openalex";
  if (/^[a-f0-9]{40}$/i.test(id.trim()) || /^[0-9a-f-]{32,}$/i.test(id.trim())) return "semantic_scholar";
  return "doi";
}

function preferredLookupId(paper: LiteraturePaperSummary): { id: string; idType: LiteratureIdType } | undefined {
  if (paper.ids.doi) return { id: paper.ids.doi, idType: "doi" };
  if (paper.ids.arxiv) return { id: paper.ids.arxiv, idType: "arxiv" };
  if (paper.ids.semanticScholar) return { id: paper.ids.semanticScholar, idType: "semantic_scholar" };
  if (paper.ids.openAlex) return { id: paper.ids.openAlex, idType: "openalex" };
  if (paper.ids.crossref) return { id: paper.ids.crossref, idType: "crossref" };
  return undefined;
}

export function literatureSearchNextSteps(result: LiteratureSearchResult): string[] {
  const first = result.items[0];
  const lookup = first ? preferredLookupId(first) : undefined;
  return lookup ? [`literature_paper({id:${JSON.stringify(lookup.id)},idType:${JSON.stringify(lookup.idType)}})`] : [];
}

function makeContext(params: LiteratureSearchParams | LiteraturePaperParams | LiteratureReadParams | LiteratureSourceParams | LiteratureBibParams): LiteratureRequestContext {
  return {
    fetcher: params.fetcher ?? fetch,
    signal: params.signal,
    timeoutMs: clampInteger(params.timeoutMs, DEFAULT_TIMEOUT_MS, 500, 60_000),
    semanticScholarApiKey: params.semanticScholarApiKey,
    openAlexMailto: params.openAlexMailto,
    crossrefMailto: params.crossrefMailto,
    userAgent: params.userAgent,
  };
}

function requestUserAgent(ctx: LiteratureRequestContext): string {
  if (ctx.userAgent) return ctx.userAgent;
  const contact = ctx.crossrefMailto ?? ctx.openAlexMailto;
  return contact ? `pi-literature-axi/0.1 (mailto:${contact})` : "pi-literature-axi/0.1";
}

async function fetchResponse(url: string, ctx: LiteratureRequestContext, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  if (ctx.signal?.aborted) controller.abort();
  const timeout = setTimeout(() => controller.abort(), ctx.timeoutMs);
  const abortFromParent = () => controller.abort();
  ctx.signal?.addEventListener("abort", abortFromParent, { once: true });
  const headers = {
    Accept: "application/json, application/atom+xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
    "User-Agent": requestUserAgent(ctx),
    ...(init.headers as Record<string, string> | undefined),
  };
  try {
    const response = await ctx.fetcher(url, { ...init, headers, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`);
    return response;
  } finally {
    clearTimeout(timeout);
    ctx.signal?.removeEventListener("abort", abortFromParent);
  }
}

async function fetchJson<T>(url: string, ctx: LiteratureRequestContext, init: RequestInit = {}): Promise<T> {
  const response = await fetchResponse(url, ctx, init);
  return (await response.json()) as T;
}

async function fetchText(url: string, ctx: LiteratureRequestContext, init: RequestInit = {}): Promise<string> {
  const response = await fetchResponse(url, ctx, init);
  return response.text();
}

function normalizeSources(sources: LiteratureSource[] | undefined): LiteratureSource[] {
  const input = sources?.length ? sources : DEFAULT_SOURCES;
  const valid = new Set<LiteratureSource>(DEFAULT_SOURCES);
  const out: LiteratureSource[] = [];
  for (const source of input) {
    if (valid.has(source) && !out.includes(source)) out.push(source);
  }
  return out.length ? out : [...DEFAULT_SOURCES];
}

function normalizeFields(fields: LiteratureField[] | undefined): LiteratureField[] {
  const valid = new Set<LiteratureField>(["title", "abstract", "authors"]);
  const out: LiteratureField[] = [];
  for (const field of fields ?? []) {
    if (valid.has(field) && !out.includes(field)) out.push(field);
  }
  return out;
}

function passesYearFilter(paper: LiteraturePaperSummary, yearFrom?: number, yearTo?: number): boolean {
  if (yearFrom === undefined && yearTo === undefined) return true;
  if (paper.year === undefined) return false;
  if (yearFrom !== undefined && paper.year < yearFrom) return false;
  if (yearTo !== undefined && paper.year > yearTo) return false;
  return true;
}

function dateRank(paper: LiteraturePaperSummary): number {
  if (paper.publishedDate) {
    const parsed = Date.parse(paper.publishedDate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return paper.year ? Date.parse(`${paper.year}-01-01`) : 0;
}

function titleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function dedupeKey(paper: LiteraturePaperSummary): string {
  if (paper.ids.doi) return `doi:${paper.ids.doi}`;
  if (paper.ids.arxiv) return `arxiv:${paper.ids.arxiv.toLowerCase()}`;
  if (paper.ids.semanticScholar) return `s2:${paper.ids.semanticScholar}`;
  if (paper.ids.openAlex) return `openalex:${paper.ids.openAlex}`;
  return `title:${titleKey(paper.title)}:${paper.year ?? ""}`;
}

function mergeIds(a: LiteratureIds, b: LiteratureIds): LiteratureIds {
  return {
    doi: a.doi ?? b.doi,
    arxiv: a.arxiv ?? b.arxiv,
    semanticScholar: a.semanticScholar ?? b.semanticScholar,
    openAlex: a.openAlex ?? b.openAlex,
    crossref: a.crossref ?? b.crossref,
  };
}

function chooseLonger(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.length > a.length ? b : a;
}

function mergePapers(a: LiteraturePaperSummary, b: LiteraturePaperSummary): LiteraturePaperSummary {
  return {
    title: chooseLonger(a.title, b.title) ?? a.title,
    authors: a.authors.length >= b.authors.length ? a.authors : b.authors,
    year: a.year ?? b.year,
    publishedDate: a.publishedDate ?? b.publishedDate,
    venue: a.venue ?? b.venue,
    url: a.url ?? b.url,
    pdfUrl: a.pdfUrl ?? b.pdfUrl,
    abstract: chooseLonger(a.abstract, b.abstract),
    citationCount: Math.max(a.citationCount ?? -1, b.citationCount ?? -1) >= 0 ? Math.max(a.citationCount ?? 0, b.citationCount ?? 0) : undefined,
    referenceCount: Math.max(a.referenceCount ?? -1, b.referenceCount ?? -1) >= 0 ? Math.max(a.referenceCount ?? 0, b.referenceCount ?? 0) : undefined,
    openAccess: a.openAccess ?? b.openAccess,
    ids: mergeIds(a.ids, b.ids),
    sources: [...new Set([...a.sources, ...b.sources])],
  };
}

function mergeAllPapers(items: LiteraturePaperSummary[]): LiteraturePaperSummary[] {
  const map = new Map<string, LiteraturePaperSummary>();
  for (const item of items) {
    const key = dedupeKey(item);
    const existing = map.get(key);
    map.set(key, existing ? mergePapers(existing, item) : item);
  }
  return [...map.values()];
}

function sortPapers(items: LiteraturePaperSummary[], sort: LiteratureSort): LiteraturePaperSummary[] {
  if (sort === "citations") return [...items].sort((a, b) => (b.citationCount ?? -1) - (a.citationCount ?? -1) || dateRank(b) - dateRank(a));
  if (sort === "date") return [...items].sort((a, b) => dateRank(b) - dateRank(a));
  return items;
}

function xmlBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?${tag}>`, "gi");
  return [...xml.matchAll(re)].map((match) => match[1]);
}

function xmlText(xml: string, tag: string): string | undefined {
  const block = xmlBlocks(xml, tag)[0];
  return stripMarkup(block);
}

function parseNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function yearFromDate(value: string | undefined): number | undefined {
  const match = /^(\d{4})/.exec(value ?? "");
  return match ? Number(match[1]) : undefined;
}

function buildArxivQuery(query: string, fields: LiteratureField[], yearFrom?: number, yearTo?: number): string {
  const escaped = query.replace(/"/g, "").trim();
  const fieldMap: Record<LiteratureField, string> = { title: "ti", abstract: "abs", authors: "au" };
  const base = fields.length ? fields.map((field) => `${fieldMap[field]}:"${escaped}"`).join(" OR ") : `all:"${escaped}"`;
  if (yearFrom === undefined && yearTo === undefined) return base;
  const from = String(yearFrom ?? 1900).padStart(4, "0");
  const to = String(yearTo ?? 9999).padStart(4, "0");
  return `(${base}) AND submittedDate:[${from}01010000 TO ${to}12312359]`;
}

function arxivEntryToSummary(entry: string): LiteraturePaperSummary {
  const idUrl = xmlText(entry, "id");
  const arxiv = normalizeArxivId(idUrl);
  const authors = xmlBlocks(entry, "author").map((author) => xmlText(author, "name")).filter((name): name is string => Boolean(name));
  const publishedDate = xmlText(entry, "published");
  const doi = normalizeDoi(xmlText(entry, "doi"));
  return {
    title: xmlText(entry, "title") ?? "Untitled arXiv paper",
    authors,
    year: yearFromDate(publishedDate),
    publishedDate,
    venue: "arXiv",
    url: idUrl,
    pdfUrl: idUrl ? idUrl.replace("/abs/", "/pdf/") : undefined,
    abstract: xmlText(entry, "summary"),
    ids: { arxiv, doi },
    sources: ["arxiv"],
  };
}

async function searchArxiv(params: LiteratureSearchParams, ctx: LiteratureRequestContext, limit: number, fields: LiteratureField[], yearFrom?: number, yearTo?: number): Promise<SourceSearchResult> {
  const warnings: string[] = [];
  const url = new URL("https://export.arxiv.org/api/query");
  url.searchParams.set("search_query", buildArxivQuery(params.query, fields, yearFrom, yearTo));
  url.searchParams.set("start", "0");
  url.searchParams.set("max_results", String(limit));
  url.searchParams.set("sortBy", params.sort === "date" ? "submittedDate" : "relevance");
  url.searchParams.set("sortOrder", "descending");
  if (params.sort === "citations") warnings.push("arXiv does not provide citation sorting; arXiv results used relevance order.");
  const xml = await fetchText(url.toString(), ctx, { headers: { Accept: "application/atom+xml, text/xml;q=0.9" } });
  const total = parseNumber(xmlText(xml, "totalResults")) ?? 0;
  const items = xmlBlocks(xml, "entry").map(arxivEntryToSummary).filter((paper) => passesYearFilter(paper, yearFrom, yearTo));
  return { source: "arxiv", total, items, truncated: total > items.length, warnings };
}

interface SemanticPaper {
  paperId?: string;
  title?: string;
  abstract?: string;
  authors?: Array<{ name?: string }>;
  year?: number;
  venue?: string;
  url?: string;
  externalIds?: Record<string, string | undefined>;
  citationCount?: number;
  referenceCount?: number;
  publicationDate?: string;
  isOpenAccess?: boolean;
  openAccessPdf?: { url?: string } | null;
}

interface SemanticSearchResponse { total?: number; data?: SemanticPaper[] }

function semanticHeaders(ctx: LiteratureRequestContext): Record<string, string> {
  return ctx.semanticScholarApiKey ? { "x-api-key": ctx.semanticScholarApiKey } : {};
}

function semanticPaperToSummary(paper: SemanticPaper): LiteraturePaperSummary {
  const external = paper.externalIds ?? {};
  return {
    title: normalizeWhitespace(paper.title) || "Untitled Semantic Scholar paper",
    authors: (paper.authors ?? []).map((author) => normalizeWhitespace(author.name)).filter(Boolean),
    year: parseNumber(paper.year),
    publishedDate: paper.publicationDate,
    venue: normalizeWhitespace(paper.venue) || undefined,
    url: paper.url,
    pdfUrl: paper.openAccessPdf?.url,
    abstract: normalizeWhitespace(paper.abstract) || undefined,
    citationCount: parseNumber(paper.citationCount),
    referenceCount: parseNumber(paper.referenceCount),
    openAccess: paper.isOpenAccess,
    ids: {
      semanticScholar: paper.paperId,
      doi: normalizeDoi(external.DOI),
      arxiv: normalizeArxivId(external.ArXiv),
    },
    sources: ["semantic_scholar"],
  };
}

function semanticYearParam(yearFrom?: number, yearTo?: number): string | undefined {
  if (yearFrom !== undefined && yearTo !== undefined) return `${yearFrom}-${yearTo}`;
  if (yearFrom !== undefined) return `${yearFrom}-`;
  if (yearTo !== undefined) return `-${yearTo}`;
  return undefined;
}

async function searchSemanticScholar(params: LiteratureSearchParams, ctx: LiteratureRequestContext, limit: number, yearFrom?: number, yearTo?: number): Promise<SourceSearchResult> {
  const warnings: string[] = [];
  const url = new URL("https://api.semanticscholar.org/graph/v1/paper/search");
  url.searchParams.set("query", params.query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("fields", SEMANTIC_FIELDS);
  const year = semanticYearParam(yearFrom, yearTo);
  if (year) url.searchParams.set("year", year);
  if (params.sort && params.sort !== "relevance") warnings.push("Semantic Scholar search returns relevance-ranked results; combined results are sorted locally where metadata is available.");
  const json = await fetchJson<SemanticSearchResponse>(url.toString(), ctx, { headers: semanticHeaders(ctx) });
  const items = (json.data ?? []).map(semanticPaperToSummary).filter((paper) => passesYearFilter(paper, yearFrom, yearTo));
  const total = json.total ?? items.length;
  return { source: "semantic_scholar", total, items, truncated: total > items.length, warnings };
}

interface OpenAlexAuthor { author?: { display_name?: string } }
interface OpenAlexLocation { landing_page_url?: string; pdf_url?: string; source?: { display_name?: string } | null }
interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string;
  display_name?: string;
  publication_year?: number;
  publication_date?: string;
  authorships?: OpenAlexAuthor[];
  primary_location?: OpenAlexLocation | null;
  host_venue?: { display_name?: string } | null;
  cited_by_count?: number;
  referenced_works?: string[];
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
  ids?: Record<string, string | undefined>;
}

interface OpenAlexSearchResponse { meta?: { count?: number }; results?: OpenAlexWork[] }

function reconstructOpenAlexAbstract(index: Record<string, number[]> | null | undefined): string | undefined {
  if (!index) return undefined;
  const positioned: Array<{ position: number; word: string }> = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) positioned.push({ position, word });
  }
  positioned.sort((a, b) => a.position - b.position);
  return normalizeWhitespace(positioned.map((entry) => entry.word).join(" ")) || undefined;
}

function extractArxivFromUrls(urls: Array<string | undefined | null>): string | undefined {
  for (const url of urls) {
    const id = normalizeArxivId(url ?? undefined);
    if (id) return id;
  }
  return undefined;
}

function openAlexWorkToSummary(work: OpenAlexWork): LiteraturePaperSummary {
  const primary = work.primary_location ?? undefined;
  const ids = work.ids ?? {};
  const pdfUrl = primary?.pdf_url ?? work.open_access?.oa_url ?? undefined;
  const landingUrl = primary?.landing_page_url ?? ids.doi ?? work.doi ?? work.id;
  return {
    title: normalizeWhitespace(work.title ?? work.display_name) || "Untitled OpenAlex work",
    authors: (work.authorships ?? []).map((authorship) => normalizeWhitespace(authorship.author?.display_name)).filter(Boolean),
    year: parseNumber(work.publication_year),
    publishedDate: work.publication_date,
    venue: normalizeWhitespace(primary?.source?.display_name ?? work.host_venue?.display_name) || undefined,
    url: landingUrl ?? undefined,
    pdfUrl: pdfUrl ?? undefined,
    abstract: reconstructOpenAlexAbstract(work.abstract_inverted_index),
    citationCount: parseNumber(work.cited_by_count),
    referenceCount: work.referenced_works?.length,
    openAccess: work.open_access?.is_oa,
    ids: {
      openAlex: normalizeOpenAlexId(work.id),
      doi: normalizeDoi(work.doi ?? ids.doi),
      arxiv: extractArxivFromUrls([landingUrl, pdfUrl]),
    },
    sources: ["openalex"],
  };
}

async function searchOpenAlex(params: LiteratureSearchParams, ctx: LiteratureRequestContext, limit: number, yearFrom?: number, yearTo?: number): Promise<SourceSearchResult> {
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("search", params.query);
  url.searchParams.set("per-page", String(limit));
  if (ctx.openAlexMailto) url.searchParams.set("mailto", ctx.openAlexMailto);
  const filters: string[] = [];
  if (yearFrom !== undefined) filters.push(`from_publication_date:${yearFrom}-01-01`);
  if (yearTo !== undefined) filters.push(`to_publication_date:${yearTo}-12-31`);
  if (filters.length) url.searchParams.set("filter", filters.join(","));
  if (params.sort === "citations") url.searchParams.set("sort", "cited_by_count:desc");
  if (params.sort === "date") url.searchParams.set("sort", "publication_date:desc");
  const json = await fetchJson<OpenAlexSearchResponse>(url.toString(), ctx);
  const items = (json.results ?? []).map(openAlexWorkToSummary).filter((paper) => passesYearFilter(paper, yearFrom, yearTo));
  const total = json.meta?.count ?? items.length;
  return { source: "openalex", total, items, truncated: total > items.length, warnings: [] };
}

interface CrossrefAuthor { given?: string; family?: string; name?: string }
interface CrossrefDate { "date-parts"?: number[][] }
interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: CrossrefAuthor[];
  published?: CrossrefDate;
  "published-print"?: CrossrefDate;
  "published-online"?: CrossrefDate;
  issued?: CrossrefDate;
  "container-title"?: string[];
  publisher?: string;
  URL?: string;
  abstract?: string;
  "is-referenced-by-count"?: number;
  reference?: unknown[];
  link?: Array<{ URL?: string; "content-type"?: string }>;
}

interface CrossrefSearchResponse { message?: { "total-results"?: number; items?: CrossrefWork[] } }
interface CrossrefWorkResponse { message?: CrossrefWork }

function crossrefDate(date: CrossrefDate | undefined): string | undefined {
  const parts = date?.["date-parts"]?.[0];
  if (!parts?.length) return undefined;
  const [year, month = 1, day = 1] = parts;
  if (!year) return undefined;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function crossrefAuthorName(author: CrossrefAuthor): string {
  if (author.name) return normalizeWhitespace(author.name);
  return normalizeWhitespace([author.given, author.family].filter(Boolean).join(" "));
}

function crossrefWorkToSummary(work: CrossrefWork): LiteraturePaperSummary {
  const publishedDate = crossrefDate(work.published) ?? crossrefDate(work["published-online"]) ?? crossrefDate(work["published-print"]) ?? crossrefDate(work.issued);
  const doi = normalizeDoi(work.DOI);
  const pdfUrl = work.link?.find((link) => /pdf/i.test(link["content-type"] ?? ""))?.URL;
  return {
    title: normalizeWhitespace(work.title?.[0]) || "Untitled Crossref work",
    authors: (work.author ?? []).map(crossrefAuthorName).filter(Boolean),
    year: yearFromDate(publishedDate),
    publishedDate,
    venue: normalizeWhitespace(work["container-title"]?.[0] ?? work.publisher) || undefined,
    url: work.URL ?? (doi ? `https://doi.org/${doi}` : undefined),
    pdfUrl,
    abstract: stripMarkup(work.abstract),
    citationCount: parseNumber(work["is-referenced-by-count"]),
    referenceCount: work.reference?.length,
    ids: { doi, crossref: doi },
    sources: ["crossref"],
  };
}

function applyCrossrefQuery(url: URL, query: string, fields: LiteratureField[]): void {
  if (fields.length === 1 && fields[0] === "title") {
    url.searchParams.set("query.title", query);
    return;
  }
  if (fields.length === 1 && fields[0] === "authors") {
    url.searchParams.set("query.author", query);
    return;
  }
  url.searchParams.set("query.bibliographic", query);
}

async function searchCrossref(params: LiteratureSearchParams, ctx: LiteratureRequestContext, limit: number, fields: LiteratureField[], yearFrom?: number, yearTo?: number): Promise<SourceSearchResult> {
  const url = new URL("https://api.crossref.org/works");
  applyCrossrefQuery(url, params.query, fields);
  url.searchParams.set("rows", String(limit));
  if (ctx.crossrefMailto) url.searchParams.set("mailto", ctx.crossrefMailto);
  const filters: string[] = [];
  if (yearFrom !== undefined) filters.push(`from-pub-date:${yearFrom}-01-01`);
  if (yearTo !== undefined) filters.push(`until-pub-date:${yearTo}-12-31`);
  if (filters.length) url.searchParams.set("filter", filters.join(","));
  if (params.sort === "citations") { url.searchParams.set("sort", "is-referenced-by-count"); url.searchParams.set("order", "desc"); }
  else if (params.sort === "date") { url.searchParams.set("sort", "published"); url.searchParams.set("order", "desc"); }
  const json = await fetchJson<CrossrefSearchResponse>(url.toString(), ctx);
  const items = (json.message?.items ?? []).map(crossrefWorkToSummary).filter((paper) => passesYearFilter(paper, yearFrom, yearTo));
  const total = json.message?.["total-results"] ?? items.length;
  return { source: "crossref", total, items, truncated: total > items.length, warnings: [] };
}

async function runSourceSearch(source: LiteratureSource, params: LiteratureSearchParams, ctx: LiteratureRequestContext, limit: number, fields: LiteratureField[], yearFrom?: number, yearTo?: number): Promise<SourceSearchResult> {
  if (source === "arxiv") return searchArxiv(params, ctx, limit, fields, yearFrom, yearTo);
  if (source === "semantic_scholar") return searchSemanticScholar(params, ctx, limit, yearFrom, yearTo);
  if (source === "openalex") return searchOpenAlex(params, ctx, limit, yearFrom, yearTo);
  return searchCrossref(params, ctx, limit, fields, yearFrom, yearTo);
}

export async function searchLiterature(params: LiteratureSearchParams): Promise<LiteratureSearchResult> {
  const query = normalizeWhitespace(params.query);
  if (!query) throw new Error("literature_search query is required.");
  const limit = clampInteger(params.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  const sources = normalizeSources(params.sources);
  const fields = normalizeFields(params.fields);
  const yearFrom = normalizeYear(params.yearFrom);
  const yearTo = normalizeYear(params.yearTo);
  const sort = params.sort ?? "relevance";
  const ctx = makeContext(params);
  const warnings: string[] = [];
  if (params.yearFrom !== undefined && yearFrom === undefined) warnings.push(`ignored invalid yearFrom: ${params.yearFrom}`);
  if (params.yearTo !== undefined && yearTo === undefined) warnings.push(`ignored invalid yearTo: ${params.yearTo}`);
  const settled = await Promise.all(sources.map(async (source) => {
    try {
      return { source, result: await runSourceSearch(source, { ...params, query, sort }, ctx, limit, fields, yearFrom, yearTo) };
    } catch (error) {
      return { source, error };
    }
  }));

  const sourceTotals: Partial<Record<LiteratureSource, number>> = {};
  const rawItems: LiteraturePaperSummary[] = [];
  let truncated = false;
  for (const entry of settled) {
    if ("error" in entry) {
      warnings.push(`${entry.source} search failed: ${entry.error instanceof Error ? entry.error.message : String(entry.error)}`);
      continue;
    }
    sourceTotals[entry.source] = entry.result.total;
    rawItems.push(...entry.result.items);
    truncated = truncated || entry.result.truncated;
    warnings.push(...entry.result.warnings);
  }
  const merged = sortPapers(mergeAllPapers(rawItems), sort);
  return {
    kind: "literature_search",
    query,
    sources,
    total: Object.values(sourceTotals).reduce((sum, value) => sum + (value ?? 0), 0),
    sourceTotals,
    items: merged.slice(0, limit),
    truncated: truncated || merged.length > limit,
    warnings,
  };
}

async function lookupArxiv(id: string, ctx: LiteratureRequestContext): Promise<LiteraturePaperSummary | undefined> {
  const arxiv = normalizeArxivId(id);
  if (!arxiv) return undefined;
  const url = new URL("https://export.arxiv.org/api/query");
  url.searchParams.set("id_list", arxiv);
  url.searchParams.set("max_results", "1");
  const xml = await fetchText(url.toString(), ctx, { headers: { Accept: "application/atom+xml, text/xml;q=0.9" } });
  const entry = xmlBlocks(xml, "entry")[0];
  return entry ? arxivEntryToSummary(entry) : undefined;
}

async function lookupSemantic(id: string, idType: LiteratureIdType, ctx: LiteratureRequestContext): Promise<LiteraturePaperSummary | undefined> {
  let semanticId = encodeURIComponent(id.trim());
  if (idType === "doi") {
    const doi = normalizeDoi(id);
    if (!doi) return undefined;
    semanticId = `DOI:${encodeURIComponent(doi)}`;
  } else if (idType === "arxiv") {
    const arxiv = normalizeArxivId(id);
    if (!arxiv) return undefined;
    semanticId = `ARXIV:${encodeURIComponent(arxiv)}`;
  } else if (idType !== "semantic_scholar") {
    return undefined;
  }
  const url = new URL(`https://api.semanticscholar.org/graph/v1/paper/${semanticId}`);
  url.searchParams.set("fields", SEMANTIC_FIELDS);
  const json = await fetchJson<SemanticPaper>(url.toString(), ctx, { headers: semanticHeaders(ctx) });
  return semanticPaperToSummary(json);
}

async function lookupOpenAlex(id: string, idType: LiteratureIdType, ctx: LiteratureRequestContext): Promise<LiteraturePaperSummary | undefined> {
  let workId: string | undefined;
  if (idType === "doi") {
    const doi = normalizeDoi(id);
    if (!doi) return undefined;
    workId = `doi:${encodeURIComponent(doi)}`;
  } else if (idType === "openalex") {
    const openAlex = normalizeOpenAlexId(id);
    if (!openAlex) return undefined;
    workId = openAlex;
  } else {
    return undefined;
  }
  const url = new URL(`https://api.openalex.org/works/${workId}`);
  if (ctx.openAlexMailto) url.searchParams.set("mailto", ctx.openAlexMailto);
  const json = await fetchJson<OpenAlexWork>(url.toString(), ctx);
  return openAlexWorkToSummary(json);
}

async function lookupCrossref(id: string, idType: LiteratureIdType, ctx: LiteratureRequestContext): Promise<LiteraturePaperSummary | undefined> {
  if (idType !== "doi" && idType !== "crossref") return undefined;
  const doi = normalizeDoi(id);
  if (!doi) return undefined;
  const url = new URL(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (ctx.crossrefMailto) url.searchParams.set("mailto", ctx.crossrefMailto);
  const json = await fetchJson<CrossrefWorkResponse>(url.toString(), ctx);
  return json.message ? crossrefWorkToSummary(json.message) : undefined;
}

export async function lookupLiteraturePaper(params: LiteraturePaperParams): Promise<LiteraturePaperResult> {
  const id = normalizeWhitespace(params.id);
  if (!id) throw new Error("literature_paper id is required.");
  const idType = params.idType ?? inferIdType(id);
  const ctx = makeContext(params);
  const warnings: string[] = [];
  const lookups: Array<Promise<LiteraturePaperSummary | undefined>> = [];
  if (idType === "arxiv") lookups.push(lookupArxiv(id, ctx), lookupSemantic(id, idType, ctx));
  else if (idType === "doi" || idType === "crossref") lookups.push(lookupSemantic(id, "doi", ctx), lookupOpenAlex(id, "doi", ctx), lookupCrossref(id, "doi", ctx));
  else if (idType === "semantic_scholar") lookups.push(lookupSemantic(id, idType, ctx));
  else if (idType === "openalex") lookups.push(lookupOpenAlex(id, idType, ctx));

  const settled = await Promise.all(lookups.map(async (lookup) => {
    try { return await lookup; } catch (error) { warnings.push(error instanceof Error ? error.message : String(error)); return undefined; }
  }));
  const paper = mergeAllPapers(settled.filter((item): item is LiteraturePaperSummary => Boolean(item)))[0];
  return { kind: "literature_paper", id, idType, found: Boolean(paper), paper, warnings };
}

function requireArxivId(id: string, idType: LiteratureIdType): string {
  if (idType !== "arxiv") throw new Error("This literature-axi operation currently supports arXiv IDs only.");
  const arxiv = normalizeArxivId(id);
  if (!arxiv) throw new Error(`Invalid arXiv ID: ${id}`);
  return arxiv;
}

function arxivPath(arxivId: string): string {
  return arxivId.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function htmlTitleText(html: string): string | undefined {
  return stripMarkup(firstHtmlMatch(html, /<h1\b[^>]*class\s*=\s*["'][^"']*ltx_title_document[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)
    ?? stripMarkup(firstHtmlMatch(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i))?.replace(/^\[[^\]]+\]\s*/, ""));
}

function firstHtmlMatch(html: string, re: RegExp): string | undefined {
  const match = re.exec(html);
  return match?.[1];
}

function normalizeBlockText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(nav|footer|aside|svg|canvas|form)\b[\s\S]*?<\/\1>/gi, " ");
  return normalizeBlockText(decodeEntities(withoutNoise
    .replace(/<(h[1-6]|p|div|section|article|main|blockquote|pre|table|tr|figure|figcaption)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(h[1-6]|p|div|section|article|main|blockquote|pre|table|tr|figure|figcaption|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")));
}

function classAttribute(attrs: string): string {
  return firstHtmlMatch(attrs, /class\s*=\s*["']([^"']*)["']/i) ?? "";
}

function semanticHeadingLevel(attrs: string): number | undefined {
  const classes = classAttribute(attrs);
  if (!/\bltx_title\b/.test(classes)) return undefined;
  if (/\bltx_title_document\b/.test(classes)) return 0;
  if (/\bltx_title_(abstract|section|appendix|bibliography)\b/.test(classes)) return 1;
  if (/\bltx_title_subsubsection\b/.test(classes)) return 3;
  if (/\bltx_title_subsection\b/.test(classes)) return 2;
  return undefined;
}

interface ParsedHeading {
  level: number;
  heading: string;
  start: number;
  end: number;
}

function parseHeadings(html: string): { title?: string; headings: ParsedHeading[] } {
  const headings: ParsedHeading[] = [];
  let title = htmlTitleText(html);
  const re = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const level = semanticHeadingLevel(match[2]);
    const heading = stripMarkup(match[3]);
    if (!heading || level === undefined) continue;
    if (level === 0) {
      title = title ?? heading;
      continue;
    }
    headings.push({ level, heading, start: match.index, end: match.index + match[0].length });
  }
  return { title, headings };
}

function parseArxivHtml(html: string): { title?: string; sections: LiteratureReadSection[]; fullText: string; warnings: string[] } {
  const { title, headings } = parseHeadings(html);
  const warnings: string[] = [];
  if (!headings.length) warnings.push("No LaTeXML section headings found; full-text extraction will be less structured.");
  const sections = headings.map((heading, index): LiteratureReadSection => {
    const next = headings.find((candidate, candidateIndex) => candidateIndex > index && candidate.level <= heading.level);
    const rawSegment = html.slice(heading.end, next?.start ?? html.length);
    const body = htmlToText(rawSegment);
    const text = normalizeBlockText(`${heading.heading}\n${body}`);
    return { index: index + 1, level: heading.level, heading: heading.heading, chars: text.length, preview: clipOneLinePreview(body || heading.heading, 180), text };
  });
  const topLevel = sections.filter((section) => section.level === 1);
  const fullText = (topLevel.length ? topLevel : sections).map((section) => section.text ?? section.heading).join("\n\n");
  return { title, sections, fullText: fullText || htmlToText(html), warnings };
}

async function fetchArxivHtml(arxivId: string, ctx: LiteratureRequestContext): Promise<{ html: string; url: string; source: LiteratureHtmlSource; warnings: string[] }> {
  const path = arxivPath(arxivId);
  const candidates: Array<{ source: LiteratureHtmlSource; url: string }> = [
    { source: "arxiv_html", url: `https://arxiv.org/html/${path}` },
    { source: "ar5iv", url: `https://ar5iv.labs.arxiv.org/html/${path}` },
  ];
  const warnings: string[] = [];
  for (const candidate of candidates) {
    try {
      const response = await fetchResponse(candidate.url, ctx, { headers: { Accept: "text/html, application/xhtml+xml;q=0.9" } });
      const html = await response.text();
      if (/No HTML for/i.test(html)) throw new Error("HTML conversion unavailable");
      return { html, url: response.url || candidate.url, source: candidate.source, warnings };
    } catch (error) {
      warnings.push(`${candidate.source} unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`No arXiv HTML available for ${arxivId}. Tried arxiv.org/html and ar5iv.`);
}

function normalizeHeadingLookup(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findReadSection(sections: LiteratureReadSection[], heading: string): LiteratureReadSection | undefined {
  const needle = normalizeHeadingLookup(heading);
  return sections.find((section) => normalizeHeadingLookup(section.heading) === needle)
    ?? sections.find((section) => normalizeHeadingLookup(section.heading).includes(needle))
    ?? sections.find((section) => needle.includes(normalizeHeadingLookup(section.heading)));
}

function findSectionMatches(sections: LiteratureReadSection[], query: string, maxMatches: number): LiteratureReadMatch[] {
  const needle = query.toLowerCase();
  const seen = new Set<string>();
  const matches: LiteratureReadMatch[] = [];
  for (const section of sections) {
    const haystack = section.text ?? "";
    const lower = haystack.toLowerCase();
    let index = lower.indexOf(needle);
    while (index >= 0 && matches.length < maxMatches) {
      const start = Math.max(0, index - 120);
      const end = Math.min(haystack.length, index + query.length + 180);
      const preview = clipOneLinePreview(haystack.slice(start, end), 320, false);
      const key = `${section.heading}:${preview}`;
      if (!seen.has(key)) {
        seen.add(key);
        matches.push({ section: section.heading, preview });
      }
      index = lower.indexOf(needle, index + Math.max(query.length, 1));
    }
    if (matches.length >= maxMatches) break;
  }
  return matches;
}

export async function readLiteraturePaper(params: LiteratureReadParams): Promise<LiteratureReadResult> {
  const id = normalizeWhitespace(params.id);
  if (!id) throw new Error("literature_read id is required.");
  const idType = params.idType ?? inferIdType(id);
  const arxivId = requireArxivId(id, idType);
  const mode = params.mode ?? "sections";
  const maxChars = clampInteger(params.maxChars, DEFAULT_READ_CHARS, 200, MAX_READ_CHARS);
  const ctx = makeContext(params);
  const fetched = await fetchArxivHtml(arxivId, ctx);
  const parsed = parseArxivHtml(fetched.html);
  const warnings = [...fetched.warnings, ...parsed.warnings];

  if (mode === "outline" || mode === "sections") {
    const sections = parsed.sections.map(({ text: _text, ...section }) => section);
    return { kind: "literature_read", id, idType, arxivId, mode, source: fetched.source, url: fetched.url, title: parsed.title, chars: parsed.fullText.length, sections, truncated: false, warnings };
  }

  if (mode === "section") {
    if (!params.heading) throw new Error("literature_read mode=section requires heading.");
    const section = findReadSection(parsed.sections, params.heading);
    if (!section) throw new Error(`Section not found: ${params.heading}`);
    const truncated = truncateText(section.text ?? section.heading, maxChars, false);
    return { kind: "literature_read", id, idType, arxivId, mode, source: fetched.source, url: fetched.url, title: parsed.title, chars: section.chars, text: truncated.text, truncated: truncated.truncated, warnings };
  }

  if (mode === "search") {
    const query = normalizeWhitespace(params.query);
    if (!query) throw new Error("literature_read mode=search requires query.");
    const matches = findSectionMatches(parsed.sections, query, 20);
    return { kind: "literature_read", id, idType, arxivId, mode, source: fetched.source, url: fetched.url, title: parsed.title, chars: matches.reduce((sum, match) => sum + match.preview.length, 0), matches, truncated: false, warnings };
  }

  const truncated = truncateText(parsed.fullText, maxChars, false);
  return { kind: "literature_read", id, idType, arxivId, mode: "full", source: fetched.source, url: fetched.url, title: parsed.title, chars: parsed.fullText.length, text: truncated.text, truncated: truncated.truncated, warnings };
}

async function readResponseBytesCapped(response: Response, maxBytes: number): Promise<{ bytes: Uint8Array; byteTruncated: boolean }> {
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return { bytes: buffer.subarray(0, maxBytes), byteTruncated: buffer.byteLength > maxBytes };
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  let byteTruncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
    if (received + chunk.byteLength > maxBytes) {
      const remaining = Math.max(0, maxBytes - received);
      if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
      received = maxBytes;
      byteTruncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(chunk);
    received += chunk.byteLength;
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes, byteTruncated };
}

function defaultLiteratureTempRoot(): string {
  return process.platform === "win32" ? join(tmpdir(), "pi-literature-axi") : "/tmp/pi-literature-axi";
}

function safeTempPrefix(arxivId: string): string {
  const safe = arxivId.replace(/[^a-z0-9]+/gi, "_").slice(0, 48) || "paper";
  const digest = createHash("sha256").update(arxivId).digest("hex").slice(0, 8);
  return `arxiv-${safe}-${digest}-`;
}

function tarEntryNameIsSafe(name: string): boolean {
  const raw = name.replace(/\\/g, "/");
  if (raw.startsWith("/") || raw.includes("\0")) return false;
  const normalized = raw.replace(/^\.\/+/, "").replace(/\/+$/g, "");
  if (!normalized) return true;
  return normalized.split("/").every((part) => part && part !== "." && part !== "..");
}

async function listTarEntries(archivePath: string): Promise<string[]> {
  const listed = await execFileAsync("tar", ["-tzf", archivePath], { maxBuffer: 4_000_000 });
  const entries = String(listed.stdout).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (entries.length > MAX_TAR_ENTRIES) throw new Error(`source archive has too many entries (${entries.length}; max ${MAX_TAR_ENTRIES})`);
  const unsafe = entries.find((entry) => !tarEntryNameIsSafe(entry));
  if (unsafe) throw new Error(`unsafe source archive path: ${unsafe}`);
  const verbose = await execFileAsync("tar", ["-tvzf", archivePath], { maxBuffer: 8_000_000 });
  const unsafeLink = String(verbose.stdout).split(/\r?\n/).find((line) => /^[lh]/.test(line));
  if (unsafeLink) throw new Error("source archive contains links; refusing extraction for safety");
  return entries;
}

async function extractTarArchive(archivePath: string, destDir: string): Promise<void> {
  await listTarEntries(archivePath);
  await mkdir(destDir, { recursive: true });
  await execFileAsync("tar", ["-xzf", archivePath, "-C", destDir], { maxBuffer: 2_000_000 });
}

function sourceFileType(path: string): string {
  const ext = extname(path).replace(/^\./, "").toLowerCase();
  return ext || "file";
}

async function inventorySourceFiles(root: string, maxFiles: number, warnings: string[], rel = ""): Promise<{ files: LiteratureSourceFile[]; truncated: boolean }> {
  const dir = join(root, rel);
  const entries = (await readdir(dir)).sort((a, b) => a.localeCompare(b));
  const files: LiteratureSourceFile[] = [];
  let truncated = false;
  for (const entry of entries) {
    if (files.length >= maxFiles) { truncated = true; break; }
    const childRel = rel ? `${rel}/${entry}` : entry;
    const childPath = join(root, childRel);
    const info = await lstat(childPath);
    if (info.isSymbolicLink()) { warnings.push(`skipped symlink in source archive: ${childRel}`); continue; }
    if (info.isDirectory()) {
      const nested = await inventorySourceFiles(root, maxFiles - files.length, warnings, childRel);
      files.push(...nested.files);
      truncated = truncated || nested.truncated;
      continue;
    }
    if (info.isFile()) files.push({ path: childPath, relativePath: childRel.split(sep).join("/"), size: info.size, type: sourceFileType(childRel) });
  }
  return { files, truncated };
}

export async function downloadLiteratureSource(params: LiteratureSourceParams): Promise<LiteratureSourceResult> {
  const id = normalizeWhitespace(params.id);
  if (!id) throw new Error("literature_source id is required.");
  const idType = params.idType ?? inferIdType(id);
  const arxivId = requireArxivId(id, idType);
  const maxBytes = clampInteger(params.maxBytes, DEFAULT_SOURCE_MAX_BYTES, 64_000, MAX_SOURCE_BYTES);
  const maxFiles = clampInteger(params.maxFiles, DEFAULT_SOURCE_MAX_FILES, 1, MAX_SOURCE_MAX_FILES);
  const ctx = makeContext(params);
  const sourceUrl = `https://arxiv.org/e-print/${arxivPath(arxivId)}`;
  const response = await fetchResponse(sourceUrl, ctx, { headers: { Accept: "application/gzip, application/x-gzip, application/octet-stream;q=0.8" } });
  const body = await readResponseBytesCapped(response, maxBytes);
  const root = params.tempRoot ?? defaultLiteratureTempRoot();
  await mkdir(root, { recursive: true });
  const workDir = await mkdtemp(join(root, safeTempPrefix(arxivId)));
  const archivePath = join(workDir, "source.tar.gz");
  await writeFile(archivePath, body.bytes);
  const warnings = body.byteTruncated ? [`source exceeded maxBytes=${maxBytes}; archive was truncated and may not extract`] : [];
  let extractedDir: string | undefined;
  let files: LiteratureSourceFile[] = [];
  let filesTruncated = false;
  if (params.extract !== false && !body.byteTruncated) {
    extractedDir = join(workDir, "source");
    try {
      await extractTarArchive(archivePath, extractedDir);
      const inventory = await inventorySourceFiles(extractedDir, maxFiles, warnings);
      files = inventory.files;
      filesTruncated = inventory.truncated;
    } catch (error) {
      extractedDir = undefined;
      warnings.push(`source extraction failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { kind: "literature_source", id, idType, arxivId, sourceUrl: response.url || sourceUrl, archivePath, archiveBytes: body.bytes.byteLength, byteTruncated: body.byteTruncated, extract: params.extract !== false, extractedDir, files, filesTruncated, warnings };
}

export function literatureReadNextSteps(result: LiteratureReadResult): string[] {
  const firstSection = result.sections?.find((section) => /^abstract$/i.test(section.heading)) ?? result.sections?.[0];
  if (result.mode === "outline" || result.mode === "sections") {
    return [
      ...(firstSection ? [`literature_read({id:${JSON.stringify(result.arxivId)},idType:"arxiv",mode:"section",heading:${JSON.stringify(firstSection.heading)}})`] : []),
      `literature_read({id:${JSON.stringify(result.arxivId)},idType:"arxiv",mode:"search",query:"<term>"})`,
      `literature_source({id:${JSON.stringify(result.arxivId)},idType:"arxiv"})`,
    ];
  }
  return [`literature_read({id:${JSON.stringify(result.arxivId)},idType:"arxiv",mode:"sections"})`, `literature_source({id:${JSON.stringify(result.arxivId)},idType:"arxiv"})`];
}

export function literatureSourceNextSteps(result: LiteratureSourceResult): string[] {
  const firstReadable = result.files.find((file) => ["tex", "bib", "bbl", "txt", "md"].includes(file.type)) ?? result.files[0];
  return [
    ...(firstReadable ? [`read({path:${JSON.stringify(firstReadable.path)}})`] : []),
    `literature_read({id:${JSON.stringify(result.arxivId)},idType:"arxiv",mode:"sections"})`,
  ];
}

function titleCaseAuthorName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.trim();
  const family = parts.at(-1) ?? "";
  const given = parts.slice(0, -1).join(" ");
  return `${family}, ${given}`;
}

function bibtexEscape(value: string): string {
  return value.replace(/\\/g, "\\textbackslash{} ").replace(/[{}]/g, (char) => `\\${char}`).replace(/&/g, "\\&");
}

function bibtexKey(paper: LiteraturePaperSummary, fallbackId: string): string {
  const firstAuthor = paper.authors[0]?.split(/\s+/).at(-1) ?? "paper";
  const firstWord = titleKey(paper.title).split(/\s+/).find((word) => word.length > 2) ?? "work";
  const year = paper.year ?? "n.d";
  const raw = `${firstAuthor}${year}${firstWord}`.toLowerCase();
  const key = raw.replace(/[^a-z0-9]+/g, "").slice(0, 48);
  return key || fallbackId.replace(/[^a-z0-9]+/gi, "").toLowerCase().slice(0, 48) || "paper";
}

function bibtexType(paper: LiteraturePaperSummary): "article" | "misc" {
  return paper.ids.arxiv && !paper.ids.doi ? "misc" : "article";
}

function paperToBibtex(paper: LiteraturePaperSummary, id: string): { key: string; bibtex: string } {
  const key = bibtexKey(paper, id);
  const type = bibtexType(paper);
  const fields: Array<[string, string | undefined]> = [
    ["title", paper.title],
    ["author", paper.authors.length ? paper.authors.map(titleCaseAuthorName).join(" and ") : undefined],
    ["year", paper.year === undefined ? undefined : String(paper.year)],
    ["journal", type === "article" ? paper.venue : undefined],
    ["doi", paper.ids.doi],
    ["eprint", paper.ids.arxiv],
    ["archivePrefix", paper.ids.arxiv ? "arXiv" : undefined],
    ["url", paper.url ?? (paper.ids.arxiv ? `https://arxiv.org/abs/${paper.ids.arxiv}` : undefined)],
  ];
  const rendered = fields.flatMap(([name, value]) => value ? [`  ${name} = {${bibtexEscape(value)}}`] : []);
  return { key, bibtex: `@${type}{${key},\n${rendered.join(",\n")}\n}` };
}

function isSafeProjectRelativePath(path: string): boolean {
  return Boolean(path) && !path.startsWith("/") && !path.startsWith("~") && !path.split(/[\\/]+/).includes("..");
}

async function resolveConfiguredRefsPath(params: LiteratureBibParams): Promise<string | undefined> {
  const cwd = resolve(params.cwd ?? process.cwd());
  if (params.refPath) {
    if (!isSafeProjectRelativePath(params.refPath)) throw new Error("literature_bib refPath must be a safe project-relative path.");
    return resolve(cwd, params.refPath);
  }
  const rootRefs = resolve(cwd, "refs.bib");
  try { const stat = await lstat(rootRefs); if (stat.isFile()) return rootRefs; } catch { /* ignore */ }
  const configRel = params.configPath ?? ".literature-axi.json";
  if (!isSafeProjectRelativePath(configRel)) throw new Error("literature_bib configPath must be a safe project-relative path.");
  const configPath = resolve(cwd, configRel);
  try {
    const config = JSON.parse(await readFile(configPath, "utf-8")) as { refsBibPath?: unknown };
    if (typeof config.refsBibPath !== "string" || !isSafeProjectRelativePath(config.refsBibPath)) throw new Error("config refsBibPath must be a safe project-relative path");
    return resolve(cwd, config.refsBibPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function parseBibEntries(text: string): string[] {
  const starts = [...text.matchAll(/(^|\n)\s*@[A-Za-z]+\s*\{/g)].map((match) => match.index! + match[1].length);
  if (!starts.length) return [];
  return starts.map((start, index) => text.slice(start, starts[index + 1] ?? text.length).trim()).filter(Boolean);
}

function bibField(entry: string, field: string): string | undefined {
  const re = new RegExp(`${field}\\s*=\\s*[{\"]([^}\"]+)`, "i");
  return normalizeWhitespace(re.exec(entry)?.[1]);
}

function bibKeyFromEntry(entry: string): string | undefined {
  return normalizeWhitespace(/^\s*@[A-Za-z]+\s*\{\s*([^,\s]+)/.exec(entry)?.[1]);
}

function bibSortAuthor(entry: string): string {
  const author = bibField(entry, "author") ?? "";
  const first = author.split(/\s+and\s+/i)[0] ?? "";
  const family = first.includes(",") ? first.split(",")[0] : first.split(/\s+/).at(-1);
  return normalizeWhitespace(family).toLowerCase();
}

function bibSortTitle(entry: string): string {
  return titleKey(bibField(entry, "title") ?? "");
}

function collisionReasons(newEntry: LiteratureBibEntry, existing: string[]): string[] {
  const reasons: string[] = [];
  const key = newEntry.key.toLowerCase();
  const doi = bibField(newEntry.bibtex, "doi")?.toLowerCase();
  const eprint = bibField(newEntry.bibtex, "eprint")?.toLowerCase();
  const title = titleKey(bibField(newEntry.bibtex, "title") ?? "");
  for (const entry of existing) {
    if (key && bibKeyFromEntry(entry)?.toLowerCase() === key) reasons.push(`key ${newEntry.key}`);
    if (doi && bibField(entry, "doi")?.toLowerCase() === doi) reasons.push(`doi ${doi}`);
    if (eprint && bibField(entry, "eprint")?.toLowerCase() === eprint) reasons.push(`eprint ${eprint}`);
    if (title && titleKey(bibField(entry, "title") ?? "") === title) reasons.push(`title ${title}`);
  }
  return [...new Set(reasons)];
}

async function writeBibEntries(params: LiteratureBibParams, entries: LiteratureBibEntry[], warnings: string[]): Promise<LiteratureBibResult["write"]> {
  if (!params.write) return undefined;
  const refsPath = await resolveConfiguredRefsPath(params);
  if (!refsPath) return { requested: true, written: false, inserted: 0, skipped: entries.length, reason: "No root refs.bib found and no .literature-axi.json refsBibPath configured." };
  let existingText: string;
  try { existingText = await readFile(refsPath, "utf-8"); }
  catch (error) { return { requested: true, path: refsPath, written: false, inserted: 0, skipped: entries.length, reason: `Could not read refs file: ${error instanceof Error ? error.message : String(error)}` }; }
  const existingEntries = parseBibEntries(existingText);
  const prefix = existingEntries.length ? existingText.slice(0, existingText.indexOf(existingEntries[0])).trim() : existingText.trim();
  const insertable: string[] = [];
  let skipped = 0;
  for (const entry of entries.filter((item) => item.found)) {
    const collisions = collisionReasons(entry, [...existingEntries, ...insertable]);
    if (collisions.length) {
      skipped += 1;
      warnings.push(`Skipped ${entry.id}: possible duplicate (${collisions.join(", ")}).`);
    } else {
      insertable.push(entry.bibtex);
    }
  }
  if (!insertable.length) return { requested: true, path: refsPath, written: false, inserted: 0, skipped, reason: "No non-colliding entries to insert." };
  const sorted = [...existingEntries, ...insertable].sort((a, b) => bibSortAuthor(a).localeCompare(bibSortAuthor(b)) || bibSortTitle(a).localeCompare(bibSortTitle(b)) || (bibKeyFromEntry(a) ?? "").localeCompare(bibKeyFromEntry(b) ?? ""));
  await mkdir(dirname(refsPath), { recursive: true });
  await writeFile(refsPath, `${prefix ? `${prefix}\n\n` : ""}${sorted.join("\n\n")}\n`);
  return { requested: true, path: refsPath, written: true, inserted: insertable.length, skipped };
}

export async function generateLiteratureBib(params: LiteratureBibParams): Promise<LiteratureBibResult> {
  const ids = [...(params.ids ?? []), ...(params.id ? [params.id] : [])].map(normalizeWhitespace).filter(Boolean);
  if (!ids.length) throw new Error("literature_bib requires id or ids.");
  const warnings: string[] = [];
  const entries: LiteratureBibEntry[] = [];
  for (const id of ids) {
    try {
      const paperResult = await lookupLiteraturePaper({ ...params, id });
      if (!paperResult.paper) {
        entries.push({ id, idType: paperResult.idType, key: "", bibtex: "", found: false });
        warnings.push(`No metadata found for ${id}`);
        continue;
      }
      const rendered = paperToBibtex(paperResult.paper, id);
      entries.push({ id, idType: paperResult.idType, key: rendered.key, bibtex: rendered.bibtex, found: true });
      warnings.push(...paperResult.warnings.map((warning) => `${id}: ${warning}`));
    } catch (error) {
      const idType = params.idType ?? inferIdType(id);
      entries.push({ id, idType, key: "", bibtex: "", found: false });
      warnings.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const write = await writeBibEntries(params, entries, warnings);
  return { kind: "literature_bib", entries, warnings, write };
}

function formatWarnings(warnings: string[]): string {
  return warnings.length ? `\nwarnings[${warnings.length}]:\n${warnings.map((warning) => `  ${warning}`).join("\n")}` : "";
}

function formatAuthors(authors: string[], max = 3): string {
  if (!authors.length) return "";
  const shown = authors.slice(0, max).join("; ");
  return authors.length > max ? `${shown}; et al.` : shown;
}

function formatIds(ids: LiteratureIds): string {
  const parts = [
    ids.doi ? `doi=${ids.doi}` : undefined,
    ids.arxiv ? `arxiv=${ids.arxiv}` : undefined,
    ids.semanticScholar ? `s2=${ids.semanticScholar}` : undefined,
    ids.openAlex ? `openalex=${ids.openAlex}` : undefined,
    ids.crossref ? `crossref=${ids.crossref}` : undefined,
  ].filter(Boolean);
  return parts.join("; ");
}

function abstractPreview(paper: LiteraturePaperSummary, maxChars: number): string {
  return paper.abstract ? clipOneLinePreview(paper.abstract, maxChars, false) : "";
}

export function formatLiteratureSearchResult(result: LiteratureSearchResult, nextSteps: string[] = [], options: { full?: boolean; maxAbstractChars?: number } = {}): string {
  const maxAbstractChars = clampInteger(options.maxAbstractChars, options.full ? 1_000 : DEFAULT_SEARCH_ABSTRACT_CHARS, 80, 5_000);
  const rows = result.items.map((paper) => [
    quoteCell(paper.title),
    quoteCell(formatAuthors(paper.authors)),
    paper.year ?? "",
    quoteCell(paper.venue ?? ""),
    paper.citationCount ?? "",
    quoteCell(paper.sources.join("+")),
    quoteCell(formatIds(paper.ids)),
    quoteCell(abstractPreview(paper, maxAbstractChars)),
  ].join(","));
  const sourceTotals = result.sources.map((source) => `${source}=${result.sourceTotals[source] ?? 0}`).join(", ");
  return [
    "literature_search:",
    `  query: ${result.query}`,
    `  sources: ${result.sources.join(", ")}`,
    `  total: ${result.total}`,
    `  source_totals: ${sourceTotals || "-"}`,
    `  truncated: ${result.truncated}`,
    `items[${rows.length}]{title,authors,year,venue,citations,sources,ids,abstractPreview}:`,
    ...(rows.length ? rows.map((row) => `  ${row}`) : ["  0 results"]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatLiteraturePaperResult(result: LiteraturePaperResult, nextSteps: string[] = [], options: { full?: boolean; maxAbstractChars?: number } = {}): string {
  const paper = result.paper;
  if (!paper) {
    return [
      "literature_paper:",
      `  id: ${result.id}`,
      `  id_type: ${result.idType}`,
      "  found: false",
      "paper:",
      "  0 results",
    ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
  }
  const maxAbstractChars = clampInteger(options.maxAbstractChars, options.full ? MAX_ABSTRACT_CHARS : DEFAULT_PAPER_ABSTRACT_CHARS, 200, MAX_ABSTRACT_CHARS);
  const abstract = truncateText(paper.abstract ?? "", maxAbstractChars, options.full);
  return [
    "literature_paper:",
    `  id: ${result.id}`,
    `  id_type: ${result.idType}`,
    "  found: true",
    "paper:",
    `  title: ${paper.title}`,
    `  authors: ${formatAuthors(paper.authors, 8) || "-"}`,
    `  year: ${paper.year ?? "-"}`,
    `  venue: ${paper.venue ?? "-"}`,
    `  citations: ${paper.citationCount ?? "-"}`,
    `  references: ${paper.referenceCount ?? "-"}`,
    `  sources: ${paper.sources.join(", ")}`,
    `  ids: ${formatIds(paper.ids) || "-"}`,
    `  url: ${paper.url ?? "-"}`,
    `  pdf_url: ${paper.pdfUrl ?? "-"}`,
    `  abstract_truncated: ${abstract.truncated}`,
    "abstract: |-",
    ...(abstract.text ? abstract.text.split("\n").map((line) => `  ${line}`) : ["  "]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatLiteratureReadResult(result: LiteratureReadResult, nextSteps: string[] = []): string {
  const header = [
    "literature_read:",
    `  id: ${result.id}`,
    `  id_type: ${result.idType}`,
    `  arxiv_id: ${result.arxivId}`,
    `  mode: ${result.mode}`,
    `  source: ${result.source}`,
    `  url: ${result.url}`,
    `  title: ${result.title ?? "-"}`,
    `  chars: ${result.chars}`,
    `  truncated: ${result.truncated}`,
  ];
  if (result.sections) {
    const rows = result.sections.map((section) => `  ${section.level},${quoteCell(section.heading)},${section.chars},${quoteCell(section.preview)}`);
    return [...header, `sections[${rows.length}]{level,heading,chars,preview}:`, ...(rows.length ? rows : ["  0 results"])].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
  }
  if (result.matches) {
    const rows = result.matches.map((match) => `  ${quoteCell(match.section)},${quoteCell(match.preview)}`);
    return [...header, `matches[${rows.length}]{section,preview}:`, ...(rows.length ? rows : ["  0 results"])].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
  }
  return [...header, "content: |-", ...(result.text ? result.text.split("\n").map((line) => `  ${line}`) : ["  "])].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatLiteratureSourceResult(result: LiteratureSourceResult, nextSteps: string[] = []): string {
  const rows = result.files.map((file) => `  ${quoteCell(file.relativePath)},${file.size},${quoteCell(file.type)},${quoteCell(file.path)}`);
  return [
    "literature_source:",
    `  id: ${result.id}`,
    `  id_type: ${result.idType}`,
    `  arxiv_id: ${result.arxivId}`,
    `  source_url: ${result.sourceUrl}`,
    `  archive_path: ${result.archivePath}`,
    `  archive_bytes: ${result.archiveBytes}`,
    `  byte_truncated: ${result.byteTruncated}`,
    `  extract: ${result.extract}`,
    `  extracted_dir: ${result.extractedDir ?? "-"}`,
    `  files_truncated: ${result.filesTruncated}`,
    `files[${rows.length}]{relativePath,size,type,path}:`,
    ...(rows.length ? rows : ["  0 results"]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatLiteratureBibResult(result: LiteratureBibResult, nextSteps: string[] = []): string {
  const rows = result.entries.map((entry) => `  ${quoteCell(entry.id)},${quoteCell(entry.idType)},${entry.found},${quoteCell(entry.key)}`);
  const bibtex = result.entries.filter((entry) => entry.found).map((entry) => entry.bibtex).join("\n\n");
  const write = result.write ? [
    "write:",
    `  requested: ${result.write.requested}`,
    `  path: ${result.write.path ?? "-"}`,
    `  written: ${result.write.written}`,
    `  inserted: ${result.write.inserted}`,
    `  skipped: ${result.write.skipped}`,
    `  reason: ${result.write.reason ?? "-"}`,
  ] : [];
  return [
    "literature_bib:",
    `  entries: ${result.entries.length}`,
    ...write,
    `entries[${rows.length}]{id,idType,found,key}:`,
    ...(rows.length ? rows : ["  0 results"]),
    "bibtex: |-",
    ...(bibtex ? bibtex.split("\n").map((line) => `  ${line}`) : ["  "]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function createEnvLiteratureConfig(env: Record<string, string | undefined> = process.env): LiteratureSourceConfig {
  return {
    semanticScholarApiKey: env.PI_LITERATURE_AXI_SEMANTIC_SCHOLAR_API_KEY ?? env.SEMANTIC_SCHOLAR_API_KEY,
    openAlexMailto: env.PI_LITERATURE_AXI_OPENALEX_MAILTO,
    crossrefMailto: env.PI_LITERATURE_AXI_CROSSREF_MAILTO,
    userAgent: env.PI_LITERATURE_AXI_USER_AGENT,
  };
}
