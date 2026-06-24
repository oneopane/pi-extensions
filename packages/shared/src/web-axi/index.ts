import { readFileSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { formatNextSteps, quoteCell, truncateText } from "../axi/index.js";

export interface WebDnsAddress { address: string; family?: number }
export type WebDnsLookup = (hostname: string) => Promise<WebDnsAddress[]>;
export type WebFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface WebSafetyOptions {
  dnsLookup?: WebDnsLookup | false;
}

export interface WebReadParams extends WebSafetyOptions {
  url: string;
  maxBytes?: number;
  maxChars?: number;
  maxRedirects?: number;
  timeoutMs?: number;
  full?: boolean;
  fetcher?: WebFetch;
  signal?: AbortSignal;
}

export interface WebSourceRef { text: string; url: string }
export type WebExtractionKind = "html" | "text" | "unsupported";

export interface WebReadResult {
  kind: "web_read";
  url: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  contentType: string;
  title?: string;
  text: string;
  chars: number;
  bytes: number;
  byteTruncated: boolean;
  truncated: boolean;
  redirects: string[];
  sourceRefs: WebSourceRef[];
  extraction: WebExtractionKind;
  warnings: string[];
}

export interface WebSearchParams {
  query: string;
  limit?: number;
  provider?: WebSearchProvider;
  signal?: AbortSignal;
}

export interface WebSearchProviderResult {
  items: WebSearchItem[];
  total?: number;
  warnings?: string[];
  truncated?: boolean;
}

export interface WebSearchProvider {
  name: string;
  search(params: { query: string; limit: number; signal?: AbortSignal }): Promise<WebSearchProviderResult>;
}

export interface WebSearchItem { title: string; url: string; snippet?: string; source?: string }

export interface WebSearchResult {
  kind: "web_search";
  query: string;
  provider: string;
  total: number;
  items: WebSearchItem[];
  truncated: boolean;
  warnings: string[];
}

export interface WebCrawlParams extends WebSafetyOptions {
  url: string;
  maxPages?: number;
  maxDepth?: number;
  maxBytes?: number;
  maxCharsPerPage?: number;
  maxRedirects?: number;
  timeoutMs?: number;
  samePath?: boolean;
  respectRobots?: boolean;
  rateLimitMs?: number;
  fetcher?: WebFetch;
  signal?: AbortSignal;
}

export interface WebCrawlPage {
  url: string;
  finalUrl: string;
  depth: number;
  status: number;
  title?: string;
  chars: number;
  links: number;
  truncated: boolean;
}

export interface WebCrawlSkipped { url: string; reason: string }

export interface WebCrawlResult {
  kind: "web_crawl";
  startUrl: string;
  scopeOrigin: string;
  scopePathPrefix: string;
  maxPages: number;
  maxDepth: number;
  pages: WebCrawlPage[];
  skipped: WebCrawlSkipped[];
  truncated: boolean;
  warnings: string[];
}

const DEFAULT_MAX_BYTES = 1_000_000;
const DEFAULT_MAX_CHARS = 12_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 25;
const DEFAULT_CRAWL_MAX_PAGES = 5;
const MAX_CRAWL_PAGES = 20;
const DEFAULT_CRAWL_MAX_DEPTH = 1;
const MAX_CRAWL_DEPTH = 3;
const DEFAULT_RATE_LIMIT_MS = 100;
const MAX_SOURCE_REFS = 50;

function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value ?? fallback)));
}

function normalizedHostname(hostname: string): string {
  return hostname.replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "").toLowerCase();
}

function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("web_axi only accepts http(s) URLs.");
  if (url.username || url.password) throw new Error("web_axi refuses URLs with embedded credentials.");
  if (!url.hostname) throw new Error("web_axi URL requires a hostname.");
  const host = normalizedHostname(url.hostname);
  if (isInternalHostname(host)) throw new Error(`Blocked non-public hostname: ${host}`);
  const ipKind = isIP(host);
  if (ipKind && isBlockedIp(host)) throw new Error(`Blocked non-public IP address: ${host}`);
  return url;
}

export function isPotentiallyPublicHttpUrl(raw: string): boolean {
  try {
    parsePublicUrl(raw);
    return true;
  } catch {
    return false;
  }
}

export async function assertPublicHttpUrl(raw: string, options: WebSafetyOptions = {}): Promise<URL> {
  const url = parsePublicUrl(raw);
  const host = normalizedHostname(url.hostname);
  if (!isIP(host) && options.dnsLookup !== false) {
    const resolver = options.dnsLookup ?? defaultDnsLookup;
    const addresses = await resolver(host);
    if (!addresses.length) throw new Error(`Could not resolve hostname: ${host}`);
    for (const entry of addresses) {
      if (isBlockedIp(entry.address)) throw new Error(`Blocked ${host}: resolves to non-public IP ${entry.address}`);
    }
  }
  return url;
}

async function defaultDnsLookup(hostname: string): Promise<WebDnsAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

function isInternalHostname(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return true;
  if (host === "home.arpa" || host.endsWith(".home.arpa")) return true;
  if (host === "metadata.google.internal") return true;
  if (host.endsWith(".test") || host.endsWith(".invalid") || host.endsWith(".example")) return true;
  if (!isIP(host) && !host.includes(".")) return true;
  return false;
}

function isBlockedIp(raw: string): boolean {
  const host = normalizedHostname(raw);
  const kind = isIP(host);
  if (kind === 4) return isBlockedIpv4(host);
  if (kind === 6) return isBlockedIpv6(host);
  return true;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) return isBlockedIpv4(lower.slice("::ffff:".length));
  const first = Number.parseInt(lower.split(":")[0] || "0", 16);
  if (!Number.isFinite(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((first & 0xffc0) === 0xfe80) return true; // link local fe80::/10
  if ((first & 0xff00) === 0xff00) return true; // multicast ff00::/8
  if (lower.startsWith("2001:db8:")) return true; // documentation prefix
  return false;
}

function responseHeader(response: Response, name: string): string {
  return response.headers.get(name) ?? "";
}

async function readResponseBytes(response: Response, maxBytes: number): Promise<{ text: string; bytes: number; byteTruncated: boolean }> {
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer());
    const clipped = buf.subarray(0, maxBytes);
    return { text: new TextDecoder().decode(clipped), bytes: clipped.byteLength, byteTruncated: buf.byteLength > maxBytes };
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
  return { text: new TextDecoder().decode(concatUint8Arrays(chunks, received)), bytes: received, byteTruncated };
}

function concatUint8Arrays(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function fetchPublicUrl(params: WebReadParams): Promise<{ response: Response; finalUrl: URL; redirects: string[] }> {
  const maxRedirects = clampInteger(params.maxRedirects, DEFAULT_MAX_REDIRECTS, 0, 10);
  const fetcher = params.fetcher ?? fetch;
  const redirects: string[] = [];
  let current = await assertPublicHttpUrl(params.url, params);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), clampInteger(params.timeoutMs, DEFAULT_TIMEOUT_MS, 500, 60_000));
    const abortFromParent = () => controller.abort();
    params.signal?.addEventListener("abort", abortFromParent, { once: true });
    let response: Response;
    try {
      response = await fetcher(current.toString(), { redirect: "manual", signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      params.signal?.removeEventListener("abort", abortFromParent);
    }

    if (response.status >= 300 && response.status < 400 && responseHeader(response, "location")) {
      if (hop === maxRedirects) throw new Error(`Too many redirects while reading ${params.url}`);
      const nextUrl = new URL(responseHeader(response, "location"), current);
      current = await assertPublicHttpUrl(nextUrl.toString(), params);
      redirects.push(current.toString());
      continue;
    }

    return { response, finalUrl: current, redirects };
  }

  throw new Error(`Too many redirects while reading ${params.url}`);
}

export async function readWebPage(params: WebReadParams): Promise<WebReadResult> {
  const maxBytes = clampInteger(params.maxBytes, DEFAULT_MAX_BYTES, 1_024, 10_000_000);
  const maxChars = clampInteger(params.maxChars, DEFAULT_MAX_CHARS, 200, 200_000);
  const { response, finalUrl, redirects } = await fetchPublicUrl(params);
  const contentType = responseHeader(response, "content-type");
  const warnings: string[] = [];
  const body = await readResponseBytes(response, maxBytes);
  if (body.byteTruncated) warnings.push(`body exceeded maxBytes=${maxBytes}; extraction used the first ${maxBytes} bytes`);
  const extracted = extractReadableText(body.text, finalUrl.toString(), contentType);
  warnings.push(...extracted.warnings);
  const truncated = truncateText(extracted.text, maxChars, params.full);
  return {
    kind: "web_read",
    url: params.url,
    finalUrl: finalUrl.toString(),
    status: response.status,
    ok: response.ok,
    contentType,
    title: extracted.title,
    text: truncated.text,
    chars: extracted.text.length,
    bytes: body.bytes,
    byteTruncated: body.byteTruncated,
    truncated: truncated.truncated,
    redirects,
    sourceRefs: extracted.sourceRefs,
    extraction: extracted.kind,
    warnings,
  };
}

interface ExtractedText {
  kind: WebExtractionKind;
  title?: string;
  text: string;
  sourceRefs: WebSourceRef[];
  warnings: string[];
}

export function extractReadableText(raw: string, baseUrl: string, contentType = "text/html"): ExtractedText {
  const lowerType = contentType.toLowerCase();
  if (lowerType.includes("html") || looksLikeHtml(raw)) return extractHtmlText(raw, baseUrl);
  if (lowerType.startsWith("text/") || lowerType.includes("json") || lowerType.includes("xml") || lowerType.includes("markdown")) {
    return { kind: "text", text: normalizeText(decodeEntities(raw)), sourceRefs: [], warnings: [] };
  }
  return { kind: "unsupported", text: "", sourceRefs: [], warnings: [`unsupported content-type: ${contentType || "unknown"}`] };
}

function looksLikeHtml(text: string): boolean {
  return /<\s*(html|head|body|title|main|article|p|h1|div)\b/i.test(text);
}

function extractHtmlText(html: string, baseUrl: string): ExtractedText {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(nav|footer|aside|svg|canvas|form)\b[\s\S]*?<\/\1>/gi, " ");
  const title = firstMatch(withoutNoise, /<title\b[^>]*>([\s\S]*?)<\/title>/i) ?? firstMatch(withoutNoise, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const sourceRefs = extractLinks(withoutNoise, baseUrl);
  const readable = withoutNoise
    .replace(/<(h[1-6]|p|div|section|article|main|blockquote|pre|table|tr|ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(h[1-6]|p|div|section|article|main|blockquote|pre|table|tr|ul|ol|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return { kind: "html", title: cleanInline(title), text: normalizeText(decodeEntities(readable)), sourceRefs, warnings: [] };
}

function firstMatch(text: string, re: RegExp): string | undefined {
  const match = re.exec(text);
  return match ? cleanInline(match[1]) : undefined;
}

function cleanInline(value: string | undefined): string | undefined {
  const cleaned = normalizeText(decodeEntities(String(value ?? "").replace(/<[^>]+>/g, " "))).replace(/\n+/g, " ").trim();
  return cleaned || undefined;
}

function extractLinks(html: string, baseUrl: string): WebSourceRef[] {
  const refs: WebSourceRef[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) && refs.length < MAX_SOURCE_REFS) {
    const href = decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!href || href.startsWith("#") || /^mailto:|^tel:|^javascript:/i.test(href)) continue;
    let url: URL;
    try { url = new URL(href, baseUrl); } catch { continue; }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    url.hash = "";
    if (!isPotentiallyPublicHttpUrl(url.toString())) continue;
    const key = url.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({ text: cleanInline(match[4]) ?? key, url: key });
  }
  return refs;
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (_all, entity: string) => {
    const e = entity.toLowerCase();
    if (e.startsWith("#x")) return String.fromCodePoint(Number.parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(Number.parseInt(e.slice(1), 10));
    return named[e] ?? `&${entity};`;
  });
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function createStaticWebSearchProvider(items: WebSearchItem[] | ((query: string) => WebSearchItem[]), name = "static"): WebSearchProvider {
  return {
    name,
    async search({ query, limit }) {
      const all = typeof items === "function" ? items(query) : items;
      return { items: all.slice(0, limit), total: all.length, truncated: all.length > limit };
    },
  };
}

export function createUnconfiguredWebSearchProvider(): WebSearchProvider {
  return {
    name: "unconfigured",
    async search() {
      return { items: [], total: 0, warnings: ["No web_search provider configured. Set PI_WEB_AXI_SEARCH_RESULTS_JSON or PI_WEB_AXI_SEARCH_RESULTS_FILE for deterministic/static results, or inject a provider from tests."], truncated: false };
    },
  };
}

export function createEnvWebSearchProvider(env: Record<string, string | undefined> = process.env, readFile: (path: string) => string = (path) => readFileSync(path, "utf-8")): WebSearchProvider | undefined {
  const rawJson = env.PI_WEB_AXI_SEARCH_RESULTS_JSON ?? (env.PI_WEB_AXI_SEARCH_RESULTS_FILE ? readFile(env.PI_WEB_AXI_SEARCH_RESULTS_FILE) : undefined);
  if (!rawJson) return undefined;
  const parsed = JSON.parse(rawJson);
  const items = normalizeStaticSearchItems(parsed);
  return createStaticWebSearchProvider((query) => items.filter((item) => matchesSearchItem(item, query)), "static-env");
}

function normalizeStaticSearchItems(value: unknown): WebSearchItem[] {
  const rawItems = Array.isArray(value) ? value : (value && typeof value === "object" && Array.isArray((value as { items?: unknown[] }).items) ? (value as { items: unknown[] }).items : []);
  return rawItems.flatMap((item): WebSearchItem[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const url = String(record.url ?? "");
    if (!isPotentiallyPublicHttpUrl(url)) return [];
    return [{ title: String(record.title ?? new URL(url).hostname), url, snippet: typeof record.snippet === "string" ? record.snippet : undefined, source: typeof record.source === "string" ? record.source : "static" }];
  });
}

function matchesSearchItem(item: WebSearchItem, query: string): boolean {
  const haystack = `${item.title}\n${item.url}\n${item.snippet ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

export async function runWebSearch(params: WebSearchParams): Promise<WebSearchResult> {
  const query = params.query.trim();
  if (!query) throw new Error("web_search query is required.");
  const limit = clampInteger(params.limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT);
  const provider = params.provider ?? createUnconfiguredWebSearchProvider();
  const raw = await provider.search({ query, limit, signal: params.signal });
  const warnings = [...(raw.warnings ?? [])];
  const safeItems: WebSearchItem[] = [];
  for (const item of raw.items) {
    if (!isPotentiallyPublicHttpUrl(item.url)) {
      warnings.push(`filtered non-public result URL: ${item.url}`);
      continue;
    }
    safeItems.push({ title: item.title || new URL(item.url).hostname, url: item.url, snippet: item.snippet, source: item.source ?? provider.name });
  }
  return { kind: "web_search", query, provider: provider.name, total: raw.total ?? safeItems.length, items: safeItems.slice(0, limit), truncated: Boolean(raw.truncated) || safeItems.length > limit, warnings };
}

function pathPrefixFor(url: URL): string {
  if (url.pathname.endsWith("/")) return url.pathname;
  const idx = url.pathname.lastIndexOf("/");
  return `${url.pathname.slice(0, idx + 1)}` || "/";
}

function crawlUrlKey(url: URL): string {
  const copy = new URL(url.toString());
  copy.hash = "";
  if ((copy.protocol === "https:" && copy.port === "443") || (copy.protocol === "http:" && copy.port === "80")) copy.port = "";
  return copy.toString();
}

function isInCrawlScope(candidate: URL, origin: string, prefix: string, samePath: boolean): boolean {
  if (candidate.origin !== origin) return false;
  if (samePath && !candidate.pathname.startsWith(prefix)) return false;
  return true;
}

interface RobotsRules { disallow: string[]; warnings: string[] }

async function loadRobotsRules(root: URL, params: WebCrawlParams): Promise<RobotsRules> {
  if (params.respectRobots === false) return { disallow: [], warnings: ["robots.txt policy disabled by request"] };
  const robotsUrl = new URL("/robots.txt", root.origin);
  try {
    const fetched = await fetchPublicUrl({ ...params, url: robotsUrl.toString(), maxBytes: 64_000, maxRedirects: 3, timeoutMs: Math.min(params.timeoutMs ?? DEFAULT_TIMEOUT_MS, 5_000) });
    if (fetched.response.status === 404) return { disallow: [], warnings: [] };
    if (!fetched.response.ok) return { disallow: [], warnings: [`robots.txt returned HTTP ${fetched.response.status}; proceeding with conservative crawl bounds`] };
    const body = await readResponseBytes(fetched.response, 64_000);
    return { disallow: parseRobotsDisallow(body.text), warnings: body.byteTruncated ? ["robots.txt exceeded 64KB and was truncated"] : [] };
  } catch (error) {
    return { disallow: [], warnings: [`robots.txt unavailable (${error instanceof Error ? error.message : String(error)}); proceeding with conservative crawl bounds`] };
  }
}

function parseRobotsDisallow(text: string): string[] {
  const disallow: string[] = [];
  let applies = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(":");
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") applies = value === "*" || /pi|web-axi/i.test(value);
    if (applies && key === "disallow" && value) disallow.push(value);
  }
  return disallow;
}

function robotsAllows(url: URL, rules: RobotsRules): boolean {
  return !rules.disallow.some((rule) => url.pathname.startsWith(rule));
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function crawlWeb(params: WebCrawlParams): Promise<WebCrawlResult> {
  const start = await assertPublicHttpUrl(params.url, params);
  const maxPages = clampInteger(params.maxPages, DEFAULT_CRAWL_MAX_PAGES, 1, MAX_CRAWL_PAGES);
  const maxDepth = clampInteger(params.maxDepth, DEFAULT_CRAWL_MAX_DEPTH, 0, MAX_CRAWL_DEPTH);
  const samePath = params.samePath !== false;
  const scopeOrigin = start.origin;
  const scopePathPrefix = samePath ? pathPrefixFor(start) : "/";
  const rateLimitMs = clampInteger(params.rateLimitMs, DEFAULT_RATE_LIMIT_MS, 0, 10_000);
  const robots = await loadRobotsRules(start, params);
  const warnings = [...robots.warnings, `crawl is bounded to same origin${samePath ? ` and path prefix ${scopePathPrefix}` : ""}; maxPages=${maxPages}; maxDepth=${maxDepth}`];
  const queue: Array<{ url: URL; depth: number }> = [{ url: start, depth: 0 }];
  const seen = new Set<string>();
  const pages: WebCrawlPage[] = [];
  const skipped: WebCrawlSkipped[] = [];

  while (queue.length && pages.length < maxPages) {
    const next = queue.shift();
    if (!next) break;
    const key = crawlUrlKey(next.url);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isInCrawlScope(next.url, scopeOrigin, scopePathPrefix, samePath)) { skipped.push({ url: key, reason: "outside crawl scope" }); continue; }
    if (!robotsAllows(next.url, robots)) { skipped.push({ url: key, reason: "blocked by robots.txt" }); continue; }
    if (pages.length > 0) await sleep(rateLimitMs);
    const read = await readWebPage({ ...params, url: key, maxChars: params.maxCharsPerPage ?? 2_000, full: false });
    pages.push({ url: key, finalUrl: read.finalUrl, depth: next.depth, status: read.status, title: read.title, chars: read.chars, links: read.sourceRefs.length, truncated: read.truncated || read.byteTruncated });
    if (next.depth >= maxDepth) continue;
    for (const ref of read.sourceRefs) {
      let link: URL;
      try { link = new URL(ref.url); } catch { continue; }
      const linkKey = crawlUrlKey(link);
      if (seen.has(linkKey) || queue.some((queued) => crawlUrlKey(queued.url) === linkKey)) continue;
      if (!isInCrawlScope(link, scopeOrigin, scopePathPrefix, samePath)) { skipped.push({ url: linkKey, reason: "outside crawl scope" }); continue; }
      queue.push({ url: link, depth: next.depth + 1 });
    }
  }

  return { kind: "web_crawl", startUrl: start.toString(), scopeOrigin, scopePathPrefix, maxPages, maxDepth, pages, skipped, truncated: queue.length > 0 || pages.length >= maxPages, warnings };
}

function formatWarnings(warnings: string[]): string {
  return warnings.length ? `\nwarnings[${warnings.length}]:\n${warnings.map((warning) => `  ${warning}`).join("\n")}` : "";
}

export function formatWebReadResult(result: WebReadResult, nextSteps: string[] = []): string {
  const refs = result.sourceRefs.slice(0, 10).map((ref) => `  ${quoteCell(ref.text)},${quoteCell(ref.url)}`);
  return [
    "web_read:",
    `  url: ${result.url}`,
    `  final_url: ${result.finalUrl}`,
    `  status: ${result.status}`,
    `  content_type: ${result.contentType || "unknown"}`,
    `  title: ${result.title ?? "-"}`,
    `  extraction: ${result.extraction}`,
    `  chars: ${result.chars}`,
    `  bytes: ${result.bytes}`,
    `  truncated: ${result.truncated || result.byteTruncated}`,
    "content: |-",
    ...result.text.split("\n").map((line) => `  ${line}`),
    `source_refs[${refs.length}]{text,url}:`,
    ...(refs.length ? refs : ["  0 results"]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatWebSearchResult(result: WebSearchResult, nextSteps: string[] = []): string {
  const rows = result.items.map((item) => `  ${quoteCell(item.title)},${quoteCell(item.url)},${quoteCell(item.snippet ?? "")}`);
  return ["web_search:", `  query: ${result.query}`, `  provider: ${result.provider}`, `  total: ${result.total}`, `  truncated: ${result.truncated}`, `items[${rows.length}]{title,url,snippet}:`, ...(rows.length ? rows : ["  0 results"])].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function formatWebCrawlResult(result: WebCrawlResult, nextSteps: string[] = []): string {
  const pageRows = result.pages.map((page) => `  ${page.depth},${page.status},${quoteCell(page.finalUrl)},${quoteCell(page.title ?? "")},${page.chars},${page.links}`);
  const skippedRows = result.skipped.slice(0, 10).map((item) => `  ${quoteCell(item.url)},${quoteCell(item.reason)}`);
  return [
    "web_crawl:",
    `  start_url: ${result.startUrl}`,
    `  scope_origin: ${result.scopeOrigin}`,
    `  scope_path_prefix: ${result.scopePathPrefix}`,
    `  pages: ${result.pages.length}`,
    `  max_pages: ${result.maxPages}`,
    `  max_depth: ${result.maxDepth}`,
    `  truncated: ${result.truncated}`,
    `pages[${pageRows.length}]{depth,status,url,title,chars,links}:`,
    ...(pageRows.length ? pageRows : ["  0 results"]),
    `skipped[${skippedRows.length}]{url,reason}:`,
    ...(skippedRows.length ? skippedRows : ["  0 results"]),
  ].join("\n") + formatWarnings(result.warnings) + formatNextSteps(nextSteps);
}

export function classifyWebShellCommand(command: string): { block: boolean; reason?: string; urls: string[] } {
  if (!/(^|[\s;&|])(curl|wget|http)(\s|$)/i.test(command)) return { block: false, urls: [] };
  if (/(^|\s)(-X|--request)\s*(POST|PUT|PATCH|DELETE)\b/i.test(command) || /(^|\s)(-d|--data|--data-raw|--form|-F|-H|--header|-b|--cookie)\b/i.test(command)) return { block: false, urls: [] };
  const urls = [...command.matchAll(/https?:\/\/[^\s'"<>]+/gi)].map((match) => match[0].replace(/[),.;]+$/, ""));
  const publicUrls = urls.filter(isPotentiallyPublicHttpUrl);
  if (!publicUrls.length) return { block: false, urls };
  return { block: true, urls: publicUrls, reason: "Plain public web fetches via curl/wget/http are blocked. Use web_read for public pages or web_crawl for bounded same-origin crawls. Localhost/private process checks are intentionally not handled by web_axi." };
}
