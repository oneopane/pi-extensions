import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "bun:test";
import {
  downloadLiteratureSource,
  formatLiteratureBibResult,
  formatLiteratureReadResult,
  formatLiteratureSearchResult,
  generateLiteratureBib,
  lookupLiteraturePaper,
  readLiteraturePaper,
  searchLiterature,
  type LiteratureFetch,
} from "../../shared/src/literature-axi/index.js";

const execFileAsync = promisify(execFile);

describe("literature-axi shared helpers", () => {
  test("formats deterministic empty search state", () => {
    const text = formatLiteratureSearchResult({
      kind: "literature_search",
      query: "no matches",
      sources: ["arxiv", "semantic_scholar"],
      total: 0,
      sourceTotals: { arxiv: 0, semantic_scholar: 0 },
      items: [],
      truncated: false,
      warnings: [],
    });
    expect(text).toContain("literature_search:");
    expect(text).toContain("items[0]");
    expect(text).toContain("0 results");
  });

  test("parses arXiv Atom search results", async () => {
    const fetcher: LiteratureFetch = async () => new Response(`<?xml version="1.0"?>
      <feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom">
        <opensearch:totalResults>1</opensearch:totalResults>
        <entry>
          <id>http://arxiv.org/abs/2301.00001v2</id>
          <published>2023-01-02T00:00:00Z</published>
          <title> Example Paper </title>
          <summary> A compact abstract. </summary>
          <author><name>Ada Lovelace</name></author>
          <arxiv:doi>10.1234/example</arxiv:doi>
        </entry>
      </feed>`, { status: 200, headers: { "content-type": "application/atom+xml" } });

    const result = await searchLiterature({ query: "example", sources: ["arxiv"], fetcher });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].title).toBe("Example Paper");
    expect(result.items[0].authors).toEqual(["Ada Lovelace"]);
    expect(result.items[0].ids.arxiv).toBe("2301.00001");
    expect(result.items[0].ids.doi).toBe("10.1234/example");
  });

  test("de-duplicates matching DOI results across Semantic Scholar and OpenAlex", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher: LiteratureFetch = async (url, init) => {
      calls.push({ url, init });
      if (url.includes("semanticscholar")) {
        return new Response(JSON.stringify({
          total: 1,
          data: [{
            paperId: "s2-paper",
            title: "Shared Paper",
            abstract: "Semantic Scholar abstract.",
            authors: [{ name: "Grace Hopper" }],
            year: 2024,
            venue: "S2 Venue",
            externalIds: { DOI: "10.5555/shared" },
            citationCount: 5,
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("openalex")) {
        return new Response(JSON.stringify({
          meta: { count: 1 },
          results: [{
            id: "https://openalex.org/W123",
            doi: "https://doi.org/10.5555/shared",
            display_name: "Shared Paper",
            publication_year: 2024,
            publication_date: "2024-03-01",
            authorships: [{ author: { display_name: "Grace Hopper" } }],
            cited_by_count: 7,
            abstract_inverted_index: { OpenAlex: [0], abstract: [1] },
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const result = await searchLiterature({
      query: "shared",
      sources: ["semantic_scholar", "openalex"],
      sort: "citations",
      semanticScholarApiKey: "test-key",
      fetcher,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].sources).toEqual(["semantic_scholar", "openalex"]);
    expect(result.items[0].ids.doi).toBe("10.5555/shared");
    expect(result.items[0].ids.openAlex).toBe("W123");
    expect(result.items[0].citationCount).toBe(7);
    expect(calls[0].init?.headers).toMatchObject({ "x-api-key": "test-key" });
  });

  test("looks up DOI metadata from Crossref", async () => {
    const fetcher: LiteratureFetch = async (url) => {
      if (url.includes("semanticscholar") || url.includes("openalex")) {
        return new Response("not found", { status: 404 });
      }
      expect(url).toContain("api.crossref.org/works/10.5555%2Flookup");
      return new Response(JSON.stringify({
        message: {
          DOI: "10.5555/lookup",
          title: ["Lookup Paper"],
          author: [{ given: "Katherine", family: "Johnson" }],
          issued: { "date-parts": [[2022, 5, 1]] },
          "container-title": ["Journal of Tests"],
          "is-referenced-by-count": 11,
          abstract: "<jats:p>Lookup abstract.</jats:p>",
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const result = await lookupLiteraturePaper({ id: "10.5555/lookup", idType: "doi", fetcher });

    expect(result.found).toBe(true);
    expect(result.paper?.title).toBe("Lookup Paper");
    expect(result.paper?.authors).toEqual(["Katherine Johnson"]);
    expect(result.paper?.ids.doi).toBe("10.5555/lookup");
    expect(result.warnings).toHaveLength(2);
  });

  test("reads arXiv HTML sections with ar5iv fallback", async () => {
    const fetcher: LiteratureFetch = async (url) => {
      if (url.startsWith("https://arxiv.org/html")) return new Response("no html", { status: 404 });
      expect(url).toContain("ar5iv.labs.arxiv.org/html/1706.03762");
      return new Response(`<!doctype html>
        <html><head><title>[1706.03762] Example</title></head><body>
          <h1 class="ltx_title ltx_title_document">Example Paper</h1>
          <section><h6 class="ltx_title ltx_title_abstract">Abstract</h6><p>This paper introduces attention.</p></section>
          <section><h2 class="ltx_title ltx_title_section">1 Introduction</h2><p>Transformers use attention.</p>
            <section><h3 class="ltx_title ltx_title_subsection">1.1 Background</h3><p>Recurrent models were common.</p></section>
          </section>
        </body></html>`, { status: 200, headers: { "content-type": "text/html" } });
    };

    const sections = await readLiteraturePaper({ id: "1706.03762", idType: "arxiv", mode: "sections", fetcher });
    expect(sections.source).toBe("ar5iv");
    expect(sections.sections?.map((section) => section.heading)).toEqual(["Abstract", "1 Introduction", "1.1 Background"]);
    expect(sections.warnings[0]).toContain("arxiv_html unavailable");

    const intro = await readLiteraturePaper({ id: "1706.03762", idType: "arxiv", mode: "section", heading: "Introduction", fetcher });
    expect(intro.text).toContain("Transformers use attention.");
    expect(intro.text).toContain("1.1 Background");

    const search = await readLiteraturePaper({ id: "1706.03762", idType: "arxiv", mode: "search", query: "recurrent", fetcher });
    expect(search.matches?.[0].section).toBe("1 Introduction");
    expect(formatLiteratureReadResult(sections)).toContain("sections[3]");
  });

  test("generates BibTeX from arXiv metadata", async () => {
    const fetcher: LiteratureFetch = async () => new Response(`<?xml version="1.0"?>
      <feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">
        <entry>
          <id>http://arxiv.org/abs/2301.00001v1</id>
          <published>2023-01-02T00:00:00Z</published>
          <title> Example Bib Paper </title>
          <summary> Abstract. </summary>
          <author><name>Ada Lovelace</name></author>
          <author><name>Alan Turing</name></author>
        </entry>
      </feed>`, { status: 200, headers: { "content-type": "application/atom+xml" } });

    const result = await generateLiteratureBib({ id: "2301.00001", idType: "arxiv", fetcher });
    const text = formatLiteratureBibResult(result);

    expect(result.entries[0].found).toBe(true);
    expect(result.entries[0].key).toBe("lovelace2023example");
    expect(text).toContain("@misc{lovelace2023example");
    expect(text).toContain("author = {Lovelace, Ada and Turing, Alan}");
    expect(text).toContain("eprint = {2301.00001}");
    expect(text).toContain("archivePrefix = {arXiv}");
  });

  test("writes non-colliding BibTeX entries sorted by first author", async () => {
    const root = await mkdtemp(join(tmpdir(), "literature-bib-write-test-"));
    try {
      await writeFile(join(root, "refs.bib"), `@article{zeta2020old,\n  title = {Old Paper},\n  author = {Zeta, Zoe},\n  year = {2020}\n}\n`);
      const fetcher: LiteratureFetch = async (_url) => new Response(`<?xml version="1.0"?>
        <feed><entry>
          <id>http://arxiv.org/abs/2301.00001v1</id>
          <published>2023-01-02T00:00:00Z</published>
          <title> Alpha Paper </title>
          <summary> Abstract. </summary>
          <author><name>Ada Alpha</name></author>
        </entry></feed>`, { status: 200, headers: { "content-type": "application/atom+xml" } });

      const result = await generateLiteratureBib({ id: "2301.00001", idType: "arxiv", write: true, cwd: root, fetcher });
      const refs = await readFile(join(root, "refs.bib"), "utf-8");

      expect(result.write?.written).toBe(true);
      expect(result.write?.inserted).toBe(1);
      expect(refs.indexOf("alpha2023alpha")).toBeLessThan(refs.indexOf("zeta2020old"));
      expect(refs).toContain("eprint = {2301.00001}");

      const duplicate = await generateLiteratureBib({ id: "2301.00001", idType: "arxiv", write: true, cwd: root, fetcher });
      expect(duplicate.write?.written).toBe(false);
      expect(duplicate.warnings.join("\n")).toContain("possible duplicate");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("downloads and extracts arXiv source into a temp directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "literature-axi-test-"));
    try {
      const inputDir = join(root, "input");
      await mkdir(inputDir);
      await writeFile(join(inputDir, "main.tex"), "\\section{Intro}Hello");
      await writeFile(join(inputDir, "refs.bib"), "@article{demo,title={Demo}}\n");
      const archivePath = join(root, "source.tar.gz");
      await execFileAsync("tar", ["-czf", archivePath, "-C", inputDir, "main.tex", "refs.bib"]);
      const archive = await readFile(archivePath);
      const fetcher: LiteratureFetch = async (url) => {
        expect(url).toContain("arxiv.org/e-print/1706.03762");
        return new Response(new Uint8Array(archive), { status: 200, headers: { "content-type": "application/gzip" } });
      };

      const result = await downloadLiteratureSource({ id: "1706.03762", idType: "arxiv", tempRoot: join(root, "out"), fetcher });

      expect(result.archivePath).toContain("source.tar.gz");
      expect(result.extractedDir).toBeTruthy();
      expect(result.files.map((file) => file.relativePath).sort()).toEqual(["main.tex", "refs.bib"]);
      expect(result.files.find((file) => file.relativePath === "main.tex")?.path).toContain(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
