import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  classifyWebShellCommand,
  createEnvWebSearchProvider,
  formatWebCrawlResult,
  formatWebReadResult,
  formatWebSearchResult,
  crawlWeb,
  readWebPage,
  runWebSearch,
} from "@oneopane/shared/web-axi";
import { Type } from "typebox";

type WebReadParams = { url: string; maxBytes?: number; maxChars?: number; maxRedirects?: number; timeoutMs?: number; full?: boolean };
type WebSearchParams = { query: string; limit?: number };
type WebCrawlParams = { url: string; maxPages?: number; maxDepth?: number; maxBytes?: number; maxCharsPerPage?: number; maxRedirects?: number; timeoutMs?: number; samePath?: boolean; respectRobots?: boolean; rateLimitMs?: number };
type ToolCallEvent = { toolName: string; input?: Record<string, unknown> };

function ok(text: string, details: Record<string, unknown> = {}) { return { content: [{ type: "text" as const, text }], details }; }
function quoteJson(value: string): string { return JSON.stringify(value); }

const UrlParam = Type.String({ description: "Public http(s) URL. Localhost, private/internal hosts, embedded credentials, auth, cookies, and custom sensitive headers are not supported." });
const LimitParam = Type.Optional(Type.Number());
const FullParam = Type.Optional(Type.Boolean());

export default function registerWebAxi(pi: ExtensionAPI) {
  pi.on("tool_call", (event: ToolCallEvent) => {
    if (event.toolName !== "bash") return undefined;
    const command = typeof event.input?.command === "string" ? event.input.command : "";
    const classified = classifyWebShellCommand(command);
    if (!classified.block) return undefined;
    return { block: true, reason: classified.reason ?? "Use web_axi tools for bounded public web fetches." };
  });

  pi.registerTool({
    name: "web_search",
    label: "Web AXI: Search",
    description: "Provider-backed public web search summary with bounded results. Returns a deterministic unconfigured state when no provider is configured.",
    promptSnippet: "Use web_search for public web discovery when a configured search provider is available; then use web_read for selected URLs.",
    promptGuidelines: [
      "Read-only public web discovery tool.",
      "Results are bounded and filtered to public http(s) URLs.",
      "Tests and deterministic runs can configure PI_WEB_AXI_SEARCH_RESULTS_JSON or PI_WEB_AXI_SEARCH_RESULTS_FILE; no live network/API keys are required by default.",
    ],
    parameters: Type.Object({ query: Type.String(), limit: LimitParam }),
    execute: async (_id: string, p: WebSearchParams, signal?: AbortSignal) => {
      const result = await runWebSearch({ ...p, provider: createEnvWebSearchProvider(), signal });
      const first = result.items[0]?.url;
      const next = first ? [`web_read({url:${quoteJson(first)}})`] : [`web_read({url:"https://example.com/"})`];
      return ok(formatWebSearchResult(result, next), { ...result });
    },
  });

  pi.registerTool({
    name: "web_read",
    label: "Web AXI: Read",
    description: "Fetch and extract readable text from a public http(s) URL with SSRF guards, redirect checks, timeout/byte/character caps, and source refs.",
    promptSnippet: "Use web_read to fetch/read public web pages safely. Do not use it for localhost, private network, authenticated, cookie, or custom-header requests.",
    promptGuidelines: [
      "Public http(s) URLs only; localhost, private/internal hosts, and embedded credentials are blocked.",
      "No auth, cookies, or custom sensitive headers are supported.",
      "Use maxChars/full for output control and web_crawl only for bounded same-origin/path exploration.",
    ],
    parameters: Type.Object({ url: UrlParam, maxBytes: Type.Optional(Type.Number()), maxChars: Type.Optional(Type.Number()), maxRedirects: Type.Optional(Type.Number()), timeoutMs: Type.Optional(Type.Number()), full: FullParam }),
    execute: async (_id: string, p: WebReadParams, signal?: AbortSignal) => {
      const result = await readWebPage({ ...p, signal });
      const first = result.sourceRefs[0]?.url;
      const next = [
        ...(first ? [`web_read({url:${quoteJson(first)}})`] : []),
        `web_crawl({url:${quoteJson(result.finalUrl)},maxPages:5,maxDepth:1})`,
      ];
      return ok(formatWebReadResult(result, next), { ...result });
    },
  });

  pi.registerTool({
    name: "web_crawl",
    label: "Web AXI: Crawl",
    description: "Bounded same-origin/path crawl using web_read core, public URL safety checks, basic robots.txt handling, and conservative rate limits.",
    promptSnippet: "Use web_crawl for small public same-origin/path crawls; keep maxPages/maxDepth low and prefer web_read for a single page.",
    promptGuidelines: [
      "Public http(s) URLs only; this is not for localhost/process HTTP checks.",
      "Defaults are conservative: samePath=true, maxPages=5, maxDepth=1, basic robots.txt, and rate limiting.",
      "No auth, cookies, custom sensitive headers, broad site mirrors, or private/internal targets.",
    ],
    parameters: Type.Object({ url: UrlParam, maxPages: Type.Optional(Type.Number()), maxDepth: Type.Optional(Type.Number()), maxBytes: Type.Optional(Type.Number()), maxCharsPerPage: Type.Optional(Type.Number()), maxRedirects: Type.Optional(Type.Number()), timeoutMs: Type.Optional(Type.Number()), samePath: Type.Optional(Type.Boolean()), respectRobots: Type.Optional(Type.Boolean()), rateLimitMs: Type.Optional(Type.Number()) }),
    execute: async (_id: string, p: WebCrawlParams, signal?: AbortSignal) => {
      const result = await crawlWeb({ ...p, signal });
      const first = result.pages[0]?.finalUrl ?? result.startUrl;
      return ok(formatWebCrawlResult(result, [`web_read({url:${quoteJson(first)}})`]), { ...result });
    },
  });
}
