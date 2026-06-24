import { describe, expect, test } from "bun:test";
import {
  assertPublicHttpUrl,
  crawlWeb,
  createStaticWebSearchProvider,
  extractReadableText,
  readWebPage,
  runWebSearch,
  type WebDnsLookup,
  type WebFetch,
} from "../src/web-axi/index";

const publicDns: WebDnsLookup = async () => [{ address: "93.184.216.34", family: 4 }];

describe("web-axi URL safety", () => {
  test("rejects localhost, private, internal, and credential URLs", async () => {
    await expect(assertPublicHttpUrl("http://localhost:3000/")).rejects.toThrow(/non-public hostname/);
    await expect(assertPublicHttpUrl("http://10.0.0.1/")).rejects.toThrow(/non-public IP/);
    await expect(assertPublicHttpUrl("https://service.internal/")).rejects.toThrow(/non-public hostname/);
    await expect(assertPublicHttpUrl("https://user:pass@example.com/")).rejects.toThrow(/embedded credentials/);
  });

  test("accepts public http(s) URLs with a public resolver", async () => {
    const url = await assertPublicHttpUrl("https://example.com/docs", { dnsLookup: publicDns });
    expect(url.origin).toBe("https://example.com");
  });
});

describe("web-axi extraction", () => {
  test("extracts readable text, title, and source refs from HTML", async () => {
    const html = `<!doctype html><title>Doc &amp; Test</title><nav>navigation noise</nav><article><h1>Hello</h1><p>First paragraph with <a href="/docs/next">Next page</a>.</p><script>secret()</script></article>`;
    const result = await readWebPage({
      url: "https://example.com/docs/start",
      dnsLookup: publicDns,
      fetcher: async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }),
    });
    expect(result.title).toBe("Doc & Test");
    expect(result.text).toContain("Hello");
    expect(result.text).toContain("First paragraph");
    expect(result.text).not.toContain("secret");
    expect(result.text).not.toContain("navigation noise");
    expect(result.sourceRefs).toEqual([{ text: "Next page", url: "https://example.com/docs/next" }]);
  });

  test("plain text extraction is deterministic", () => {
    const extracted = extractReadableText("alpha\n\n beta", "https://example.com/plain.txt", "text/plain");
    expect(extracted.kind).toBe("text");
    expect(extracted.text).toBe("alpha\nbeta");
  });
});

describe("web-axi search providers", () => {
  test("uses mocked provider responses and filters unsafe result URLs", async () => {
    const provider = createStaticWebSearchProvider([
      { title: "Pi docs", url: "https://example.com/pi", snippet: "Pi extension docs" },
      { title: "Local", url: "http://localhost:9999/", snippet: "should be filtered" },
    ], "mock");
    const result = await runWebSearch({ query: "pi", provider, limit: 5 });
    expect(result.provider).toBe("mock");
    expect(result.items).toHaveLength(1);
    expect(result.items[0].url).toBe("https://example.com/pi");
    expect(result.warnings.join("\n")).toContain("filtered non-public result URL");
  });
});

describe("web-axi crawl", () => {
  test("keeps crawls bounded to same path and max pages", async () => {
    const responses: Record<string, string> = {
      "https://example.com/robots.txt": "User-agent: *\nDisallow: /docs/private",
      "https://example.com/docs/index.html": `<title>Index</title><p><a href="/docs/private/secret">Private</a><a href="/docs/a.html">A</a><a href="/docs/b.html">B</a><a href="/other/out.html">Out</a></p>`,
      "https://example.com/docs/a.html": `<title>A</title><p><a href="/docs/c.html">C</a></p>`,
      "https://example.com/docs/b.html": `<title>B</title><p>B body</p>`,
      "https://example.com/docs/c.html": `<title>C</title><p>C body</p>`,
    };
    const seen: string[] = [];
    const fetcher: WebFetch = async (url) => {
      seen.push(url);
      const body = responses[url] ?? "missing";
      return new Response(body, { status: responses[url] ? 200 : 404, headers: { "content-type": "text/html" } });
    };

    const result = await crawlWeb({
      url: "https://example.com/docs/index.html",
      dnsLookup: publicDns,
      fetcher,
      maxPages: 2,
      maxDepth: 2,
      rateLimitMs: 0,
    });

    expect(result.pages.map((page) => page.finalUrl)).toEqual(["https://example.com/docs/index.html", "https://example.com/docs/a.html"]);
    expect(result.truncated).toBe(true);
    expect(result.skipped).toContainEqual({ url: "https://example.com/docs/private/secret", reason: "blocked by robots.txt" });
    expect(result.skipped).toContainEqual({ url: "https://example.com/other/out.html", reason: "outside crawl scope" });
    expect(seen).not.toContain("https://example.com/docs/private/secret");
  });
});
